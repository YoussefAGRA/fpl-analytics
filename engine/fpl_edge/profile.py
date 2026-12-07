"""Descriptive player and team statistics for the web snapshots (no modelling here).

Shots are exported as compact arrays; the legend is shared through meta.json:
    [x, y, xg, outcome, body, situation, season(0 = current, 1 = previous), gw, xgot]
x is the distance up the pitch (1 = opponent goal line) and y is across it (y < 0.5 = attacker's right).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .models.data import SET_PIECE, ZONES

OUTCOMES = ["goal", "saved", "blocked", "post", "missed"]
BODIES = ["right_foot", "left_foot", "head", "other"]
SITUATIONS = ["open_play", "fast_break", "corner", "set_piece", "direct_fk", "penalty"]
SHOT_LEGEND = {"fields": ["x", "y", "xg", "outcome", "body", "situation", "season", "gw", "xgot"],
               "outcome": OUTCOMES, "body": BODIES, "situation": SITUATIONS}

WINDOWS = {"last3": 3, "last6": 6, "last10": 10}
SUM_COLS = ["minutes", "points", "goals", "assists", "npxg", "xg", "xa", "n_shots", "np_shots", "np_goals", "sot",
            "blocked", "woodwork", "box_shots", "head_shots", "pen_shots", "pen_goals", "chances_created",
            "box_touches", "bonus", "bps", "cs", "gc", "defcon", "saves", "crosses_acc", "crosses_att", "aerials_won",
            "aerials_att", "xgot_sum", "xgot_faced", "goals_prevented", "yc", "touches", "recoveries"]
PER90 = ["points", "npxg", "xa", "np_shots", "sot", "box_shots", "chances_created", "box_touches", "defcon", "saves",
         "aerials_won", "crosses_acc", "bonus", "goals_prevented", "cs", "xgot_faced"]
RADAR_AXES = {"GKP": ["saves", "goals_prevented", "cs", "points"]}
RADAR_DEFAULT = ["npxg", "xa", "np_shots", "box_touches", "chances_created", "defcon"]


def radar(profiles: dict, min_minutes: float = 450) -> None:
    """Per-90 percentiles (current season) against same-position players with `min_minutes`+; in place."""
    import bisect

    peers: dict[str, list[dict]] = {}
    for prof in profiles.values():
        season = prof["windows"]["season"]
        if (season.get("minutes") or 0) >= min_minutes:
            peers.setdefault(prof["pos"], []).append(season["per90"])
    for prof in profiles.values():
        group = peers.get(prof["pos"], [])
        mine = prof["windows"]["season"]["per90"]
        axes = []
        for a in RADAR_AXES.get(prof["pos"], RADAR_DEFAULT):
            vals = sorted(v[a] for v in group if v.get(a) is not None)
            x = mine.get(a)
            axes.append({"axis": a, "value": x, "pct": None if x is None or not vals else bisect.bisect_right(vals, x) / len(vals),
                         "median": vals[len(vals) // 2] if vals else None})
        prof["radar"] = {"axes": axes, "peers": len(group), "minutes": prof["windows"]["season"].get("minutes") or 0,
                         "min_minutes": min_minutes}


def _code(values: pd.Series, legend: list[str]) -> np.ndarray:
    m = {v: i for i, v in enumerate(legend)}
    return values.map(m).fillna(len(legend) - 1).astype(int).to_numpy()


def shot_arrays(sh: pd.DataFrame, season: str) -> list[list]:
    """Compact shot list (own goals dropped). `sh` must carry an `event` column."""
    sh = sh[sh["outcome"] != "own_goal"]
    if sh.empty:
        return []
    out = np.column_stack([
        sh["x"].round(3), sh["y"].round(3), sh["xg"].round(3), _code(sh["outcome"], OUTCOMES), _code(sh["body"], BODIES),
        _code(sh["situation"], SITUATIONS), (sh["season"] != season).astype(int), sh["event"].fillna(0).astype(int),
        sh["xgot"].round(3),
    ]).astype(object)
    rows = out.tolist()
    for r in rows:
        for i in (3, 4, 5, 6, 7):
            r[i] = int(r[i])
        r[8] = None if pd.isna(r[8]) else float(r[8])
    return rows


def _sum(g: pd.DataFrame) -> dict:
    s = g[SUM_COLS].sum(min_count=1)
    d = {k: (None if pd.isna(v) else float(v)) for k, v in s.items()}
    d["games"] = int(len(g))
    d["apps"] = int((g["minutes"] > 0).sum())
    d["starts"] = int((g["starts"].fillna(0) > 0).sum()) if g["starts"].notna().any() else int((g["minutes"] >= 60).sum())
    m90 = (d["minutes"] or 0) / 90
    d["per90"] = {k: (None if d.get(k) is None or m90 < 0.5 else d[k] / m90) for k in PER90}
    d["mins_per_game"] = (d["minutes"] or 0) / max(d["games"], 1)
    return d


def windows(rows: pd.DataFrame, season: str) -> dict:
    """rows: one player's team-GW rows, newest first (zero-minute rows kept: they measure minutes risk)."""
    out = {name: _sum(rows.head(n)) for name, n in WINDOWS.items()}
    out["season"] = _sum(rows[rows["season"] == season])
    return out


def shooting(sh: pd.DataFrame) -> dict:
    """Shot profile for one player and one span of shots."""
    sh = sh[sh["outcome"] != "own_goal"]
    np_ = sh[sh["situation"] != "penalty"]
    n = len(np_)
    goals = int((np_["outcome"] == "goal").sum())
    xg = float(np_["xg"].sum())
    on = np_["outcome"].isin(["goal", "saved"])
    zones = []
    for z in ZONES:
        zz = np_[np_["zone"] == z]
        zones.append({"zone": z, "shots": int(len(zz)), "xg": float(zz["xg"].sum()), "goals": int((zz["outcome"] == "goal").sum())})
    pens = sh[sh["situation"] == "penalty"]
    xgot = np_["xgot"].dropna()
    return {
        "shots": n, "goals": goals, "npxg": xg, "finishing": goals - xg, "xg_per_shot": xg / n if n else None,
        "on_target_pct": float(on.mean()) if n else None, "blocked_pct": float((np_["outcome"] == "blocked").mean()) if n else None,
        "woodwork": int((np_["outcome"] == "post").sum()), "conversion": goals / n if n else None,
        "box_share": float(np_["in_box"].mean()) if n else None, "head_share": float((np_["body"] == "head").mean()) if n else None,
        "sp_xg": float(np_.loc[np_["situation"].isin(SET_PIECE), "xg"].sum()),
        "xgot": float(xgot.sum()) if len(xgot) else None, "xgot_shots": int(len(xgot)),
        "zones": zones, "pens_taken": int(len(pens)), "pens_scored": int((pens["outcome"] == "goal").sum()),
    }


def games(rows: pd.DataFrame) -> list[dict]:
    """Per-match line for sparklines (current season, oldest first)."""
    cols = ["event", "opp_code", "was_home", "minutes", "points", "goals", "assists", "npxg", "xa", "n_shots", "bonus",
            "cs", "defcon", "saves", "box_touches", "chances_created", "starts"]
    g = rows.sort_values("kickoff")[cols]
    return [{"gw": int(r.event), "opp": int(r.opp_code), "home": bool(r.was_home), "min": int(r.minutes),
             "pts": int(r.points), "g": int(r.goals), "a": int(r.assists), "npxg": r.npxg, "xa": r.xa, "shots": r.n_shots,
             "bonus": r.bonus, "cs": r.cs, "dc": r.defcon, "sv": r.saves, "bt": r.box_touches, "kp": r.chances_created,
             "st": None if pd.isna(r.starts) else int(r.starts > 0)} for r in g.itertuples()]


def history(rows: pd.DataFrame) -> list[dict]:
    """Season-by-season totals (all stored seasons)."""
    out = []
    for season, g in rows.groupby("season"):
        s = g[["minutes", "points", "goals", "assists", "npxg", "xa", "cs", "bonus"]].sum(min_count=1)
        apps = int((g["minutes"] > 0).sum())
        out.append({"season": season, "apps": apps, **{k: (None if pd.isna(v) else float(v)) for k, v in s.items()},
                    "ppg": float(s["points"] / apps) if apps else None,
                    "price_end": float(g.sort_values("kickoff")["value"].dropna().iloc[-1]) if g["value"].notna().any() else None})
    return out


def team_form(team_matches: pd.DataFrame, team: int, season: str, n: int = 6) -> list[dict]:
    tm = team_matches[(team_matches["season"] == season) & team_matches["finished"]
                      & ((team_matches["home_code"] == team) | (team_matches["away_code"] == team))].sort_values("kickoff")
    out = []
    for r in tm.tail(n).itertuples():
        home = r.home_code == team
        gf, ga = (r.hg, r.ag) if home else (r.ag, r.hg)
        xf, xa = (r.hxg, r.axg) if home else (r.axg, r.hxg)
        out.append({"gw": int(r.event) if not pd.isna(r.event) else None, "opp": int(r.away_code if home else r.home_code),
                    "home": bool(home), "gf": int(gf), "ga": int(ga), "xgf": xf, "xga": xa,
                    "res": "W" if gf > ga else "D" if gf == ga else "L"})
    return out
