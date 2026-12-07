"""Hidden-value detector: process (chance quality and volume) vs results, over several windows.

"Luck points" = FPL points from goals and assists above what the underlying chances imply:
    goal_pts * (np goals - npxG * goal_factor) + 3 * (assists - xA * assist_factor)
Negative luck with a strong process -> undervalued; positive luck with a weak process -> overvalued.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

WINDOWS = {"last3": 3, "last6": 6, "last10": 10}


def window_stats(pm: pd.DataFrame, cutoff: pd.Timestamp, codes: list[int], season: str) -> pd.DataFrame:
    rows = pm[(pm["kickoff"] < cutoff) & (pm["minutes"] > 0) & pm["code"].isin(codes)].sort_values("kickoff", ascending=False)
    rows = rows[rows["kickoff"] >= cutoff - pd.Timedelta(days=400)]
    rank = rows.groupby("code").cumcount()
    stats = ["minutes", "points", "goals", "pen_goals", "npxg", "assists", "xa", "np_shots", "box_shots", "sot",
             "xgot_sum", "np_goals", "box_touches", "chances_created", "head_shots", "bonus"]
    frames = []
    for name, n in WINDOWS.items():
        g = rows[rank < n].groupby("code")[stats].sum(min_count=1).add_prefix(f"{name}_")
        g[f"{name}_apps"] = rows[rank < n].groupby("code").size()
        frames.append(g)
    cur = rows[rows["season"] == season]
    g = cur.groupby("code")[stats].sum(min_count=1).add_prefix("season_")
    g["season_apps"] = cur.groupby("code").size()
    frames.append(g)
    return pd.concat(frames, axis=1).reindex(codes)


def evaluate(pm: pd.DataFrame, cutoff: pd.Timestamp, universe: pd.DataFrame, season: str,
             goal_factor: float, assist_factor: float, goal_pts: dict[str, int]) -> pd.DataFrame:
    """universe: code, pos (+ anything to carry). Returns one row per player with flags and evidence."""
    u = universe.set_index("code")
    ws = window_stats(pm, cutoff, list(u.index), season)
    out = u[["pos"]].join(ws)
    gp = out["pos"].map(goal_pts).fillna(4)
    for w in list(WINDOWS) + ["season"]:
        npg = (out[f"{w}_goals"].fillna(0) - out[f"{w}_pen_goals"].fillna(0)).clip(lower=0)
        exp_g = out[f"{w}_npxg"].fillna(0) * goal_factor
        exp_a = out[f"{w}_xa"].fillna(0) * assist_factor
        ga = npg + out[f"{w}_assists"].fillna(0)
        exp_ga = exp_g + exp_a
        mins90 = out[f"{w}_minutes"].fillna(0) / 90
        out[f"{w}_luck_pts"] = gp * (npg - exp_g) + 3 * (out[f"{w}_assists"].fillna(0) - exp_a)
        out[f"{w}_luck_p90"] = out[f"{w}_luck_pts"] / mins90.replace(0, np.nan)
        out[f"{w}_z"] = (ga - exp_ga) / np.sqrt(exp_ga + 0.3)
        out[f"{w}_proc90"] = exp_ga / mins90.replace(0, np.nan)
        out[f"{w}_res90"] = ga / mins90.replace(0, np.nan)
        out[f"{w}_pts90"] = out[f"{w}_points"] / mins90.replace(0, np.nan)
    # process strength: percentile of last-10 expected G+A per 90 within position (regulars only)
    reg = out["last10_minutes"].fillna(0) >= 450
    out["proc_pct"] = np.nan
    for pos, g in out[reg].groupby("pos"):
        out.loc[g.index, "proc_pct"] = g["last10_proc90"].rank(pct=True)
    out["flag"] = None
    under = reg & (out["last10_luck_p90"] <= -0.7) & (out["last10_z"] <= -1.0) & (out["proc_pct"] >= 0.6)
    over = reg & (out["last10_luck_p90"] >= 1.0) & (out["last10_z"] >= 1.2) & (out["proc_pct"] <= 0.75)
    out.loc[under, "flag"] = "undervalued"
    out.loc[over, "flag"] = "overvalued"
    sign = np.where(out["flag"] == "undervalued", -1, np.where(out["flag"] == "overvalued", 1, 0))
    agree = sum((np.sign(out[f"{w}_z"].fillna(0)) == sign) & (out[f"{w}_z"].abs() >= 0.8) for w in ["last3", "last6", "last10", "season"])
    out["windows_agree"] = agree
    strength = out["last10_z"].abs().fillna(0)
    out["confidence"] = np.where(out["flag"].isna(), None,
                                 np.where((agree >= 3) & (strength >= 1.6) & (out["last10_minutes"] >= 700), "high",
                                          np.where(agree >= 2, "medium", "low")))
    return out.reset_index()


def _n(k: float, word: str) -> str:
    k = int(k)
    return f"{k} {word}" if k == 1 else f"{k} {word}s"


def chips(row: pd.Series) -> list[dict]:
    """Short evidence labels (season window first, then recent form)."""
    out = []
    s_xg, s_g = row.get("season_npxg") or 0, (row.get("season_goals") or 0) - (row.get("season_pen_goals") or 0)
    s_xa, s_a = row.get("season_xa") or 0, row.get("season_assists") or 0
    if row.get("flag") == "undervalued":
        if s_xg - s_g >= 1.0:
            out.append({"label": f"Unlucky: {s_xg:.1f} xG, {_n(s_g, 'goal')}", "tone": "good"})
        if s_xa - s_a >= 1.0:
            out.append({"label": f"Unlucky: {s_xa:.1f} xA, {_n(s_a, 'assist')}", "tone": "good"})
    elif row.get("flag") == "overvalued":
        if s_g - s_xg >= 1.0:
            out.append({"label": f"Running hot: {_n(s_g, 'goal')} from {s_xg:.1f} xG", "tone": "bad"})
        if s_a - s_xa >= 1.0:
            out.append({"label": f"Running hot: {_n(s_a, 'assist')} from {s_xa:.1f} xA", "tone": "bad"})
    m6 = (row.get("last6_minutes") or 0) / 90
    if m6 >= 3:
        shots90 = (row.get("last6_np_shots") or 0) / m6
        if shots90 >= 3:
            out.append({"label": f"{shots90:.1f} shots per 90 lately", "tone": "good"})
        elif shots90 <= 1.0 and row.get("pos") in ("MID", "FWD"):
            out.append({"label": f"Only {shots90:.1f} shots per 90 lately", "tone": "bad"})
        bt = row.get("last6_box_touches")
        if bt is not None and not pd.isna(bt) and bt / m6 >= 6:
            out.append({"label": f"{bt / m6:.1f} box touches per 90", "tone": "good"})
    shots = row.get("season_np_shots") or 0
    if shots >= 10:
        box = (row.get("season_box_shots") or 0) / shots
        if box >= 0.8:
            out.append({"label": f"{box:.0%} of shots in the box", "tone": "good"})
        elif box <= 0.45:
            out.append({"label": f"{box:.0%} of shots in the box", "tone": "bad"})
    return out[:4]
