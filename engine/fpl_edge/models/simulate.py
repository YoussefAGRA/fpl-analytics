"""Monte Carlo FPL points, correlated with the simulated scoreline.

For every fixture we draw N scorelines from the Dixon-Coles matrix. Each player's goals are a
binomial thinning of his team's goals (share = his expected goals / team lambda), assists thin
the remaining team goals, clean sheets and goals conceded come from the same draw, so haul
probabilities respect the match context. Minutes, saves, defensive contributions, cards and
bonus are sampled per player. Expected points are the simulation means.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from .dixon_coles import MAX_GOALS, DCModel
from .players import POSITIONS, LeagueFactors, bonus_cell

COMPONENTS = ["appearance", "goals", "assists", "clean_sheet", "conceded", "saves", "defcon", "bonus", "cards"]


@dataclass
class Rules:
    goal: dict
    cs: dict
    gc_per2: dict
    defcon_pts: dict
    defcon_threshold: dict
    assist: int = 3
    saves_per_pt: int = 3

    @classmethod
    def from_scoring(cls, sc: dict, defcon_enabled: bool = True) -> "Rules":
        return cls(
            goal=dict(sc["goal"]), cs=dict(sc["cs"]), gc_per2=dict(sc["gc"]),
            defcon_pts=dict(sc.get("defcon") or {}) if defcon_enabled else {p: 0 for p in POSITIONS},
            defcon_threshold=dict(sc["defcon_threshold"]), assist=sc["assist"],
        )

    @classmethod
    def historical(cls, season: str) -> "Rules":
        """Rules in force in a past season (defensive contribution points exist from 2025-26)."""
        defcon = season >= "2025-26"
        return cls(goal={"GKP": 6, "DEF": 6, "MID": 5, "FWD": 4},
                   cs={"GKP": 4, "DEF": 4, "MID": 1, "FWD": 0}, gc_per2={"GKP": -1, "DEF": -1, "MID": 0, "FWD": 0},
                   defcon_pts={"GKP": 0, "DEF": 2, "MID": 2, "FWD": 2} if defcon else {p: 0 for p in POSITIONS},
                   defcon_threshold={"DEF": 10, "MID": 12, "FWD": 12, "GKP": 999})


def _fixture_draws(dc: DCModel, h: int, a: int, n: int, rng: np.random.Generator):
    m = dc.matrix(h, a).ravel()
    idx = rng.choice(m.size, size=n, p=m)
    return idx // (MAX_GOALS + 1), idx % (MAX_GOALS + 1)


def simulate_gw(states: pd.DataFrame, fixtures: list[tuple[int, int]], dc: DCModel, lf: LeagueFactors,
                rules: Rules, n: int, rng: np.random.Generator, avail: np.ndarray | None = None,
                matchup: dict | None = None, keep_draws: bool = False) -> dict:
    """Simulate one gameweek.

    states   : output of players.build_states (one row per player)
    fixtures : list of (home_code, away_code) in this GW (doubles appear twice for a team)
    avail    : per-player availability probability for this GW (default 1)
    matchup  : optional {(code, opp_code): multiplier on attacking output}
    returns  : {"points": [players, n] int16 (if keep_draws), "summary": DataFrame}
    """
    k = len(states)
    total = np.zeros((k, n), dtype=np.int16)
    comp = {c: np.zeros(k) for c in COMPONENTS}
    mins = np.zeros(k)
    p_play = np.zeros(k)
    p_60 = np.zeros(k)
    n_fix = np.zeros(k, dtype=int)
    avail = np.ones(k) if avail is None else np.asarray(avail, dtype=float)
    team = states["team_code"].to_numpy()
    pos = states["pos"].to_numpy()
    pos_idx = pd.Series(pos).map({p: i for i, p in enumerate(POSITIONS)}).to_numpy()
    goal_pts = np.array([rules.goal[p] for p in pos])
    cs_pts = np.array([rules.cs[p] for p in pos])
    gc_pts = np.array([rules.gc_per2[p] for p in pos])
    dc_pts = np.array([rules.defcon_pts.get(p, 0) for p in pos])
    dc_thr = np.array([rules.defcon_threshold.get(p, 999) for p in pos])
    dc_r = np.array([lf.defcon_r.get(p, 6.0) for p in pos])
    codes = states["code"].to_numpy()

    for h, a in fixtures:
        hg, ag = _fixture_draws(dc, h, a, n, rng)
        lh, la = dc.lambdas(h, a)
        for side, opp, T, C, lam, lam_opp in ((h, a, hg, ag, lh, la), (a, h, ag, hg, la, lh)):
            idx = np.where(team == side)[0]
            if idx.size == 0:
                continue
            s = states.iloc[idx]
            m = len(idx)
            n_fix[idx] += 1
            # ---- minutes state
            av = avail[idx][:, None]
            ps = av * s["p_start"].to_numpy()[:, None]
            p60 = s["p60"].to_numpy()[:, None]
            psub = av * (1 - s["p_start"].to_numpy()[:, None]) * s["p_sub"].to_numpy()[:, None]
            u = rng.random((m, n))
            st60 = u < ps * p60
            early = (u >= ps * p60) & (u < ps)
            sub = (u >= ps) & (u < ps + psub)
            f = np.where(st60, s["frac60"].to_numpy()[:, None],
                         np.where(early, s["frac_early"].to_numpy()[:, None],
                                  np.where(sub, s["frac_sub"].to_numpy()[:, None], 0.0)))
            played = f > 0
            # ---- attacking output, scaled by the fixture's expected team goals
            base = dc.baseline(side)
            scale = lam / max(base, 1e-6)
            mult = np.ones(m)
            if matchup:
                mult = np.array([matchup.get((c, opp), 1.0) for c in codes[idx]])
            g90 = (s["npxg90"].to_numpy() * lf.goal_factor * scale * mult
                   + s["pen_share"].to_numpy() * lf.pen_rate * (lam / lf.league_lambda) * lf.pen_conv)
            a90 = s["xa90"].to_numpy() * lf.assist_factor * scale * np.sqrt(mult)
            share_g = np.clip(g90 / max(lam, 1e-6), 0, 0.9)[:, None]
            share_a = np.clip(a90 / np.maximum(lam - g90, 0.05), 0, 0.9)[:, None]
            G = rng.binomial(np.broadcast_to(T, (m, n)), np.clip(share_g * f, 0, 1))
            A = rng.binomial(np.broadcast_to(T, (m, n)) - G, np.clip(share_a * f, 0, 1))
            # ---- defence
            cs = (C == 0)[None, :] & st60
            conceded = rng.binomial(np.broadcast_to(C, (m, n)), np.clip(f, 0, 1))
            gc = (conceded // 2) * gc_pts[idx][:, None]
            opp_base = dc.baseline(opp)
            sv_mean = s["saves90"].to_numpy()[:, None] * f * (lam_opp / max(opp_base, 1e-6))
            saves = rng.poisson(sv_mean) // 3
            dmean = np.maximum(s["defcon90"].to_numpy()[:, None] * f, 1e-6)
            r = dc_r[idx][:, None]
            dcount = rng.negative_binomial(r, r / (r + dmean))
            dcp = np.where(played & (dcount >= dc_thr[idx][:, None]), dc_pts[idx][:, None], 0)
            yc = (rng.random((m, n)) < s["yc90"].to_numpy()[:, None] * f).astype(np.int16)
            # ---- bonus from the empirical conditional distribution
            cell = bonus_cell(pos_idx[idx][:, None], G, A, cs.astype(int), st60.astype(int))
            cum = lf.bonus_cum[cell]
            bonus = (rng.random((m, n))[..., None] > cum[..., :3]).sum(-1) * played
            # ---- total
            app = played.astype(np.int16) + st60.astype(np.int16)
            pts = (app + G * goal_pts[idx][:, None] + A * rules.assist + cs * cs_pts[idx][:, None] + gc
                   + saves * (pos[idx] == "GKP")[:, None] + dcp + bonus - yc)
            total[idx] += pts.astype(np.int16)
            for name, val in (("appearance", app), ("goals", G * goal_pts[idx][:, None]), ("assists", A * rules.assist),
                              ("clean_sheet", cs * cs_pts[idx][:, None]), ("conceded", gc),
                              ("saves", saves * (pos[idx] == "GKP")[:, None]), ("defcon", dcp), ("bonus", bonus),
                              ("cards", -yc)):
                comp[name][idx] += val.mean(1)
            mins[idx] += (f * 90).mean(1)
            p_play[idx] = 1 - (1 - p_play[idx]) * (1 - played.mean(1))
            p_60[idx] = np.maximum(p_60[idx], st60.mean(1))

    pts = total.astype(float)
    q = np.percentile(pts, [10, 25, 50, 75, 90], axis=1)
    summary = pd.DataFrame({
        "code": codes, "n_fixtures": n_fix, "xpts": pts.mean(1), "sd": pts.std(1),
        "p10": q[0], "p25": q[1], "p50": q[2], "p75": q[3], "p90": q[4],
        "p_8plus": (pts >= 8).mean(1), "p_10plus": (pts >= 10).mean(1), "p_15plus": (pts >= 15).mean(1),
        "p_blank": (pts <= 2).mean(1), "exp_minutes": mins, "p_play": p_play, "p_60": p_60,
        **{f"x_{c}": comp[c] for c in COMPONENTS},
    })
    out = {"summary": summary}
    if keep_draws:
        out["points"] = total
    return out


def histogram(points: np.ndarray, max_pts: int = 20) -> list[float]:
    """Share of simulations per points value (<=0 bucketed at 0, >= max bucketed at max)."""
    p = np.clip(points, 0, max_pts)
    return (np.bincount(p, minlength=max_pts + 1) / len(points)).round(4).tolist()
