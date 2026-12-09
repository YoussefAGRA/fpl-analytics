"""Versioned reference data: what must survive the loss of the engine cache (engine/data).

fpl_ep: FPL's own expected points (`ep_next` in bootstrap-static) captured *before* each deadline. FPL does
not publish this history, so it only exists if we record it ourselves; it is the honest FPL baseline of
the current-season backtest. The SQLite store keeps the working copy; this module mirrors it into small
JSON files tracked by git:

    engine/reference/fpl_ep/<season>/gw<NN>.json

Rules:
- a value captured at or after the deadline is never saved (it could already reflect the gameweek), neither in
  the store, which the backtest reads, nor in the files (capture_fpl_ep, save_fpl_ep);
- an entry is never deleted;
- for one gameweek, the latest capture made before the deadline wins (closest to what FPL showed at the
  deadline); identical values never rewrite a file, so the files only change when the data does;
- on a cold cache the files are imported back into the store with their original capture time.
"""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from . import config

log = logging.getLogger(__name__)
KIND = "fpl_ep"
SOURCE = "FPL bootstrap-static elements[].ep_next, captured before the deadline"


def _dir(ref_dir: Path | None) -> Path:
    return Path(ref_dir or config.REFERENCE_DIR) / KIND


def path_for(season: str, gw: int, ref_dir: Path | None = None) -> Path:
    return _dir(ref_dir) / season / f"gw{int(gw):02d}.json"


def _utc(x) -> datetime | None:
    if x is None or (isinstance(x, float) and pd.isna(x)):
        return None
    if isinstance(x, (int, float)):
        return datetime.fromtimestamp(float(x), tz=timezone.utc)
    ts = pd.Timestamp(x)
    ts = ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")
    return ts.to_pydatetime()


def _iso(dt: datetime | None) -> str | None:
    return None if dt is None else dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _ordered_ep(ep: dict) -> dict[str, float]:
    return {str(k): float(ep[k]) for k in sorted(ep, key=lambda c: int(c))}


def read(path: Path) -> dict | None:
    try:
        obj = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    if not isinstance(obj, dict) or not isinstance(obj.get("ep"), dict) or "captured_at" not in obj:
        raise ValueError(f"{path}: not an fpl_ep reference file")
    return obj


def _write(path: Path, obj: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    # newline="\n": the same bytes on Windows and on the Linux runner (no CRLF churn in git).
    tmp.write_text(json.dumps(obj, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, path)


def capture_fpl_ep(store, season: str, gw: int, ep: dict, deadline, now, ref_dir: Path | None = None) -> bool:
    """Record FPL's ep_next for `gw` as seen at `now` (the build's real time), then mirror it into the files.

    Refused, with nothing stored, when `now` is at or after the deadline (or the deadline is unknown): after
    it, ep_next may already describe the gameweek being played, and the backtest would score FPL against
    numbers it published too late. The capture time recorded is `now`, the very time checked here, so a
    stored capture is always before its deadline, however long the build takes."""
    key = f"{season}:{int(gw)}"
    captured, dl = _utc(now), _utc(deadline)
    if dl is None or captured >= dl:
        log.warning("fpl_ep %s at %s, at or after the deadline %s: not captured", key, _iso(captured), _iso(dl))
        return False
    store.put_raw(KIND, key, {str(k): float(v) for k, v in ep.items()}, season, fetched_at=captured.timestamp())
    save_fpl_ep(store, ref_dir, deadlines={key: dl})
    return True


def save_fpl_ep(store, ref_dir: Path | None = None, deadlines: dict | None = None) -> dict:
    """Mirror the store's pre-deadline captures into the reference files.
    `deadlines` maps "season:gw" to the deadline; when unknown, the one already in the file is used.
    Returns {"written": [...], "unchanged": [...], "kept": [...], "rejected": [...]} (keys "season:gw")."""
    res = {"written": [], "unchanged": [], "kept": [], "rejected": []}
    deadlines = deadlines or {}
    for key, season, fetched_at, ep in store.iter_raw_meta(KIND):
        s, g = key.split(":")
        gw = int(g)
        path = path_for(s, gw, ref_dir)
        existing = read(path)
        captured = _utc(fetched_at)
        deadline = _utc(deadlines.get(key)) or _utc((existing or {}).get("deadline"))
        if deadline is not None and captured >= deadline:
            log.warning("fpl_ep %s captured at %s, after the deadline %s: not saved", key, _iso(captured), _iso(deadline))
            res["rejected"].append(key)
            continue
        ep = _ordered_ep(ep)
        if existing is not None:
            if existing["ep"] == ep:
                res["unchanged"].append(key)
                continue
            if captured <= _utc(existing["captured_at"]):
                res["kept"].append(key)  # the file holds a later pre-deadline capture
                continue
        _write(path, {"season": s, "gw": gw, "captured_at": _iso(captured), "deadline": _iso(deadline),
                      "source": SOURCE, "n": len(ep), "ep": ep})
        res["written"].append(key)
    if res["written"]:
        log.info("fpl_ep reference written: %s", ", ".join(res["written"]))
    return res


def load_fpl_ep(store, ref_dir: Path | None = None) -> list[str]:
    """Import reference files the store lacks (or holds an older capture of), keeping their capture time."""
    have = {key: fetched_at for key, _, fetched_at, _ in store.iter_raw_meta(KIND)}
    imported = []
    for path in sorted(_dir(ref_dir).glob("*/gw*.json")):
        obj = read(path)
        key = f"{obj['season']}:{int(obj['gw'])}"
        captured = _utc(obj["captured_at"])
        if key in have and _utc(have[key]) >= captured:
            continue
        store.put_raw(KIND, key, obj["ep"], obj["season"], fetched_at=captured.timestamp())
        imported.append(key)
    if imported:
        log.info("fpl_ep reference imported into the store: %s", ", ".join(imported))
    return imported
