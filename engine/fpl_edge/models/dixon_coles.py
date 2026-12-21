"""Dixon-Coles team goals model.

log lambda_home = mu + home + att[h] + def[a]
log lambda_away = mu        + att[a] + def[h]      (def > 0 means leaky)

* target = w * goals + (1 - w) * xG (weighted Poisson likelihood; xG makes it far less noisy)
* exponential time decay (half-life in days) on every match
* ridge prior on att/def: 0 for established clubs, a weaker prior for promoted clubs
* rho (low-score dependence) fitted afterwards on actual integer scores
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar
from scipy.stats import poisson

MAX_GOALS = 10


@dataclass
class DCParams:
    half_life_days: float = 240.0
    w_goals: float = 0.35
    window_days: int = 600
    sigma: float = 0.5
    promoted_att: float = -0.22
    promoted_def: float = 0.22


@dataclass
class DCModel:
    att: dict[int, float]
    dfn: dict[int, float]
    mu: float
    home: float
    rho: float
    n_matches: int
    params: DCParams = field(default_factory=DCParams)
    # per-match expected goals that replace the fitted ones (home, away) -> (lambda_h, lambda_a): the
    # bookmaker blend of models/market.py. Baselines stay the fitted ones.
    overrides: dict[tuple[int, int], tuple[float, float]] = field(default_factory=dict)

    def with_overrides(self, overrides: dict[tuple[int, int], tuple[float, float]]) -> "DCModel":
        return replace(self, overrides=dict(overrides))

    def fitted_lambdas(self, h: int, a: int) -> tuple[float, float]:
        lh = np.exp(self.mu + self.home + self.att.get(h, 0.0) + self.dfn.get(a, 0.0))
        la = np.exp(self.mu + self.att.get(a, 0.0) + self.dfn.get(h, 0.0))
        return float(lh), float(la)

    def lambdas(self, h: int, a: int) -> tuple[float, float]:
        if (h, a) in self.overrides:
            return self.overrides[(h, a)]
        return self.fitted_lambdas(h, a)

    def baseline(self, team: int) -> float:
        """Team's expected goals vs an average opponent, venue-neutral."""
        dbar = float(np.mean(list(self.dfn.values())))
        return float(0.5 * (np.exp(self.mu + self.home + self.att.get(team, 0) + dbar)
                            + np.exp(self.mu + self.att.get(team, 0) + dbar)))

    def conceded_baseline(self, team: int) -> float:
        abar = float(np.mean(list(self.att.values())))
        return float(0.5 * (np.exp(self.mu + self.home + abar + self.dfn.get(team, 0))
                            + np.exp(self.mu + abar + self.dfn.get(team, 0))))

    def matrix(self, h: int, a: int) -> np.ndarray:
        lh, la = self.lambdas(h, a)
        return score_matrix(lh, la, self.rho)

    def predict(self, h: int, a: int) -> dict:
        lh, la = self.lambdas(h, a)
        m = score_matrix(lh, la, self.rho)
        return {
            "lambda_h": lh, "lambda_a": la,
            "p_home": float(np.tril(m, -1).sum()), "p_draw": float(np.trace(m)), "p_away": float(np.triu(m, 1).sum()),
            "cs_home": float(m[:, 0].sum()), "cs_away": float(m[0, :].sum()),
            "p_over25": float(sum(m[i, j] for i in range(MAX_GOALS + 1) for j in range(MAX_GOALS + 1) if i + j > 2.5)),
        }


RESULTS = ("home", "draw", "away")


def score_pick(m: np.ndarray, top_n: int = 3) -> dict:
    """The score a match card shows: the likeliest score of the likeliest result (home win, draw, away win).

    The likeliest exact score of the whole grid is nearly always 1-1, a draw, even when one side is the clear
    favourite. On the 1,560 matches of the walk-forward it was shown 63% of the time and called the right result
    40% of the time; this pick calls it 53% of the time (docs/methodology.md, section 3). `top` keeps the
    likeliest exact scores of the whole grid, 1-1 included, with their probabilities.
    """
    i, j = np.indices(m.shape)
    regions = (i > j, i == j, i < j)
    k = int(np.argmax([m[r].sum() for r in regions]))
    s = np.unravel_index(int(np.where(regions[k], m, -1.0).argmax()), m.shape)
    order = np.argsort(m, axis=None, kind="stable")[::-1][:top_n]
    top = [[int(a), int(b), float(m[a, b])] for a, b in zip(*np.unravel_index(order, m.shape))]
    return {"score": [int(s[0]), int(s[1])], "p_score": float(m[s]), "pick": RESULTS[k], "top": top}


def tau(x, y, lh, la, rho):
    t = np.ones_like(lh, dtype=float)
    t = np.where((x == 0) & (y == 0), 1 - lh * la * rho, t)
    t = np.where((x == 0) & (y == 1), 1 + lh * rho, t)
    t = np.where((x == 1) & (y == 0), 1 + la * rho, t)
    t = np.where((x == 1) & (y == 1), 1 - rho, t)
    return t


def score_matrix(lh: float, la: float, rho: float) -> np.ndarray:
    g = np.arange(MAX_GOALS + 1)
    m = np.outer(poisson.pmf(g, lh), poisson.pmf(g, la))
    m[0, 0] *= 1 - lh * la * rho
    m[0, 1] *= 1 + lh * rho
    m[1, 0] *= 1 + la * rho
    m[1, 1] *= 1 - rho
    m = np.clip(m, 0, None)
    return m / m.sum()


def fit(team_matches: pd.DataFrame, cutoff: pd.Timestamp, teams_needed: list[int] | None = None,
        promoted: set[int] | None = None, params: DCParams | None = None) -> DCModel:
    p = params or DCParams()
    tm = team_matches[(team_matches["kickoff"] < cutoff)
                      & (team_matches["kickoff"] >= cutoff - pd.Timedelta(days=p.window_days))]
    teams = sorted(set(tm["home_code"]) | set(tm["away_code"]) | set(teams_needed or []))
    idx = {t: i for i, t in enumerate(teams)}
    n = len(teams)
    hi = tm["home_code"].map(idx).to_numpy()
    ai = tm["away_code"].map(idx).to_numpy()
    days = (cutoff - tm["kickoff"]).dt.total_seconds().to_numpy() / 86400
    w = 0.5 ** (days / p.half_life_days)
    yh = p.w_goals * tm["hg"].to_numpy(float) + (1 - p.w_goals) * tm["hxg"].to_numpy(float)
    ya = p.w_goals * tm["ag"].to_numpy(float) + (1 - p.w_goals) * tm["axg"].to_numpy(float)
    promoted = promoted or set()
    att0 = np.array([p.promoted_att if t in promoted else 0.0 for t in teams])
    def0 = np.array([p.promoted_def if t in promoted else 0.0 for t in teams])
    s2 = p.sigma ** 2

    def nll(theta):
        mu, home = theta[0], theta[1]
        att, dfn = theta[2:2 + n], theta[2 + n:]
        llh = mu + home + att[hi] + dfn[ai]
        lla = mu + att[ai] + dfn[hi]
        lh, la = np.exp(llh), np.exp(lla)
        f = -np.sum(w * (yh * llh - lh + ya * lla - la))
        f += np.sum((att - att0) ** 2) / (2 * s2) + np.sum((dfn - def0) ** 2) / (2 * s2)
        rh, ra = w * (yh - lh), w * (ya - la)  # d(loglik)/d(log lambda)
        g = np.zeros_like(theta)
        g[0] = -(rh.sum() + ra.sum())
        g[1] = -rh.sum()
        ga, gd = np.zeros(n), np.zeros(n)
        np.add.at(ga, hi, rh)
        np.add.at(ga, ai, ra)
        np.add.at(gd, ai, rh)
        np.add.at(gd, hi, ra)
        g[2:2 + n] = -ga + (att - att0) / s2
        g[2 + n:] = -gd + (dfn - def0) / s2
        return f, g

    theta0 = np.concatenate([[np.log(1.35), 0.15], att0, def0])
    res = minimize(nll, theta0, jac=True, method="L-BFGS-B")
    th = res.x
    att = dict(zip(teams, th[2:2 + n]))
    dfn = dict(zip(teams, th[2 + n:]))
    mu, home = float(th[0]), float(th[1])

    # rho on actual scores
    lh = np.exp(mu + home + th[2:2 + n][hi] + th[2 + n:][ai])
    la = np.exp(mu + th[2:2 + n][ai] + th[2 + n:][hi])
    x, y = tm["hg"].to_numpy(int), tm["ag"].to_numpy(int)

    def rho_nll(r):
        t = tau(x, y, lh, la, r)
        return -np.sum(w * np.log(np.clip(t, 1e-9, None)))

    rho = float(minimize_scalar(rho_nll, bounds=(-0.2, 0.2), method="bounded").x) if len(tm) > 30 else -0.05
    return DCModel(att, dfn, mu, home, rho, len(tm), p)


def promoted_teams(team_matches: pd.DataFrame, season: str, all_seasons: list[str], current_teams: list[int]) -> set[int]:
    """Clubs in ``season`` that did not play the previous season."""
    i = all_seasons.index(season) if season in all_seasons else -1
    if i <= 0:
        return set()
    prev = team_matches[team_matches["season"] == all_seasons[i - 1]]
    prev_teams = set(prev["home_code"]) | set(prev["away_code"])
    return {t for t in current_teams if t not in prev_teams}
