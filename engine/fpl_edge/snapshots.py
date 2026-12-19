"""Published snapshots (web/data): read, protect, validate and compare.

Rules enforced here:
- a published block is never replaced by null: when the store has nothing better (cold cache, partial
  backtest), the block already on disk is kept;
- a backtest summary that covers less than the published one (fewer seasons or fewer forecasts) never
  replaces it unless explicitly forced;
- nor does one that makes the model worse: a rise of the model's MAE above GUARD_TOLERANCE on the gameweeks
  both cover keeps the published backtest as the reference (backtest_guard, lot 1.5);
- snapshots are validated before they are published;
- two snapshots that differ only by volatile keys (generation timestamps, solver times) are considered identical.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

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
    guard = backtest_guard(new, published)
    if not guard["ok"]:
        log.warning("backtest guard: %s; keeping the published backtest as the reference", guard["reason"])
        return (published, "published")
    return (new, "store")


# ---------------------------------------------------------------------------- backtest guard (lot 1.5)
GUARD_TOLERANCE = 0.02   # points per player-match: a larger rise of the model's MAE fails the guard
GUARD_MIN_GWS = 20       # fewer gameweeks in common: nothing to compare
BACKTEST_MAX_AGE_DAYS = 28  # the robot reruns the backtest when the published one is older


def backtest_guard(new: dict | None, published: dict | None, tol: float = GUARD_TOLERANCE) -> dict:
    """Has the model got worse? Mean of the per-gameweek MAE of the model (`series`) over the gameweeks both
    backtests cover, so that new gameweeks (easier or harder) do not count as a change of the model. The walk
    forward rebuilds each gameweek from the data before its deadline, with fixed random seeds: the same code
    on the same data gives the same figures, and a rise points at the code or at revised source data.
    The ranking (Spearman) is reported, not judged: the phase-2 plan sets the rule on the MAE.
    Returns ok, gws (in common), mae_published, mae_new, delta, worse_gws, spearman_delta, by_season, reason."""
    def series(s, col="mae_model"):
        rows = (s or {}).get("series") or [] if isinstance(s, dict) else []
        return {(r["season"], int(r["gw"])): float(r[col]) for r in rows
                if isinstance(r, dict) and r.get(col) is not None and "season" in r and "gw" in r}

    a, b = series(published), series(new)
    keys = sorted(set(a) & set(b))
    out = {"ok": True, "gws": len(keys), "tolerance": tol}
    if len(keys) < GUARD_MIN_GWS:
        out["reason"] = f"only {len(keys)} gameweeks in common (at least {GUARD_MIN_GWS} needed): nothing to compare"
        return out
    old = np.array([a[k] for k in keys])
    cur = np.array([b[k] for k in keys])
    by_season: dict[str, dict] = {}
    for season in sorted({k[0] for k in keys}):
        m = np.array([k[0] == season for k in keys])
        by_season[season] = {"gws": int(m.sum()), "delta": round(float(cur[m].mean() - old[m].mean()), 4)}
    delta = float(cur.mean() - old.mean())
    ra, rb = series(published, "spearman_model"), series(new, "spearman_model")
    rk = [k for k in keys if k in ra and k in rb]
    rho = round(float(np.mean([rb[k] - ra[k] for k in rk])), 4) if rk else None
    out.update(mae_published=round(float(old.mean()), 4), mae_new=round(float(cur.mean()), 4),
               delta=round(delta, 4), worse_gws=int((cur > old + 1e-9).sum()), spearman_delta=rho,
               by_season=by_season, ok=delta <= tol)
    out["reason"] = (f"model MAE {out['mae_published']:.4f} -> {out['mae_new']:.4f} on {len(keys)} gameweeks in "
                     f"common ({delta:+.4f}, tolerance +{tol}; worse on {out['worse_gws']})"
                     + (f", ranking {rho:+.4f}" if rho is not None else ""))
    return out


def backtest_age_days(published: dict | None, now: datetime | None = None) -> float | None:
    """Age of a published backtest in days (None when there is none or no readable date)."""
    try:
        t = datetime.fromisoformat(str((published or {})["generated_at"]).replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError):
        return None
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return ((now or datetime.now(timezone.utc)) - t).total_seconds() / 86400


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
