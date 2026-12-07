"""Player state as of a cutoff: minutes model + shrunk per-90 rates + penalty duty + availability.

Everything is computed from rows strictly before ``cutoff`` (no leakage in backtests).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

import numpy as np
import pandas as pd

POSITIONS = ["GKP", "DEF", "MID", "FWD"]


@dataclass
class PlayerParams:
    min_decay: float = 0.78          # weight of the k-th most recent team match: decay**k
    min_rows: int = 10
    rate_half_life: float = 200.0     # days
    rate_window: int = 450            # days
    k_npxg: float = 5.0               # prior strength in "90s"
    k_xa: float = 5.0
    k_yc: float = 12.0
    k_saves: float = 6.0
    k_defcon: float = 5.0
    k_pen: float = 1.0


@dataclass
class LeagueFactors:
    assist_factor: float        # FPL assists per Opta xA
    goal_factor: float          # non-penalty goals per npxG
    pen_rate: float             # penalties per team-match
    pen_conv: float             # penalty conversion
    league_lambda: float        # average team goals per match
    bonus_cum: np.ndarray       # [cells, 4] cumulative P(bonus = 0..3)
    defcon_r: dict[str, float]  # negative-binomial dispersion per position


# ---------------------------------------------------------------------- league factors
def bonus_cell(pos_idx, g, a, cs, m60):
    return (((pos_idx * 4 + np.minimum(g, 3)) * 3 + np.minimum(a, 2)) * 2 + cs) * 2 + m60


def league_factors(pm: pd.DataFrame, shots: pd.DataFrame, team_matches: pd.DataFrame,
                   cutoff: pd.Timestamp, window_days: int = 730) -> LeagueFactors:
    lo = cutoff - pd.Timedelta(days=window_days)
    rows = pm[(pm["kickoff"] < cutoff) & (pm["kickoff"] >= lo)]
    ok = rows[rows["opta_ok"]]
    assist_factor = float(ok["assists"].sum() / max(ok["xa"].sum(), 1e-6))
    goal_factor = float((rows["goals"] - rows["pen_goals"]).clip(lower=0).sum() / max(rows["npxg"].sum(), 1e-6))
    sh = shots[(shots["kickoff"] < cutoff) & (shots["kickoff"] >= lo)]
    tm = team_matches[(team_matches["kickoff"] < cutoff) & (team_matches["kickoff"] >= lo)]
    n_team_matches = max(2 * len(tm), 1)
    pens = sh[sh["situation"] == "penalty"]
    # only matches whose shots are stored count in the denominator
    n_shot_team_matches = max(2 * sh[["season", "fixture"]].drop_duplicates().shape[0], 1)
    pen_rate = float(len(pens) / n_shot_team_matches)
    pen_conv = float((pens["outcome"] == "goal").mean()) if len(pens) > 20 else 0.78
    league_lambda = float((tm["hg"].sum() + tm["ag"].sum()) / n_team_matches) if len(tm) else 1.4

    # empirical bonus distribution by (pos, goals, assists, clean sheet, 60+)
    b = rows[rows["minutes"] > 0]
    pos_idx = b["pos"].map({p: i for i, p in enumerate(POSITIONS)}).to_numpy()
    cell = bonus_cell(pos_idx, b["goals"].fillna(0).astype(int).to_numpy(), b["assists"].fillna(0).astype(int).to_numpy(),
                      (b["cs"].fillna(0) > 0).astype(int).to_numpy(), (b["minutes"] >= 60).astype(int).to_numpy())
    n_cells = 4 * 4 * 3 * 2 * 2
    counts = np.zeros((n_cells, 4)) + 0.05
    bon = np.clip(b["bonus"].fillna(0).astype(int).to_numpy(), 0, 3)
    np.add.at(counts, (cell, bon), 1)
    # cells with little data borrow from the same (pos, goals) margin
    probs = counts / counts.sum(1, keepdims=True)
    sparse = counts.sum(1) < 30
    if sparse.any():
        coarse = counts.reshape(4, 4, 3 * 2 * 2, 4).sum(2)
        coarse = coarse / coarse.sum(-1, keepdims=True)
        p_idx, g_idx = np.divmod(np.arange(n_cells) // (3 * 2 * 2), 4)
        probs[sparse] = coarse[p_idx[sparse], g_idx[sparse]]
    bonus_cum = np.cumsum(probs, axis=1)

    # defensive contribution dispersion (only seasons where it is recorded)
    r = {}
    dc = rows[(rows["minutes"] >= 80) & rows["defcon"].notna()]
    for pos in POSITIONS:
        x = dc.loc[dc["pos"] == pos, "defcon"].to_numpy(float)
        if len(x) > 50 and x.var() > x.mean() > 0:
            r[pos] = float(x.mean() ** 2 / (x.var() - x.mean()))
        else:
            r[pos] = 6.0
    return LeagueFactors(assist_factor, goal_factor, pen_rate, pen_conv, league_lambda, bonus_cum, r)


# ---------------------------------------------------------------------- player states
def _price_prior(df: pd.DataFrame, rate: str, n90: str, floor: float) -> pd.Series:
    """Per-position weighted linear fit of a rate on price, evaluated for every row."""
    out = pd.Series(floor, index=df.index, dtype=float)
    for pos, g in df.groupby("pos"):
        fit = g[(g[n90] >= 5) & g[rate].notna()]
        if len(fit) < 8:
            out.loc[g.index] = max(float(fit[rate].median()) if len(fit) else floor, floor)
            continue
        w = fit[n90].clip(upper=30)
        x = fit["value"].to_numpy(float)
        A = np.vstack([np.ones_like(x), x]).T * np.sqrt(w.to_numpy())[:, None]
        coef, *_ = np.linalg.lstsq(A, fit[rate].to_numpy(float) * np.sqrt(w.to_numpy()), rcond=None)
        out.loc[g.index] = np.maximum(coef[0] + coef[1] * g["value"].to_numpy(float), floor)
    return out


def build_states(pm: pd.DataFrame, shots: pd.DataFrame, cutoff: pd.Timestamp, universe: pd.DataFrame,
                 params: PlayerParams | None = None) -> pd.DataFrame:
    """universe: code, pos, team_code, value (price) [, selected, pen_order, status, chance_next, news]."""
    p = params or PlayerParams()
    u = universe.drop_duplicates("code").set_index("code").copy()
    hist = pm[(pm["kickoff"] < cutoff) & (pm["kickoff"] >= cutoff - pd.Timedelta(days=p.rate_window))]
    hist = hist[hist["code"].isin(u.index)]

    # ---------------- minutes model (last N team matches, exponential decay)
    h = hist.sort_values("kickoff", ascending=False)
    h = h[h.groupby("code").cumcount() < p.min_rows].copy()
    h["w"] = p.min_decay ** h.groupby("code").cumcount()
    started = np.where(h["starts"].notna(), h["starts"].fillna(0) > 0, h["minutes"] >= 60)
    h["st"] = started.astype(float)
    h["m60"] = (h["st"] > 0) & (h["minutes"] >= 60)
    h["subapp"] = (h["st"] == 0) & (h["minutes"] > 0)
    g = h.assign(
        w_st=h["w"] * h["st"], w_nst=h["w"] * (1 - h["st"]), w_sub=h["w"] * h["subapp"],
        w_60=h["w"] * h["m60"], w_60m=h["w"] * h["m60"] * h["minutes"],
        w_early=h["w"] * ((h["st"] > 0) & ~h["m60"]), w_earlym=h["w"] * ((h["st"] > 0) & ~h["m60"]) * h["minutes"],
        w_subm=h["w"] * h["subapp"] * h["minutes"],
    ).groupby("code")[["w", "w_st", "w_nst", "w_sub", "w_60", "w_60m", "w_early", "w_earlym", "w_subm"]].sum()
    g = g.reindex(u.index).fillna(0.0)
    prior_start = np.clip((u["value"].astype(float) - 4.0) / 5.0, 0.08, 0.6)
    u["p_start"] = (g["w_st"] + 1.0 * prior_start) / (g["w"] + 1.0)
    u["p60"] = (g["w_60"] + 2 * 0.82) / (g["w_st"] + 2)
    u["p_sub"] = (g["w_sub"] + 0.6 * 0.3) / (g["w_nst"] + 0.6)
    u["frac60"] = np.clip(np.where(g["w_60"] > 0, g["w_60m"] / g["w_60"].replace(0, np.nan) / 90, 0.97), 0.67, 1.0)
    u["frac_early"] = np.clip(np.where(g["w_early"] > 0, g["w_earlym"] / g["w_early"].replace(0, np.nan) / 90, 0.5), 0.1, 0.66)
    u["frac_sub"] = np.clip(np.where(g["w_sub"] > 0, g["w_subm"] / g["w_sub"].replace(0, np.nan) / 90, 0.2), 0.03, 0.6)
    last6 = h[h.groupby("code").cumcount() < 6]
    u["mins_last6"] = last6.groupby("code")["minutes"].apply(list).reindex(u.index)
    u["n_hist"] = h.groupby("code").size().reindex(u.index).fillna(0).astype(int)

    # ---------------- per-90 rates with recency weights, shrunk to a position x price prior
    r = hist[hist["minutes"] > 0].copy()
    r["wr"] = 0.5 ** ((cutoff - r["kickoff"]).dt.total_seconds() / 86400 / p.rate_half_life)
    r["wm"] = r["wr"] * r["minutes"] / 90
    r["xa_ok"] = r["xa"].notna()
    r["dc_ok"] = r["defcon"].notna()
    agg = r.assign(
        npxg_w=r["wr"] * r["npxg"], xa_w=r["wr"] * r["xa"].fillna(0), wm_xa=r["wm"] * r["xa_ok"],
        yc_w=r["wr"] * r["yc"].fillna(0), saves_w=r["wr"] * r["saves"].fillna(0),
        dc_w=r["wr"] * r["defcon"].fillna(0), wm_dc=r["wm"] * r["dc_ok"],
        shots_w=r["wr"] * r["np_shots"], box_w=r["wr"] * r["box_shots"],
    ).groupby("code")[["wm", "npxg_w", "xa_w", "wm_xa", "yc_w", "saves_w", "dc_w", "wm_dc", "shots_w", "box_w"]].sum()
    agg = agg.reindex(u.index).fillna(0.0)
    u["n90"] = agg["wm"]
    u["n90_xa"] = agg["wm_xa"]
    u["n90_dc"] = agg["wm_dc"]
    with np.errstate(divide="ignore", invalid="ignore"):
        u["npxg90_raw"] = agg["npxg_w"] / agg["wm"]
        u["xa90_raw"] = agg["xa_w"] / agg["wm_xa"]
        u["yc90_raw"] = agg["yc_w"] / agg["wm"]
        u["saves90_raw"] = agg["saves_w"] / agg["wm"]
        u["defcon90_raw"] = agg["dc_w"] / agg["wm_dc"]
        u["shots90"] = agg["shots_w"] / agg["wm"]
        u["box_share"] = agg["box_w"] / agg["shots_w"]
    u = u.reset_index()
    for rate, n90, k, floor in (("npxg90", "n90", p.k_npxg, 0.005), ("xa90", "n90_xa", p.k_xa, 0.005),
                                 ("yc90", "n90", p.k_yc, 0.02), ("saves90", "n90", p.k_saves, 0.0),
                                 ("defcon90", "n90_dc", p.k_defcon, 1.0)):
        prior = _price_prior(u, rate + "_raw", n90, floor)
        raw = u[rate + "_raw"].fillna(prior)
        u[rate] = (u[n90] * raw + k * prior) / (u[n90] + k)
        u[rate + "_prior"] = prior
    u.loc[u["pos"] != "GKP", "saves90"] = 0.0

    # ---------------- penalty duty: share of the current team's penalties in the window
    sh = shots[(shots["kickoff"] < cutoff) & (shots["kickoff"] >= cutoff - pd.Timedelta(days=p.rate_window))
               & (shots["situation"] == "penalty")].copy()
    sh["wr"] = 0.5 ** ((cutoff - sh["kickoff"]).dt.total_seconds() / 86400 / p.rate_half_life)
    team_pen = sh.groupby("team_code")["wr"].sum()
    mine = sh[sh["code"].notna()].assign(code=lambda d: d["code"].astype(int))
    mine = mine.merge(u[["code", "team_code"]], on=["code", "team_code"])  # pens taken for the current club
    own_pen = mine.groupby("code")["wr"].sum()
    u["pen_share"] = (own_pen.reindex(u["code"]).fillna(0).to_numpy()
                      / (team_pen.reindex(u["team_code"]).fillna(0).to_numpy() + p.k_pen))
    if "pen_order" in u.columns:  # live: official order from FPL
        order = pd.to_numeric(u["pen_order"], errors="coerce")
        u.loc[order == 1, "pen_share"] = np.maximum(u.loc[order == 1, "pen_share"], 0.85)
        u.loc[order == 2, "pen_share"] = np.maximum(u.loc[order == 2, "pen_share"], 0.1)
    u["pen_share"] = u["pen_share"].clip(0, 0.95)
    return u


# ---------------------------------------------------------------------- availability (live only)
_MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
_DATE_RE = re.compile(r"(?:expected back|until)\s+(\d{1,2})\s+([A-Za-z]{3})", re.I)


def return_date(news: str, ref: datetime) -> datetime | None:
    m = _DATE_RE.search(news or "")
    if not m:
        return None
    day, mon = int(m.group(1)), _MONTHS.get(m.group(2).lower())
    if not mon:
        return None
    year = ref.year + (1 if mon < ref.month - 6 else 0)
    try:
        return datetime(year, mon, day, tzinfo=ref.tzinfo)
    except ValueError:
        return None


def availability(status: str, chance: float | None, news: str, deadlines: list[pd.Timestamp],
                 now: datetime) -> list[float]:
    """Probability the player is available for each upcoming GW (by deadline)."""
    if status == "a":
        return [1.0] * len(deadlines)
    if status == "u":
        return [0.0] * len(deadlines)
    back = return_date(news, now)
    first = (chance / 100) if chance is not None and not pd.isna(chance) else (0.0 if status in ("i", "s", "n") else 0.5)
    out = []
    for k, dl in enumerate(deadlines):
        if back is not None:
            out.append(0.9 if dl.to_pydatetime() >= back else min(first, 0.25) if k == 0 else 0.0)
        elif status == "d":
            out.append(min(1.0, first + 0.25 * k))
        elif status == "s":
            out.append(first if k == 0 else 0.75)
        else:  # injured / not in squad, no date given
            out.append([first, 0.25, 0.45, 0.6, 0.7, 0.75][min(k, 5)])
    return out
