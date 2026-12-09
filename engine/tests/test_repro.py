"""Field-by-field comparison of two exports (fpl_edge.repro, tools/repro_check.py): what changed, where."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

from fpl_edge import repro as RP

TOOL = Path(__file__).resolve().parent.parent / "tools" / "repro_check.py"


def write(root: Path, rel: str, obj) -> None:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")


def profile(pid: int, xp: list[float], own: float = 1.0) -> dict:
    return {"id": pid, "own": own, "projection": [{"gw": 15 + k, "xp": x} for k, x in enumerate(xp)], "flag": None}


@pytest.fixture
def exports(tmp_path):
    """Two exports: players 1 and 2 get new projections, player 3 is untouched, meta only has a new timestamp,
    planner only a new solve time, fixtures gain a row, a team file appears and another one disappears."""
    old, new = tmp_path / "old", tmp_path / "new"
    for root, xp1, xp2, gen, secs in ((old, [5.0, 4.0], [3.0, 2.0], "2026-12-07T13:36:40Z", 12.33),
                                      (new, [5.05, 4.0], [3.0, 2.1], "2026-12-07T22:44:20Z", 9.8)):
        write(root, "meta.json", {"generated_at": gen, "season": "2026-27"})
        write(root, "planner.json", {"wildcard": {"status": "optimal", "seconds": secs, "total_xp": 321.0}})
        write(root, "players/1.json", profile(1, xp1))
        write(root, "players/2.json", profile(2, xp2))
        write(root, "players/3.json", profile(3, [0.0, 0.0], own=0.0))
    write(old, "fixtures.json", [{"id": 1}])
    write(new, "fixtures.json", [{"id": 1}, {"id": 2}])
    write(old, "teams/3.json", {"code": 3})
    write(new, "teams/7.json", {"code": 7})
    return old, new


# ---------------------------------------------------------------------------- building blocks
def test_numbered_files_are_grouped():
    assert RP.group_of("web/data/players/123.json") == "web/data/players/*.json"
    assert RP.group_of("players/1.json") == "players/*.json"
    assert RP.group_of("web/data/meta.json") == "web/data/meta.json"
    assert RP.group_of("engine/reference/fpl_ep/2026-27/gw15.json") == "engine/reference/fpl_ep/2026-27/gw15.json"
    assert RP.group_of("web\\data\\teams\\3.json") == "web/data/teams/*.json"


def test_leaf_diffs_collapse_list_positions_and_skip_volatile_keys():
    old = {"generated_at": "a", "p": [{"xp": 1.0, "seconds": 1}, {"xp": 2.0}], "x": 1, "gone": 1}
    new = {"generated_at": "b", "p": [{"xp": 1.5, "seconds": 9}, {"xp": 2.0}], "x": 1, "new": [1]}
    assert list(RP.leaf_diffs(old, new)) == [("p[].xp", "changed", 1.0, 1.5), ("gone", "removed", 1, RP.ABSENT),
                                             ("new", "added", RP.ABSENT, [1])]


def test_resized_lists_and_type_changes():
    assert list(RP.leaf_diffs({"r": [1, 2]}, {"r": [1, 2, 3]})) == [("r[]", "resized", 2, 3)]
    assert list(RP.leaf_diffs({"a": True}, {"a": 1})) == [("a", "changed", True, 1)]  # JSON true is not 1
    assert list(RP.leaf_diffs({"a": 1}, {"a": 1.0})) == []  # same number
    assert list(RP.leaf_diffs([1], {"a": 1})) == [("<value>", "changed", [1], {"a": 1})]


# ---------------------------------------------------------------------------- directories
def test_compare_dirs_classifies_files_and_fields(exports):
    old, new = exports
    r = RP.compare_dirs(old, new)
    assert r["totals"] == {"changed": 3, "timestamp_only": 2, "identical": 1, "added": 1, "removed": 1}
    assert r["groups"]["players/*.json"] == {"changed": 2, "timestamp_only": 0, "identical": 1, "added": 0, "removed": 0}
    assert r["groups"]["meta.json"]["timestamp_only"] == 1 and r["groups"]["planner.json"]["timestamp_only"] == 1
    assert r["groups"]["teams/*.json"] == {"changed": 0, "timestamp_only": 0, "identical": 0, "added": 1, "removed": 1}
    top = r["fields"][0]
    assert (top["group"], top["field"], top["files"], top["values"]) == ("players/*.json", "projection[].xp", 2, 2)
    assert top["max_delta"] == pytest.approx(0.1)
    assert top["example"] == {"file": "players/1.json", "old": "5.0", "new": "5.05"}
    assert {(f["group"], f["field"]) for f in r["fields"]} == {("players/*.json", "projection[].xp"), ("fixtures.json", "[]")}
    assert RP.has_data_changes(r)
    assert RP.group_counts(r) == {"fixtures.json": {"changed": 1}, "meta.json": {"timestamp_only": 1},
                                  "planner.json": {"timestamp_only": 1}, "players/*.json": {"changed": 2},
                                  "teams/*.json": {"added": 1, "removed": 1}}


def test_identical_exports_and_timestamp_only_exports_hold_the_same_data(exports):
    old, _ = exports
    r = RP.compare_dirs(old, old)
    assert r["totals"]["identical"] == 7 and not RP.has_data_changes(r) and r["fields"] == []


def test_non_json_and_unparsable_files_are_compared_as_bytes(tmp_path):
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    (tmp_path / "a" / "README.md").write_bytes(b"one\n")
    (tmp_path / "b" / "README.md").write_bytes(b"two\n")
    (tmp_path / "a" / "bad.json").write_bytes(b"{not json")
    (tmp_path / "b" / "bad.json").write_bytes(b"{not json")
    r = RP.compare_dirs(tmp_path / "a", tmp_path / "b")
    assert r["groups"]["README.md"]["changed"] == 1 and r["groups"]["bad.json"]["identical"] == 1
    assert r["fields"][0]["field"] == "<file>" and r["fields"][0]["example"]["old"] == "<4 bytes>"


def test_report_text_names_groups_and_fields(exports):
    text = RP.format_report(RP.compare_dirs(*exports), top=1)
    assert text.splitlines()[0] == "files: 3 changed, 2 timestamp-only, 1 identical, 1 added, 1 removed"
    assert "players/*.json  2 changed, 1 identical" in text
    assert "players/*.json :: projection[].xp  2 files, 2 values  max |delta| 0.1" in text
    assert "top 1" in text and "fixtures.json :: []" not in text


# ---------------------------------------------------------------------------- command line
def _tool(*args):
    return subprocess.run([sys.executable, str(TOOL), *map(str, args)], capture_output=True, text=True, encoding="utf-8")


def test_tool_exit_codes_and_json_output(exports, tmp_path):
    old, new = exports
    same = _tool(old, old)
    assert same.returncode == 0 and same.stdout.startswith("files: 7 identical")
    diff = _tool(old, new, "--json")
    assert diff.returncode == 1
    assert json.loads(diff.stdout)["totals"]["changed"] == 3
    assert _tool(old, tmp_path / "missing").returncode == 2


def test_tool_reads_nothing_but_its_two_directories(exports):
    old, new = exports
    before = {p: p.read_bytes() for root in exports for p in root.rglob("*") if p.is_file()}
    _tool(old, new)
    assert {p: p.read_bytes() for root in exports for p in root.rglob("*") if p.is_file()} == before
