"""Player state as of a cutoff: minutes model + shrunk per-90 rates + penalty duty + availability.

Minutes: P(start) comes from a logistic model on the latest team matches (START_COEF); P(60+ | start),
P(sub appearance) and the minutes fractions from decayed, shrunk averages of the same matches. Live, a run of
matches missed through an injury or a ban that FPL flags leaves those matches (explained_absences).

History is cut at the deadline. The backtest supplies its own fit for seasons used to train the live model.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

import numpy as np
import pandas as pd

from . import participation

POSITIONS = ["GKP", "DEF", "MID", "FWD"]


# P(start) of the next match: a logistic model on the player's last START_ROWS team matches.
# Fitted on 2022-23 to 2024-25 (40,538 player-gameweeks with one match, every history cut at the deadline) and
# checked on 2025-26 and 2026-27 (19,996), which it never saw: log-loss 0.461 there (0.520 for the shrinkage
# estimator it replaces), 53.1% predicted for 53.1% observed starts (lot 1.1, docs/phase-2-plan.md).
#   fast, slow  : start rates with decay 0.5 and 0.9 per match, smoothed (+0.3 starts, +1 match), as logits
#   last_start  : started the latest match
#   zero_streak : latest matches in a row without a minute (up to 5): injury, suspension or out of the squad
#   price       : (price - 4) / 5, clipped to [0, 1.5]
#   history     : share of the START_ROWS matches the player has in the window (new signings have few)
MINUTES_TRAINED_THROUGH = "2024-25"
START_ROWS = 15
START_COEF = {"const": -0.168, "fast": 0.196, "slow": 0.45, "last_start": 0.856, "zero_streak": -0.636,
              "price": 0.194, "history": 0.11, "gkp": 0.497}

# First match back after an absence that FPL's flag explains (lot 1.3). The zero_streak term above reads a run
# of matches without a minute as a player left out; for an injured or banned regular that is wrong, and once
# FPL lists him as available or doubtful again the model gave him almost no chance to start (a regular out for
# 4 to 9 matches: 2 to 4 %). Live only: the run is dropped from the minutes history and P(start) is multiplied
# by RETURN_FACTOR, by the run's length. Fitted on the first match back of 1,506 regulars (started 6 of their
# 10 matches before the run) in 2022-23 to 2024-25, checked on 664 in 2025-26 and 2026-27: 57 % started,
# 26 % predicted before, 60 % now (log-loss 1.02 -> 0.63). Measured on the players who played that match, so a
# little generous for one left on the bench. From the second match back the run stays in the history: the
# model is better calibrated with it (log-loss 0.604 against 0.614 without).
RETURN_FACTOR = ((6, 0.51), (4, 0.58), (2, 0.74), (1, 0.90))  # (run of at least n matches, factor)


def return_factor(k: int) -> float:
    for n, f in RETURN_FACTOR:
        if k >= n:
            return f
    return 1.0


@dataclass
class PlayerParams:
    min_decay: float = 0.78          # weight of the k-th most recent team match: decay**k
    min_rows: int = 10
    # priors of P(60+ | start) and P(sub appearance | no start): (weight in matches, value), fitted with START_COEF
    p60_prior: tuple[float, float] = (4.0, 0.92)
    sub_prior: tuple[float, float] = (1.0, 0.35)
    rate_half_life: float = 200.0     # days
    rate_window: int = 450            # days
    k_npxg: float = 5.0               # prior strength in "90s"
    k_xa: float = 5.0
    k_yc: float = 12.0
    k_saves: float = 6.0
    k_defcon: float = 5.0
    k_pen: float = 1.0
    start_coef: dict[str, float] | None = None  # None selects the published fit
    calibrate_participation: bool = True


@dataclass
class LeagueFactors:
    assist_factor: float        # FPL assists per Opta xA
    goal_factor: float          # non-penalty goals per npxG
    pen_rate: float             # penalties per team-match
    pen_conv: float             # penalty conversion
    league_lambda: float        # average team goals per match
    bonus_cum: np.ndarray       # [cells, 4] cumulative P(bonus = 0..3)
    defcon_r: dict[str, float]  # negative-binomial dispersion per position
    # the same two factors per position (None: the league factor for everyone). FPL credits forwards with about
    # 2.1 assists per Opta xA, midfielders 1.35 and defenders 1.2, and defenders score 0.75-0.93 goals per npxG
    goal_pos: dict[str, float] | None = None
    assist_pos: dict[str, float] | None = None

    def goal(self, pos) -> np.ndarray:
        """Goal factor of each position in `pos`."""
        return np.array([(self.goal_pos or {}).get(p, self.goal_factor) for p in pos], dtype=float)

    def assist(self, pos) -> np.ndarray:
        """Assist factor of each position in `pos`."""
        return np.array([(self.assist_pos or {}).get(p, self.assist_factor) for p in pos], dtype=float)


# ---------------------------------------------------------------------- league factors
def bonus_cell(pos_idx, g, a, cs, m60):
    return (((pos_idx * 4 + np.minimum(g, 3)) * 3 + np.minimum(a, 2)) * 2 + cs) * 2 + m60


FACTOR_PRIOR = 20.0  # weight of the league factor in a position's factor, in xA (or npxG) units


def league_factors(pm: pd.DataFrame, shots: pd.DataFrame, team_matches: pd.DataFrame,
                   cutoff: pd.Timestamp, window_days: int = 730) -> LeagueFactors:
    lo = cutoff - pd.Timedelta(days=window_days)
    rows = pm[(pm["kickoff"] < cutoff) & (pm["kickoff"] >= lo)]
    ok = rows[rows["opta_ok"]]
    assist_factor = float(ok["assists"].sum() / max(ok["xa"].sum(), 1e-6))
    npg = (rows["goals"] - rows["pen_goals"]).clip(lower=0)
    goal_factor = float(npg.sum() / max(rows["npxg"].sum(), 1e-6))
    # per position, shrunk to the league factor (goalkeepers have almost no xA)
    a = ok.groupby("pos")[["assists", "xa"]].sum()
    assist_pos = {p: float((a["assists"].get(p, 0.0) + FACTOR_PRIOR * assist_factor) / (a["xa"].get(p, 0.0) + FACTOR_PRIOR))
                  for p in POSITIONS}
    g = rows.assign(npg=npg).groupby("pos")[["npg", "npxg"]].sum()
    goal_pos = {p: float((g["npg"].get(p, 0.0) + FACTOR_PRIOR * goal_factor) / (g["npxg"].get(p, 0.0) + FACTOR_PRIOR))
                for p in POSITIONS}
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
    return LeagueFactors(assist_factor, goal_factor, pen_rate, pen_conv, league_lambda, bonus_cum, r, goal_pos, assist_pos)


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


def start_features(hist: pd.DataFrame, u: pd.DataFrame) -> dict[str, np.ndarray]:
    """Shared by historical fitting and prediction.
    hist: player-match rows before the cutoff; u: players indexed by code, with their price in `value`."""
    h = hist.sort_values("kickoff", ascending=False)
    h = h[h.groupby("code").cumcount() < START_ROWS].copy()
    k = h.groupby("code").cumcount().to_numpy()
    st = np.where(h["starts"].notna(), h["starts"].fillna(0) > 0, h["minutes"] >= 60)
    rows = pd.Index(u.index).get_indexer(h["code"])
    keep = rows >= 0
    n = len(u)
    S = np.zeros((n, START_ROWS))
    Z = np.zeros((n, START_ROWS))  # 1 for a match the player has without a minute
    H = np.zeros((n, START_ROWS))
    S[rows[keep], k[keep]] = st[keep]
    Z[rows[keep], k[keep]] = (h["minutes"].fillna(0).to_numpy() <= 0)[keep] & ~st[keep]
    H[rows[keep], k[keep]] = 1.0

    def rate(decay: float) -> np.ndarray:
        w = decay ** np.arange(START_ROWS)
        r = ((S * w).sum(1) + 0.3) / ((H * w).sum(1) + 1.0)
        return np.log(r / (1 - r))

    streak = np.cumprod(Z[:, :5], axis=1).sum(1)
    price = np.clip((u["value"].astype(float).to_numpy() - 4.0) / 5.0, 0.0, 1.5)
    return {"fast": rate(0.5), "slow": rate(0.9), "last_start": S[:, 0], "zero_streak": streak,
            "price": price, "history": H.sum(1) / START_ROWS, "gkp": u["pos"].to_numpy() == "GKP"}


def start_probability(hist: pd.DataFrame, u: pd.DataFrame, coef: dict[str, float] | None = None) -> pd.Series:
    """P(start) from the latest START_ROWS team matches."""
    c = START_COEF if coef is None else coef
    eta = c["const"]
    for name, values in start_features(hist, u).items():
        eta = eta + c[name] * values
    return pd.Series(1.0 / (1.0 + np.exp(-eta)), index=u.index)


def explained_absences(hist: pd.DataFrame, u: pd.DataFrame, ref: datetime) -> tuple[pd.Index, pd.Series]:
    """The current run of matches without a minute, when FPL's flag explains it and the next match can be the
    first one back: rows of `hist` to leave out of the minutes model, and the run's length per player (0 when
    nothing is explained). A run is explained when the player is
    - doubtful (status d),
    - injured, banned or unavailable with a return date in the news (i, s, n),
    - available again (status a, news cleared) and the flag was lifted after his latest match.
    A player available before his latest match who still did not play was left out: nothing is explained.
    u: players indexed by code, with status, news and news_added. Without them (the backtest, which has no
    flags) nothing is explained. ref: the date the news is read at (for the year of a return date)."""
    none = (hist.index[:0], pd.Series(0, index=u.index, dtype=int))
    if not {"status", "news", "news_added"}.issubset(u.columns) or hist.empty:
        return none
    h = hist[hist["code"].isin(u.index)].sort_values(["code", "kickoff"], ascending=[True, False])
    zero = (h["minutes"].fillna(0) <= 0).astype(int)
    run = h[zero.groupby(h["code"]).cumprod().astype(bool)]
    if run.empty:
        return none
    k = run.groupby("code").size()
    latest = run.groupby("code")["kickoff"].max()
    status = u["status"].reindex(k.index).fillna("a")
    news = u["news"].reindex(k.index).fillna("").astype(str)
    lifted = pd.to_datetime(u["news_added"].reindex(k.index), utc=True, errors="coerce", format="ISO8601")
    dated = news.map(lambda s: return_date(s, ref) is not None)
    ok = ((status == "d") | (status.isin(["i", "s", "n"]) & dated)
          | ((status == "a") & (news == "") & (lifted > latest)))
    codes = ok[ok].index
    return run.index[run["code"].isin(codes)], k[codes].reindex(u.index).fillna(0).astype(int)


def build_states(pm: pd.DataFrame, shots: pd.DataFrame, cutoff: pd.Timestamp, universe: pd.DataFrame,
                 params: PlayerParams | None = None) -> pd.DataFrame:
    """universe: code, pos, team_code, value (price) [, selected, pen_order, status, news, news_added]."""
    p = params or PlayerParams()
    u = universe.drop_duplicates("code").set_index("code").copy()
    hist = pm[(pm["kickoff"] < cutoff) & (pm["kickoff"] >= cutoff - pd.Timedelta(days=p.rate_window))]
    # Early substitutions are rare. Estimate their frequency and duration across the position,
    # before filtering to today's squad. Missing start flags cannot identify long substitute spells.
    subs = hist.loc[(hist["starts"] == 0) & (hist["minutes"] > 0), ["pos", "minutes"]]
    long_sub = subs["minutes"] >= 60
    long_rate = long_sub.groupby(subs["pos"]).mean()
    long_minutes = subs[long_sub].groupby("pos")["minutes"].mean()
    u["p_sub60"] = u["pos"].map(long_rate).fillna(0.0)
    u["frac_sub60"] = u["pos"].map(long_minutes).fillna(60).clip(60, 90) / 90

    hist = hist[hist["code"].isin(u.index)]
    # live only: an absence FPL's flag explains leaves the minutes model (lot 1.3, RETURN_FACTOR)
    drop, back = explained_absences(hist, u, cutoff.to_pydatetime())
    mhist = hist.drop(index=drop)

    # ---------------- minutes model (last N team matches, exponential decay)
    shown = hist.sort_values("kickoff", ascending=False)
    shown = shown[shown.groupby("code").cumcount() < 6]
    h = mhist.sort_values("kickoff", ascending=False)
    h = h[h.groupby("code").cumcount() < p.min_rows].copy()
    h["w"] = p.min_decay ** h.groupby("code").cumcount()
    started = np.where(h["starts"].notna(), h["starts"].fillna(0) > 0, h["minutes"] >= 60)
    h["st"] = started.astype(float)
    h["m60"] = (h["st"] > 0) & (h["minutes"] >= 60)
    h["subapp"] = (h["st"] == 0) & (h["minutes"] > 0)
    short_sub = h["subapp"] & (h["minutes"] < 60)
    g = h.assign(
        w_st=h["w"] * h["st"], w_nst=h["w"] * (1 - h["st"]), w_sub=h["w"] * h["subapp"],
        w_60=h["w"] * h["m60"], w_60m=h["w"] * h["m60"] * h["minutes"],
        w_early=h["w"] * ((h["st"] > 0) & ~h["m60"]), w_earlym=h["w"] * ((h["st"] > 0) & ~h["m60"]) * h["minutes"],
        w_short=h["w"] * short_sub, w_shortm=h["w"] * short_sub * h["minutes"],
    ).groupby("code")[["w", "w_st", "w_nst", "w_sub", "w_60", "w_60m", "w_early", "w_earlym", "w_short", "w_shortm"]].sum()
    g = g.reindex(u.index).fillna(0.0)
    u["p_start"] = start_probability(mhist, u, p.start_coef) * back.map(return_factor).to_numpy()
    u["back_after"] = back
    (b60, p60_0), (bsub, sub_0) = p.p60_prior, p.sub_prior
    u["p60"] = (g["w_60"] + b60 * p60_0) / (g["w_st"] + b60)
    u["p_sub"] = (g["w_sub"] + bsub * sub_0) / (g["w_nst"] + bsub)
    u["frac60"] = np.clip(np.where(g["w_60"] > 0, g["w_60m"] / g["w_60"].replace(0, np.nan) / 90, 0.97), 0.67, 1.0)
    u["frac_early"] = np.clip(np.where(g["w_early"] > 0, g["w_earlym"] / g["w_early"].replace(0, np.nan) / 90, 0.5), 0.1, 0.66)
    short_minutes = g["w_shortm"] / g["w_short"].replace(0, np.nan)
    u["frac_sub"] = short_minutes.fillna(18).clip(1, 59) / 90
    u["mins_last6"] = shown.groupby("code")["minutes"].apply(list).reindex(u.index)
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
    # The published calibration must never enter a training-season walk-forward fit.
    # Flag-explained returns already have a separate first-game-back correction.
    if (p.calibrate_participation and p.start_coef is None
            and (cutoff.year, cutoff.month) >= (int(MINUTES_TRAINED_THROUGH[:4]) + 1, 7)):
        x = participation.features(hist, u.loc[u.back_after.eq(0)])
        u = participation.apply(u, x, participation.COEFFICIENTS)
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
                 now: datetime, *, week_offset: int = 0) -> list[float]:
    """Availability at the supplied match dates, indexed by gameweek from the next round."""
    if status == "a":
        return [1.0] * len(deadlines)
    if status == "u":
        return [0.0] * len(deadlines)
    back = return_date(news, now)
    explicit = pd.notna(chance) and 0 <= chance <= 100
    first = chance / 100 if explicit else (0.0 if status in ("i", "s", "n") else 0.5)
    out = []
    for k, dl in enumerate(deadlines, start=week_offset):
        if k == 0 and explicit:
            # The numeric next-round flag is more specific than a date parsed from news.
            out.append(first)
        elif back is not None:
            out.append(0.9 if dl.to_pydatetime() >= back else min(first, 0.25) if k == 0 else 0.0)
        elif status == "d":
            out.append(min(1.0, first + 0.25 * k))
        elif status == "s":
            out.append(first if k == 0 else 0.75)
        else:  # injured / not in squad, no date given
            out.append([first, 0.25, 0.45, 0.6, 0.7, 0.75][min(k, 5)])
    return out
