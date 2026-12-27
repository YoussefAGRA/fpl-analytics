"""Monte Carlo FPL points, correlated with the simulated scoreline.

For every fixture we draw N scorelines from the Dixon-Coles matrix. Each team goal has
one scorer among eligible players and at most one different assister. Clean sheets and
goals conceded come from the same draw. Minutes, saves, defensive contributions, cards and
bonus are sampled per player. Expected points are the simulation means.

Random streams: the build passes MatchSeeds, so every match scoreline and every side's players get their own
generator, keyed by (season, gameweek, match, side). The draws then depend on what is simulated, not on when nor
on the order of the fixtures. The backtest passes one numpy Generator per gameweek that every fixture shares, so
its draws remain reproducible for each version of the model.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from .dixon_coles import MAX_GOALS, DCModel
from .players import POSITIONS, LeagueFactors, bonus_cell

COMPONENTS = ["appearance", "goals", "assists", "clean_sheet", "conceded", "saves", "defcon", "bonus", "cards"]
MC_SEED = 7  # base entropy of the build's simulations: changing it re-draws every simulated point
_SCORELINE, _SIDE = 0, 1


def season_number(season: str) -> int:
    """'2026-27' -> 2026."""
    return int(season[:4])


@dataclass(frozen=True)
class MatchSeeds:
    """Random streams of one gameweek, keyed by what is simulated rather than by when.

    stream(home, away) draws the scoreline of that match, and stream(home, away, side) draws the players of the
    team `side` in it. Each stream is derived from (base, season, gameweek, home, away, kind, side) through
    numpy's SeedSequence, so:
    - two runs on the same inputs draw exactly the same points, at any hour;
    - the order of the fixtures and the other matches of the gameweek do not matter;
    - a change in one team's players (a new signing, an injury) only re-draws that team.
    """
    season: str
    gw: int
    base: int = MC_SEED

    def stream(self, home: int, away: int, side: int | None = None) -> np.random.Generator:
        kind, who = (_SCORELINE, 0) if side is None else (_SIDE, int(side))
        return np.random.default_rng([self.base, season_number(self.season), int(self.gw), int(home), int(away),
                                      kind, who])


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


def _allocate_returns(team_goals: np.ndarray, fractions: np.ndarray, g90: np.ndarray, a90: np.ndarray,
                      lam: float, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Allocate individual goal events, returning counts indexed by player and draw."""
    goals = np.zeros(fractions.shape, dtype=np.int16)
    assists = np.zeros_like(goals)
    # One row per goal, including repeated draw indices for multi-goal scorelines.
    draws = np.repeat(np.arange(team_goals.size), team_goals)
    if not draws.size:
        return goals, assists
    minutes = fractions.T[draws]
    weights = minutes * g90
    cumulative = weights.cumsum(axis=1)
    mass = cumulative[:, -1]
    # An empty or zero-threat lineup has no modelled scorer. Leave those events uncredited.
    valid = mass > 0
    if not valid.all():
        draws, minutes, weights = draws[valid], minutes[valid], weights[valid]
        cumulative = cumulative[valid]
        mass = cumulative[:, -1]
    threshold = rng.random(draws.size) * mass
    scorer = (cumulative <= threshold[:, None]).sum(axis=1)
    np.add.at(goals, (scorer, draws), 1)

    # The target assist share a90*f/lambda applies across ALL goals. Condition it
    # on someone else scoring, then exclude the actual scorer of this event.
    other = 1 - weights / mass[:, None]
    target = minutes * a90 / max(lam, 1e-6)
    conditional = np.divide(target, other, out=np.zeros_like(target), where=other > 0)
    conditional[np.arange(draws.size), scorer] = 0
    cumulative = conditional.cumsum(axis=1, out=conditional)
    # Spare probability means no assist. Oversubscribed events share a single assist.
    threshold = rng.random(draws.size) * np.maximum(1.0, cumulative[:, -1])
    assister = (cumulative <= threshold[:, None]).sum(axis=1)
    credited = assister < fractions.shape[0]
    np.add.at(assists, (assister[credited], draws[credited]), 1)
    return goals, assists


def simulate_gw(states: pd.DataFrame, fixtures: list[tuple[int, int]], dc: DCModel, lf: LeagueFactors,
                rules: Rules, n: int, rng: np.random.Generator | MatchSeeds, avail: np.ndarray | None = None,
                matchup: dict | None = None, keep_draws: bool = False,
                track_returns: bool = False) -> dict:
    """Simulate one gameweek.

    states   : output of players.build_states (one row per player)
    fixtures : list of (home_code, away_code) in this GW (doubles appear twice for a team)
    rng      : MatchSeeds (one stream per match and side: the build) or one Generator that every fixture
               draws from in turn (the backtest)
    avail    : per-player availability, vector for a GW or [player, fixture] for dated returns
    matchup  : optional {(code, opp_code): multiplier on attacking output}
    track_returns: add probability of any goal or assist across the gameweek to the summary
    returns  : {"points": [players, n] int16 (if keep_draws), "summary": DataFrame}
    """
    k = len(states)
    total = np.zeros((k, n), dtype=np.int16)
    returned = np.zeros((k, n), dtype=bool) if track_returns else None
    comp = {c: np.zeros(k) for c in COMPONENTS}
    mins = np.zeros(k)
    p_start = np.zeros(k)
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
    gf, af = lf.goal(pos), lf.assist(pos)
    codes = states["code"].to_numpy()
    keyed = isinstance(rng, MatchSeeds)
    if not keyed and not isinstance(rng, np.random.Generator):
        raise TypeError(f"rng must be a numpy Generator or MatchSeeds, not {type(rng).__name__}")

    if avail.ndim == 2 and avail.shape != (k, len(fixtures)):
        raise ValueError("Expected availability by player and fixture")
    for fixture_idx, (h, a) in enumerate(fixtures):
        hg, ag = _fixture_draws(dc, h, a, n, rng.stream(h, a) if keyed else rng)
        lh, la = dc.lambdas(h, a)
        for side, opp, T, C, lam, lam_opp in ((h, a, hg, ag, lh, la), (a, h, ag, hg, la, lh)):
            idx = np.where(team == side)[0]
            if idx.size == 0:
                continue
            rs = rng.stream(h, a, side) if keyed else rng  # this side's stream
            s = states.iloc[idx]
            m = len(idx)
            n_fix[idx] += 1
            # ---- minutes state
            av = (avail[idx, fixture_idx] if avail.ndim == 2 else avail[idx])[:, None]
            ps = av * s["p_start"].to_numpy()[:, None]
            p60 = s["p60"].to_numpy()[:, None]
            psub = av * (1 - s["p_start"].to_numpy()[:, None]) * s["p_sub"].to_numpy()[:, None]
            u = rs.random((m, n))
            st60 = u < ps * p60
            early = (u >= ps * p60) & (u < ps)
            sub = (u >= ps) & (u < ps + psub)
            # Split the substitute interval without changing P(play) or drawing another random number.
            sub_fraction = s["frac_sub"].to_numpy()[:, None]
            if "p_sub60" in s:
                long_sub = sub & (u < ps + psub * s["p_sub60"].to_numpy()[:, None])
                sub_fraction = np.where(long_sub, s["frac_sub60"].to_numpy()[:, None], sub_fraction)
            f = np.where(st60, s["frac60"].to_numpy()[:, None],
                         np.where(early, s["frac_early"].to_numpy()[:, None],
                                  np.where(sub, sub_fraction, 0.0)))
            played = f > 0
            reached60 = f >= 60 / 90
            # ---- attacking output, scaled by the fixture's expected team goals
            base = dc.baseline(side)
            scale = lam / max(base, 1e-6)
            mult = np.ones(m)
            if matchup:
                mult = np.array([matchup.get((c, opp), 1.0) for c in codes[idx]])
            g90 = (s["npxg90"].to_numpy() * gf[idx] * scale * mult
                   + s["pen_share"].to_numpy() * lf.pen_rate * (lam / lf.league_lambda) * lf.pen_conv)
            a90 = s["xa90"].to_numpy() * af[idx] * scale * np.sqrt(mult)
            G, A = _allocate_returns(T, f, g90, a90, lam, rs)
            if returned is not None:
                returned[idx] |= (G > 0) | (A > 0)
            # ---- defence
            conceded = rs.binomial(np.broadcast_to(C, (m, n)), np.clip(f, 0, 1))
            # A goal after substitution cannot erase a player's clean sheet.
            cs = (conceded == 0) & reached60
            gc = (conceded // 2) * gc_pts[idx][:, None]
            opp_base = dc.baseline(opp)
            sv_mean = s["saves90"].to_numpy()[:, None] * f * (lam_opp / max(opp_base, 1e-6))
            saves = rs.poisson(sv_mean) // 3
            dmean = np.maximum(s["defcon90"].to_numpy()[:, None] * f, 1e-6)
            r = dc_r[idx][:, None]
            dcount = rs.negative_binomial(r, r / (r + dmean))
            dcp = np.where(played & (dcount >= dc_thr[idx][:, None]), dc_pts[idx][:, None], 0)
            yc = (rs.random((m, n)) < s["yc90"].to_numpy()[:, None] * f).astype(np.int16)
            # ---- bonus from the empirical conditional distribution
            cell = bonus_cell(pos_idx[idx][:, None], G, A, cs.astype(int), reached60.astype(int))
            cum = lf.bonus_cum[cell]
            bonus = (rs.random((m, n))[..., None] > cum[..., :3]).sum(-1) * played
            # ---- total
            app = played.astype(np.int16) + reached60.astype(np.int16)
            pts = (app + G * goal_pts[idx][:, None] + A * rules.assist + cs * cs_pts[idx][:, None] + gc
                   + saves * (pos[idx] == "GKP")[:, None] + dcp + bonus - yc)
            total[idx] += pts.astype(np.int16)
            for name, val in (("appearance", app), ("goals", G * goal_pts[idx][:, None]), ("assists", A * rules.assist),
                              ("clean_sheet", cs * cs_pts[idx][:, None]), ("conceded", gc),
                              ("saves", saves * (pos[idx] == "GKP")[:, None]), ("defcon", dcp), ("bonus", bonus),
                              ("cards", -yc)):
                comp[name][idx] += val.mean(1)
            mins[idx] += (f * 90).mean(1)
            # Probability of at least one start, including availability and double fixtures.
            p_start[idx] += (1 - p_start[idx]) * ps[:, 0]
            p_play[idx] = 1 - (1 - p_play[idx]) * (1 - played.mean(1))
            # At least one qualifying fixture, with independent minutes draws per match.
            p_60[idx] += (1 - p_60[idx]) * reached60.mean(1)

    pts = total.astype(float)
    q = np.percentile(pts, [10, 25, 50, 75, 90], axis=1)
    summary = pd.DataFrame({
        "code": codes, "n_fixtures": n_fix, "xpts": pts.mean(1), "sd": pts.std(1),
        "p10": q[0], "p25": q[1], "p50": q[2], "p75": q[3], "p90": q[4],
        "p_8plus": (pts >= 8).mean(1), "p_10plus": (pts >= 10).mean(1), "p_15plus": (pts >= 15).mean(1),
        "p_blank": (pts <= 2).mean(1), "exp_minutes": mins, "p_play": p_play, "p_60": p_60,
        "p_start": p_start,
        **{f"x_{c}": comp[c] for c in COMPONENTS},
    })
    if returned is not None:
        summary["p_return"] = returned.mean(axis=1)
    out = {"summary": summary}
    if keep_draws:
        out["points"] = total
    return out


def histogram(points: np.ndarray, max_pts: int = 20) -> list[float]:
    """Share of simulations per points value (<=0 bucketed at 0, >= max bucketed at max)."""
    p = np.clip(points, 0, max_pts)
    return (np.bincount(p, minlength=max_pts + 1) / len(points)).round(4).tolist()
