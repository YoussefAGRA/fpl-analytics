"""Lot 1.1: unrecorded starts, the logistic start model and the per-position goal and assist factors."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from fpl_edge.models import players as P
from fpl_edge.models import simulate as S
from fpl_edge.models.data import unrecorded_starts_as_missing, unused_player_rows
from fpl_edge.models.dixon_coles import DCModel

CUTOFF = pd.Timestamp("2025-03-01", tz="UTC")


def test_a_gameweek_without_any_recorded_start_loses_its_starts():
    pm = pd.DataFrame({"season": ["2022-23"] * 3 + ["2023-24"] * 3 + ["2026-27"] * 2,
                       "event": [1, 1, 1, 1, 1, 1, 20, 20],
                       "minutes": [90, 30, 0, 90, 30, 0, 0, 0],
                       "starts": [0, 0, 0, 1, 0, 0, 0, 0]})
    out = unrecorded_starts_as_missing(pm)
    assert out.iloc[:3].isna().all()            # minutes played, nobody started: starts were not recorded
    assert out.iloc[3:6].tolist() == [1, 0, 0]  # a normal gameweek keeps its starts
    assert out.iloc[6:].tolist() == [0, 0]      # a gameweek nobody has played yet is left alone



def test_unused_players_get_a_zero_minute_row_for_each_finished_match_of_their_team():
    bs = {"elements": [
        {"id": 1, "code": 101, "element_type": 1, "team_code": 10, "now_cost": 40},  # never played
        {"id": 2, "code": 102, "element_type": 3, "team_code": 10, "now_cost": 65},  # has element-summary rows
    ]}
    fx = pd.DataFrame({
        "season": "2026-27", "fixture": [1, 2, 3, 4, 5], "event": [1, 2, 3, 3, 1],
        "kickoff": pd.to_datetime(["2026-08-15", "2026-08-22", "2026-08-29", "2026-08-30", "2026-08-15"], utc=True),
        "team_h": [5, 7, 5, 9, 9], "team_a": [7, 5, 8, 7, 8], "home_code": [10, 20, 10, 40, 40],
        "away_code": [20, 10, 30, 20, 30], "hg": [1, 2, None, 0, 3], "ag": [0, 2, None, 0, 1],
        "finished": [True, True, False, True, True]})
    out = unused_player_rows(bs, fx, {102}, "2026-27")
    assert out["code"].tolist() == [101, 101]              # the unfinished match and other teams' matches are left out
    assert out["fixture"].tolist() == [1, 2]
    assert out["was_home"].tolist() == [True, False]
    assert out["opponent_team"].tolist() == [7, 7]
    assert (out[["minutes", "starts", "total_points"]] == 0).all().all()
    assert out["value"].tolist() == [4.0, 4.0] and out["pos"].tolist() == ["GKP", "GKP"]
    assert out.empty is False and unused_player_rows(bs, fx, {101, 102}, "2026-27").empty


def history(code: int, starts: list[int], minutes: list[int]) -> pd.DataFrame:
    """Latest match first."""
    k = np.arange(len(starts))
    return pd.DataFrame({"code": code, "kickoff": CUTOFF - pd.to_timedelta(7 * (k + 1), unit="D"),
                         "starts": starts, "minutes": minutes})


def probability(rows: list[pd.DataFrame], price: float = 6.0, pos: str = "MID") -> pd.Series:
    hist = pd.concat(rows, ignore_index=True)
    u = pd.DataFrame({"code": sorted(hist["code"].unique()), "value": price, "pos": pos}).set_index("code")
    return P.start_probability(hist, u)


def test_start_probability_ranks_regulars_rotation_and_absentees():
    nailed = history(1, [1] * 15, [90] * 15)
    rotation = history(2, [1, 0] * 7 + [1], [90, 20] * 7 + [90])
    bench = history(3, [0] * 15, [10] * 15)
    back = history(4, [0, 0, 0] + [1] * 12, [0, 0, 0] + [90] * 12)  # three matches out, a regular before
    p = probability([nailed, rotation, bench, back])
    assert p[1] > 0.9
    assert 0.4 < p[2] < 0.8
    assert p[3] < 0.15
    assert p[4] < p[1] - 0.3  # an absence lowers the chance to start next time
    assert ((p > 0) & (p < 1)).all()


def test_start_probability_matches_the_fitted_formula():
    """One player by hand: the coefficients are applied as documented in START_COEF."""
    starts = [1, 1, 0, 1] + [1] * 6
    p = probability([history(7, starts, [90 if s else 0 for s in starts])], price=7.5, pos="GKP")[7]
    s = np.array(starts + [0] * 5, float)
    has = np.array([1] * 10 + [0] * 5, float)

    def logit_rate(decay):
        w = decay ** np.arange(15)
        r = ((s * w).sum() + 0.3) / ((has * w).sum() + 1.0)
        return np.log(r / (1 - r))

    c = P.START_COEF
    eta = (c["const"] + c["fast"] * logit_rate(0.5) + c["slow"] * logit_rate(0.9) + c["last_start"] * 1
           + c["zero_streak"] * 0 + c["price"] * 0.7 + c["history"] * 10 / 15 + c["gkp"])
    assert p == pytest.approx(1 / (1 + np.exp(-eta)), abs=1e-12)


def test_new_player_without_history_gets_a_moderate_start_probability():
    hist = history(1, [1] * 3, [90] * 3)
    u = pd.DataFrame({"code": [1, 2], "value": [6.0, 6.0], "pos": ["MID", "MID"]}).set_index("code")
    p = P.start_probability(hist, u)
    assert 0.1 < p[2] < 0.5
    assert p[1] > p[2]


def test_position_factors_shrink_to_the_league_factor():
    rows = []
    for pos, xa, ast, npxg, npg, n in (("FWD", 0.1, 0.2, 0.4, 0.4, 3000), ("MID", 0.1, 0.13, 0.2, 0.2, 3000),
                                       ("DEF", 0.05, 0.06, 0.05, 0.04, 3000), ("GKP", 0.004, 0.0, 0.0, 0.0, 300)):
        rows.append(pd.DataFrame({"pos": pos, "xa": xa, "assists": ast, "npxg": npxg, "goals": npg, "pen_goals": 0.0,
                                  "kickoff": CUTOFF - pd.Timedelta(days=30), "opta_ok": True, "minutes": 90,
                                  "bonus": 0, "cs": 0, "defcon": np.nan}, index=range(n)))
    pm = pd.concat(rows, ignore_index=True)
    shots = pd.DataFrame({"kickoff": pd.Series([], dtype="datetime64[ns, UTC]"), "situation": [], "outcome": [],
                          "season": [], "fixture": []})
    tm = pd.DataFrame({"kickoff": [CUTOFF - pd.Timedelta(days=30)], "hg": [1], "ag": [1]})
    lf = P.league_factors(pm, shots, tm, CUTOFF)
    k = P.FACTOR_PRIOR
    assert lf.assist_factor == pytest.approx(1170 / 751.2)  # all assists / all xA
    # 600 assists from 300 xA, plus k xA at the league factor
    assert lf.assist_pos["FWD"] == pytest.approx((600 + k * lf.assist_factor) / (300 + k))
    assert 1.95 < lf.assist_pos["FWD"] < 2.0 and 1.28 < lf.assist_pos["MID"] < 1.32
    assert lf.assist_pos["GKP"] == pytest.approx((0 + k * lf.assist_factor) / (1.2 + k))  # mostly the league factor
    assert lf.goal_pos["DEF"] == pytest.approx((120 + k * lf.goal_factor) / (150 + k))
    assert lf.goal(["FWD", "DEF"]).tolist() == [lf.goal_pos["FWD"], lf.goal_pos["DEF"]]


def test_position_factors_scale_the_simulated_goals_and_assists():
    dc = DCModel(att={1: 0.0, 2: 0.0}, dfn={1: 0.0, 2: 0.0}, mu=0.3, home=0.0, rho=0.0, n_matches=100)
    states = pd.DataFrame({"code": [10, 11], "team_code": [1, 1], "pos": ["FWD", "MID"], "p_start": 1.0, "p60": 1.0,
                           "p_sub": 0.0, "frac60": 1.0, "frac_early": 0.5, "frac_sub": 0.2, "npxg90": 0.3, "xa90": 0.1,
                           "pen_share": 0.0, "saves90": 0.0, "defcon90": 1.0, "yc90": 0.0})
    base = dict(pen_rate=0.0, pen_conv=0.78, league_lambda=1.35, bonus_cum=np.tile([1.0, 1, 1, 1], (192, 1)),
                defcon_r={p: 6.0 for p in P.POSITIONS})
    flat = P.LeagueFactors(assist_factor=1.0, goal_factor=1.0, **base)
    pos = P.LeagueFactors(assist_factor=1.0, goal_factor=1.0, goal_pos={"FWD": 1.0, "MID": 1.0},
                          assist_pos={"FWD": 2.0, "MID": 1.0}, **base)
    rules = S.Rules.historical("2024-25")
    run = lambda lf: S.simulate_gw(states, [(1, 2)], dc, lf, rules, 40000, np.random.default_rng(3))["summary"].set_index("code")
    a, b = run(flat), run(pos)
    assert b.loc[10, "x_assists"] / a.loc[10, "x_assists"] == pytest.approx(2.0, rel=0.06)
    assert b.loc[11, "x_assists"] == pytest.approx(a.loc[11, "x_assists"], rel=0.06)


def test_long_substitute_appearances_do_not_count_as_starts_or_inflate_short_spells():
    from test_returns import rows

    pm = pd.concat([
        rows(1, [65]).assign(starts=0),
        rows(2, [59, 0]).assign(starts=0),
        rows(3, [60, 25]).assign(starts=0),  # same position, outside the forecast squad
        rows(4, [80]).assign(starts=0, pos="DEF"),
        rows(5, [90]).assign(starts=np.nan),
        rows(6, [90]).assign(starts=0, kickoff=CUTOFF),
        rows(7, [75]),  # actual starter
    ], ignore_index=True)
    shots = pd.DataFrame(columns=["kickoff", "situation", "team_code", "code"])
    shots["kickoff"] = pd.to_datetime(shots["kickoff"], utc=True)
    u = pd.DataFrame({"code": [1, 2], "pos": "MID", "team_code": 10, "value": 6.5})
    s = P.build_states(pm, shots, CUTOFF, u).set_index("code")
    assert s.at[1, "p60"] == pytest.approx(0.92)
    assert s.at[1, "p_sub"] == pytest.approx((1 + 0.35) / 2)
    assert s.at[1, "p_sub60"] == pytest.approx(2 / 4)
    assert s.at[1, "frac_sub60"] * 90 == pytest.approx(62.5)
    assert s.at[1, "frac_sub"] * 90 == pytest.approx(18)
    assert s.at[2, "frac_sub"] * 90 == pytest.approx(59)
