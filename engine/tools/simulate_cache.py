"""End-to-end check of the snapshot protections on COPIES of the real data (no network, nothing published).

    python tools/simulate_cache.py [--keep]

For each scenario the real CLI (`python -m fpl_edge export`, then `check`) runs with FPL_EDGE_DATA, FPL_EDGE_OUT
and FPL_EDGE_REFERENCE pointed at temporary copies of engine/data/edge.sqlite, web/data and engine/reference;
the copied store is altered first to mimic a cold or incomplete cache. engine/data, web/data and engine/reference
are hashed before and after: the script fails if any of them changed, or if a scenario does not behave as expected.
The temporary directory is removed at the end unless --keep is given.

Since the robot publishes web/data, the local store is usually older than web/data, and the scenarios that compare
an export with the published snapshots fail for that reason alone. SIM_STORE, SIM_WEB and SIM_REFERENCE then point
the script at a store, a snapshot folder and a reference folder that were built and exported together (a copy).
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent
WEB = Path(os.environ.get("SIM_WEB") or ENGINE.parent / "web" / "data")
REF = Path(os.environ.get("SIM_REFERENCE") or ENGINE / "reference")
STORE = Path(os.environ.get("SIM_STORE") or ENGINE / "data" / "edge.sqlite")
PROTECTED = ("backtest.json", "captain.json", "value.json")


def tree_hash(d: Path) -> dict[str, str]:
    return {p.relative_to(d).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(d.rglob("*")) if p.is_file()}


def file_hash(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _get(con, kind, key):
    row = con.execute("select data from raw where kind=? and key=?", (kind, key)).fetchone()
    return json.loads(zlib.decompress(row[0])) if row else None


def _put(con, kind, key, obj):
    con.execute("update raw set data=? where kind=? and key=?", (zlib.compress(json.dumps(obj).encode()), kind, key))


def drop_backtest(con):
    con.execute("delete from raw where kind='backtest'")


def smaller_summary(con):
    s = _get(con, "backtest", "summary")
    s["seasons"] = s["seasons"][:2]
    s["overall"]["all"]["model"]["n"] = int(s["overall"]["all"]["model"]["n"]) // 3
    _put(con, "backtest", "summary", s)


def worse_model(con):
    """The model's error 0.03 point higher on every gameweek: the guard must refuse it (lot 1.5)."""
    s = _get(con, "backtest", "summary")
    for r in s.get("series") or []:
        if r.get("mae_model") is not None:
            r["mae_model"] += 0.03
    _put(con, "backtest", "summary", s)


def null_blocks(con):
    s = _get(con, "backtest", "summary")
    s["captains"] = s["flags"] = None
    _put(con, "backtest", "summary", s)


def drop_planner(con):
    con.execute("delete from raw where kind='build' and key='planner'")


def drop_build(con):
    con.execute("delete from raw where kind='build'")


def _json(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def run_scenario(root: Path, name: str, alter=None, store=True, out_empty=False, args=()) -> dict:
    d = root / name
    (d / "data").mkdir(parents=True)
    if store:
        shutil.copy2(STORE, d / "data" / "edge.sqlite")
        if alter:
            con = sqlite3.connect(d / "data" / "edge.sqlite")
            alter(con)
            con.commit()
            con.close()
    (d / "out").mkdir() if out_empty else shutil.copytree(WEB, d / "out")
    shutil.copytree(REF, d / "reference")
    before = tree_hash(d / "out")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "FPL_EDGE_DATA": str(d / "data"),
           "FPL_EDGE_OUT": str(d / "out"), "FPL_EDGE_REFERENCE": str(d / "reference")}
    exp = subprocess.run([sys.executable, "-m", "fpl_edge", "export", "--quiet", *args], cwd=ENGINE, env=env,
                         capture_output=True, text=True, encoding="utf-8")
    chk = subprocess.run([sys.executable, "-m", "fpl_edge", "check", "--quiet"], cwd=ENGINE, env=env,
                         capture_output=True, text=True, encoding="utf-8")
    grd = subprocess.run([sys.executable, "-m", "fpl_edge", "guard", "--quiet"], cwd=ENGINE, env=env,
                         capture_output=True, text=True, encoding="utf-8")
    after = tree_hash(d / "out")
    bt = _json(d / "out" / "backtest.json")
    return {
        "export": exp.returncode, "check": chk.returncode, "guard": grd.returncode,
        "changed": sorted(k for k in after if before.get(k) != after[k]),
        "removed": sorted(set(before) - set(after)),
        "protected_identical": all(after.get(k) == before.get(k) for k in PROTECTED),
        "seasons": None if bt is None else len(bt.get("seasons") or []),
        "log": (exp.stderr + chk.stderr).strip().splitlines()[-3:],
    }


SCENARIOS = [
    # name, kwargs, expectation(result) -> bool, description
    ("warm", {}, lambda r: r["export"] == 0 and r["check"] == 0 and r["protected_identical"] and not r["removed"],
     "same store as the last export: nothing lost"),
    ("cold-no-backtest", {"alter": drop_backtest},
     lambda r: r["export"] == 0 and r["check"] == 0 and r["protected_identical"] and not r["removed"],
     "cache restored without any backtest: the 3 published backtest blocks are kept"),
    ("smaller-summary", {"alter": smaller_summary},
     lambda r: r["export"] == 0 and r["check"] == 0 and r["protected_identical"] and r["seasons"] == 5,
     "backtest covering fewer seasons/forecasts: refused, published one kept"),
    ("null-blocks", {"alter": null_blocks},
     lambda r: r["export"] == 0 and r["check"] == 0 and r["protected_identical"],
     "summary whose captains/flags are null: refused, published blocks kept"),
    ("no-planner", {"alter": drop_planner},
     lambda r: r["export"] == 0 and r["check"] == 0 and not r["removed"] and "planner.json" not in r["changed"],
     "planner missing from the store: planner.json left as published"),
    ("nothing-built", {"alter": drop_build}, lambda r: r["export"] != 0 and not r["changed"] and not r["removed"],
     "store without build output: export fails, nothing written"),
    ("empty-store", {"store": False}, lambda r: r["export"] != 0 and not r["changed"] and not r["removed"],
     "empty cache directory: export fails, nothing written"),
    ("fresh-output-cold", {"alter": drop_backtest, "out_empty": True}, lambda r: r["check"] != 0,
     "no published snapshots and no backtest: check fails, so the workflow cannot publish"),
    ("worse-model", {"alter": worse_model},
     lambda r: r["export"] == 0 and r["check"] == 0 and r["protected_identical"] and r["guard"] == 1,
     "backtest whose model is 0.03 point worse: refused, published one kept, guard fails the run"),
    ("accepted-worse", {"alter": worse_model, "args": ("--force-backtest",)},
     lambda r: r["export"] == 0 and r["changed"] == ["backtest.json"] and r["guard"] == 0,
     "accept_backtest (--force-backtest) publishes it after review, and the guard then passes"),
    ("forced-smaller", {"alter": smaller_summary, "args": ("--force-backtest",)},
     lambda r: r["export"] == 0 and r["changed"] == ["backtest.json"] and r["seasons"] == 2,
     "--force-backtest is the only way to replace the published backtest by a smaller one"),
]


def main() -> int:
    keep = "--keep" in sys.argv
    originals = (tree_hash(WEB), tree_hash(REF), file_hash(STORE))
    root = Path(tempfile.mkdtemp(prefix="fpl-cache-sim-"))
    failures = 0
    try:
        for name, kwargs, expect, desc in SCENARIOS:
            r = run_scenario(root, name, **kwargs)
            ok = expect(r)
            failures += not ok
            print(f"{'ok' if ok else 'KO'}  {name:18} export={r['export']} check={r['check']} guard={r['guard']} "
                  f"changed={len(r['changed'])} removed={len(r['removed'])} "
                  f"protected_identical={r['protected_identical']} seasons={r['seasons']}  # {desc}")
            if not ok:
                print("     " + "\n     ".join(r["log"]))
    finally:
        untouched = (tree_hash(WEB), tree_hash(REF), file_hash(STORE)) == originals
        if not keep:
            shutil.rmtree(root, ignore_errors=True)
    print(f"{WEB}, {REF} and {STORE} untouched: {untouched}")
    if keep:
        print("copies kept in", root)
    return 1 if failures or not untouched else 0


if __name__ == "__main__":
    sys.exit(main())
