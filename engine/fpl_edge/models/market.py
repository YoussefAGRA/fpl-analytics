"""Bookmaker odds as a second opinion on each side's expected goals (lot 1.2).

Pre-closing odds (football-data's ``q_*`` columns, collected before the FPL deadline) are turned into the
expected goals of each side under the same score model as Dixon-Coles: Poisson margins with the low-score
correction ``rho``, matched to the home-win, away-win and over-2.5 probabilities. The model then uses

    log lambda = w * log lambda_market + (1 - w) * log lambda_DC

for every match that has odds; the others keep the Dixon-Coles rates. Only the rates of that match change:
a team's baseline (what its players' shares are measured against) stays the Dixon-Coles one, so a market
that expects more goals from a side raises its players' goal and assist rates in proportion.

The weight is chosen on finished matches by ``choose_weight`` (exact-score log-loss). The backtest does it
walk-forward, each season from the seasons before it (none, so no odds, for the first one); the daily build
uses ``MARKET_WEIGHT``, the value that choice gives on every finished season (docs/phase-2-plan.md, lot 1.2).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from .dixon_coles import MAX_GOALS, DCModel, score_matrix

MARKET_WEIGHT = 0.7
WEIGHT_GRID = tuple(round(x, 1) for x in np.arange(0, 1.0001, 0.1))
MIN_MATCHES = 150  # fewer finished matches with odds than this: no odds (weight 0)
MATCH_DAYS = 3     # a market row belongs to a fixture if its date is within this many days of the kick-off


def _probs(lh: float, la: float, rho: float) -> tuple[float, float, float]:
    m = score_matrix(lh, la, rho)
    total = np.add.outer(np.arange(m.shape[0]), np.arange(m.shape[1]))
    return float(np.tril(m, -1).sum()), float(np.triu(m, 1).sum()), float(m[total > 2.5].sum())


def implied_lambdas(p_home: float, p_away: float, p_over25: float | None, rho: float,
                    start: tuple[float, float] = (1.5, 1.2)) -> tuple[float, float] | None:
    """Expected goals (home, away) whose score matrix reproduces the market's probabilities.

    Least squares on P(home win), P(away win) and, when known, P(over 2.5 goals). None when the odds are
    missing or the fit stays far from them (a sign of bad data)."""
    if not (np.isfinite(p_home) and np.isfinite(p_away)) or p_home <= 0 or p_away <= 0 or p_home + p_away >= 1:
        return None
    has_ou = p_over25 is not None and bool(np.isfinite(p_over25)) and 0 < p_over25 < 1

    def loss(x: np.ndarray) -> float:
        ph, pa, po = _probs(float(np.exp(x[0])), float(np.exp(x[1])), rho)
        return (ph - p_home) ** 2 + (pa - p_away) ** 2 + ((po - p_over25) ** 2 if has_ou else 0.0)

    r = minimize(loss, np.log(np.clip(start, 0.2, 5.0)), method="Nelder-Mead",
                 options={"xatol": 1e-6, "fatol": 1e-12, "maxiter": 600})
    if r.fun > 5e-3:
        return None
    lh, la = float(np.exp(r.x[0])), float(np.exp(r.x[1]))
    if not (0.05 < lh < 6 and 0.05 < la < 6):
        return None
    return lh, la


def blend(dc: tuple[float, float], market: tuple[float, float], w: float) -> tuple[float, float]:
    """Geometric mix of two (home, away) expected-goals pairs: w on the market."""
    return (float(np.exp(w * np.log(market[0]) + (1 - w) * np.log(dc[0]))),
            float(np.exp(w * np.log(market[1]) + (1 - w) * np.log(dc[1]))))


def market_row(market: pd.DataFrame | None, home: int, away: int, kickoff=None,
               season: str | None = None) -> pd.Series | None:
    """The pre-closing odds of one fixture: by season (a pairing happens once a season) or, for upcoming
    matches, by kick-off date."""
    if market is None or not len(market) or "q_home" not in market:
        return None
    mm = market[(market["home_code"] == home) & (market["away_code"] == away) & market["q_home"].notna()]
    if season is not None:
        mm = mm[mm["season"] == season]
    elif kickoff is not None and pd.notna(kickoff):
        dd = (pd.to_datetime(mm["date"], utc=True) - pd.Timestamp(kickoff)).abs()
        mm = mm[dd <= pd.Timedelta(days=MATCH_DAYS)]
    else:
        return None
    return mm.iloc[0] if len(mm) else None


def market_lambdas(dc: DCModel, home: int, away: int, q: pd.Series | None) -> tuple[float, float] | None:
    """The market's expected goals for one fixture, under the fitted model's rho."""
    if q is None:
        return None
    over = q.get("q_over25")
    return implied_lambdas(float(q["q_home"]), float(q["q_away"]), float(over) if pd.notna(over) else None,
                           dc.rho, start=dc.fitted_lambdas(home, away))


def with_market(dc: DCModel, market: dict[tuple[int, int], tuple[float, float] | None], w: float) -> DCModel:
    """A copy of ``dc`` whose rates for the fixtures in ``market`` (home, away) -> market lambdas blend in
    the odds with weight ``w``. Fixtures without usable odds keep the fitted rates."""
    if w <= 0:
        return dc.with_overrides({})
    return dc.with_overrides({k: blend(dc.fitted_lambdas(*k), v, w) for k, v in market.items() if v is not None})


def score_logloss(lh: np.ndarray, la: np.ndarray, rho: np.ndarray, hg: np.ndarray, ag: np.ndarray) -> float:
    """Mean -log P(exact score) over matches."""
    out = [-np.log(max(score_matrix(lh[i], la[i], rho[i])[min(hg[i], MAX_GOALS), min(ag[i], MAX_GOALS)], 1e-12))
           for i in range(len(lh))]
    return float(np.mean(out)) if out else float("nan")


def choose_weight(rows: pd.DataFrame | None) -> float:
    """Weight on the market that best predicted the exact scores of finished matches.

    rows: one per match with the fitted rates (lh_dc, la_dc), the market's (mh, ma), rho and the score
    (hg, ag), as the backtest records them. 0 (no odds) with fewer than MIN_MATCHES matches with odds."""
    if rows is None or not len(rows) or "mh" not in rows:
        return 0.0
    r = rows.dropna(subset=["mh", "ma", "lh_dc", "la_dc", "rho", "hg", "ag"])
    if len(r) < MIN_MATCHES:
        return 0.0
    hg, ag, rho = r["hg"].to_numpy(int), r["ag"].to_numpy(int), r["rho"].to_numpy(float)
    lh, la, mh, ma = (r[c].to_numpy(float) for c in ("lh_dc", "la_dc", "mh", "ma"))
    best, best_loss = 0.0, np.inf
    for w in WEIGHT_GRID:
        loss = score_logloss(np.exp(w * np.log(mh) + (1 - w) * np.log(lh)),
                             np.exp(w * np.log(ma) + (1 - w) * np.log(la)), rho, hg, ag)
        if loss < best_loss - 1e-9:
            best, best_loss = float(w), loss
    return best
