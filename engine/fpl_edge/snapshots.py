"""Published snapshots (web/data): read, protect, validate and compare.

Rules enforced here:
- a published block is never replaced by null: when the store has nothing better (cold cache, partial
  backtest), the block already on disk is kept;
- a backtest summary that covers less than the published one (fewer seasons or fewer forecasts) never
  replaces it unless explicitly forced;
- snapshots are validated before they are published;
- two snapshots that differ only by volatile keys (generation timestamps, solver times) are considered identical.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

log = logging.getLogger(__name__)

# Keys whose value changes on every run without the data changing: generation timestamps (meta.json,
# backtest.json) and solver wall times (planner.json: wildcard.seconds, free_hit.<gw>.seconds).
VOLATILE_KEYS = frozenset({"generated_at", "seconds"})

# Files the site imports at build time (web/src/lib/data.ts). All must exist and parse.
REQUIRED = ("meta.json", "players.json", "teams.json", "fixtures.json", "captain.json", "matchups.json",
            "value.json", "planner.json", "backtest.json")
MIN_PLAYERS = 400   # a Premier League season lists 600-800 players; far fewer means a broken fetch
N_TEAMS = 20


def _reject_constant(name: str):
    raise ValueError(f"non-finite number {name} in JSON")


def read_json(path: Path):
    """Parsed JSON, or None if the file is missing or unreadable (never raises)."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=_reject_constant)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as e:
        log.warning("unreadable snapshot %s: %s", path, e)
        return None


def normalize(obj):
    """Drop volatile keys recursively, so that two runs on the same data compare equal."""
    if isinstance(obj, dict):
        return {k: normalize(v) for k, v in obj.items() if k not in VOLATILE_KEYS}
    if isinstance(obj, list):
        return [normalize(v) for v in obj]
    return obj


def same_content(a, b) -> bool:
    return normalize(a) == normalize(b)


# ---------------------------------------------------------------------------- backtest protection
def backtest_coverage(summary: dict | None) -> tuple[int, int]:
    """(seasons, forecasts) covered by a backtest summary; (0, 0) when unusable."""
    if not isinstance(summary, dict):
        return (0, 0)
    try:
        n = int(summary["overall"]["all"]["model"]["n"])
    except (KeyError, TypeError, ValueError):
        n = 0
    return (len(summary.get("seasons") or []), n)


def backtest_complete(summary: dict | None) -> bool:
    return (isinstance(summary, dict) and backtest_coverage(summary)[1] > 0
            and summary.get("captains") is not None and summary.get("flags") is not None)


def choose_backtest(new: dict | None, published: dict | None, force: bool = False) -> tuple[dict | None, str]:
    """Pick the backtest summary to publish. Returns (summary, source) with source in
    {"store", "published", "none"}."""
    if new is None:
        return (published, "published" if published is not None else "none")
    if published is None or force:
        return (new, "store")
    if not backtest_complete(new):
        log.warning("backtest summary in the store is incomplete: keeping the published one")
        return (published, "published")
    if backtest_coverage(new) < backtest_coverage(published):
        log.warning("backtest summary in the store covers less %s than the published one %s: keeping it",
                    backtest_coverage(new), backtest_coverage(published))
        return (published, "published")
    return (new, "store")


def keep(new, published, label: str, preserved: list[str]):
    """Never overwrite a published value with null."""
    if new is None and published is not None:
        log.warning("%s: nothing new to publish, keeping the published block", label)
        preserved.append(label)
        return published
    return new


# ---------------------------------------------------------------------------- validation
def validate(out_dir: Path) -> list[str]:
    """Structural checks on a snapshot directory. Returns the list of problems (empty = valid)."""
    out = Path(out_dir)
    errors: list[str] = []
    data = {}
    for name in REQUIRED:
        obj = read_json(out / name)
        if obj is None:
            errors.append(f"{name}: missing or unreadable")
        data[name] = obj

    meta = data["meta.json"]
    if isinstance(meta, dict):
        if not meta.get("season"):
            errors.append("meta.json: no season")
        if not (meta.get("state") or {}).get("next"):
            errors.append("meta.json: no next gameweek")
        if not meta.get("horizon"):
            errors.append("meta.json: empty horizon")

    players = data["players.json"]
    if isinstance(players, list):
        if len(players) < MIN_PLAYERS:
            errors.append(f"players.json: only {len(players)} players (expected at least {MIN_PLAYERS})")
        ids = [p.get("id") for p in players if isinstance(p, dict)]
        if len(set(ids)) != len(ids):
            errors.append("players.json: duplicate ids")
        missing = [i for i in ids if not (out / "players" / f"{i}.json").exists()]
        if missing:
            errors.append(f"players/: {len(missing)} profile files missing (e.g. {missing[:3]})")
    elif players is not None:
        errors.append("players.json: not a list")

    teams = data["teams.json"]
    if isinstance(teams, list):
        if len(teams) != N_TEAMS:
            errors.append(f"teams.json: {len(teams)} teams (expected {N_TEAMS})")
        missing = [t.get("code") for t in teams if not (out / "teams" / f"{t.get('code')}.json").exists()]
        if missing:
            errors.append(f"teams/: detail files missing for {missing}")

    if isinstance(data["fixtures.json"], list) and not data["fixtures.json"]:
        errors.append("fixtures.json: empty")

    cap = data["captain.json"]
    if isinstance(cap, dict):
        if not cap.get("candidates"):
            errors.append("captain.json: no candidates")
        if cap.get("backtest") is None:
            errors.append("captain.json: backtest block is null")

    value = data["value.json"]
    if isinstance(value, dict) and value.get("backtest") is None:
        errors.append("value.json: backtest block is null")

    bt = data["backtest.json"]
    if bt is not None and not backtest_complete(bt):
        errors.append("backtest.json: incomplete summary")
    return errors
