"""Monte Carlo seeding (lot 1.6, step 3), on a small synthetic gameweek: 4 teams, 2 matches, 6 players a side.

The build keys its random streams by what is simulated (season, gameweek, match, side: simulate.MatchSeeds), so
two builds on the same inputs draw the same points whatever the hour. The backtest still passes one generator per
gameweek (walkforward.run, seed 7). Its regression totals cover the current scoring rules.
"""
import numpy as np
import pandas as pd
import pytest

from fpl_edge import stages
from fpl_edge.models import simulate as S
from fpl_edge.models.dixon_coles import DCModel
from fpl_edge.models.players import LeagueFactors

TEAMS = (1, 3, 7, 14)
FIXTURES = [(1, 3), (7, 14)]
SEASON, GW = "2026-27", 15
SQUAD = ("GKP", "DEF", "DEF", "MID", "MID", "FWD")
#            npxg90 xa90  saves90 defcon90 yc90
PER_POS = {"GKP": (0.0, 0.02, 3.0, 1.0, 0.04),
           "DEF": (0.05, 0.08, 0.0, 9.0, 0.12),
           "MID": (0.18, 0.15, 0.0, 7.0, 0.15),
           "FWD": (0.42, 0.10, 0.0, 3.0, 0.10)}
DC_MODEL = DCModel(att={1: 0.2, 3: 0.1, 7: -0.1, 14: 0.0}, dfn={1: -0.1, 3: 0.0, 7: 0.15, 14: 0.05},
                   mu=0.25, home=0.2, rho=-0.05, n_matches=100)
LF = LeagueFactors(assist_factor=0.8, goal_factor=1.0, pen_rate=0.12, pen_conv=0.78, league_lambda=1.4,
                   bonus_cum=np.tile(np.cumsum([0.82, 0.08, 0.06, 0.04]), (192, 1)),
                   defcon_r={"GKP": 6.0, "DEF": 5.0, "MID": 4.0, "FWD": 3.0})
RULES = S.Rules.historical("2025-26")

# Event-level allocation changes both the attacking returns and the shared stream's subsequent draws.
EXPECTED_TOTALS = [6009, 8149, 7478, 8769, 7906, 9687, 5254, 5961, 5852, 6929, 6486, 7344,
                   6167, 7386, 6949, 7780, 7478, 7773, 6262, 7337, 6826, 7686, 7194, 7966]


def make_states(teams=TEAMS) -> pd.DataFrame:
    rows = []
    for t in teams:
        for i, pos in enumerate(SQUAD):
            npxg, xa, saves, defcon, yc = PER_POS[pos]
            rows.append({"code": 1000 * t + i, "team_code": t, "pos": pos, "p_start": 0.95 - 0.08 * i, "p60": 0.85,
                         "p_sub": 0.5, "frac60": 0.95, "frac_early": 0.4, "frac_sub": 0.2,
                         "npxg90": npxg * (1 + 0.1 * i), "pen_share": 0.8 if pos == "FWD" else 0.0, "xa90": xa,
                         "saves90": saves, "defcon90": defcon, "yc90": yc})
    return pd.DataFrame(rows)


def sim(rng, states=None, fixtures=FIXTURES, n=2000, **kw) -> dict:
    states = make_states() if states is None else states
    return S.simulate_gw(states, fixtures, DC_MODEL, LF, RULES, n, rng, keep_draws=True, **kw)


def by_code(out: dict, states: pd.DataFrame) -> dict[int, np.ndarray]:
    return dict(zip(states["code"].astype(int), out["points"]))


def test_shared_generator_totals():
    out = sim(np.random.default_rng(7))
    assert out["points"].sum(1).tolist() == EXPECTED_TOTALS


def test_one_goal_caps_team_scoring_and_assist_points(monkeypatch):
    def one_home_goal(dc, h, a, n, rng):
        return np.ones(n, dtype=int), np.zeros(n, dtype=int)

    monkeypatch.setattr(S, "_fixture_draws", one_home_goal)
    states = make_states(teams=[1, 3])
    states["p_start"] = states["p60"] = states["frac60"] = 1.0
    states["xa90"] = 2.0  # saturate the assist budget
    n = 5000
    result = sim(S.MatchSeeds(SEASON, GW), states, fixtures=[(1, 3)], n=n)["summary"]
    goals = result["x_goals"] / states["pos"].map(RULES.goal)
    assists = result["x_assists"] / RULES.assist
    home = states["team_code"] == 1
    assert goals[home].sum() == pytest.approx(1)
    assert assists[home].sum() == pytest.approx(1)
    assert (goals[~home] + assists[~home]).sum() == 0


def test_each_draw_respects_the_scoreline_and_minutes():
    scores = np.tile([0, 1, 2, 4], 1000)
    minutes = np.ones((4, len(scores)))
    minutes[0, ::2] = 0
    minutes[1, 1::2] = 0
    minutes[3] = 0
    goals, assists = S._allocate_returns(scores, minutes, np.ones(4), np.ones(4), 1.0, np.random.default_rng(7))
    assert np.array_equal(goals.sum(axis=0), scores)
    assert np.array_equal(assists.sum(axis=0), scores)
    assert np.all(goals + assists <= scores)  # no self-assists
    assert np.all((goals + assists)[minutes == 0] == 0)
    assert ((goals > 0) & (assists > 0)).any()  # two different goals


def test_minutes_weight_scorers_and_unassisted_goals_remain_possible():
    n = 20000
    minutes = np.repeat([[1.0], [0.5], [1.0]], n, axis=1)
    goals, assists = S._allocate_returns(np.ones(n, dtype=int), minutes, np.array([1., 1., 0.]),
                                         np.array([0.2, 0., 0.3]), 2.0, np.random.default_rng(7))
    np.testing.assert_allclose(goals.mean(axis=1), [2 / 3, 1 / 3, 0], atol=0.015)
    np.testing.assert_allclose(assists.mean(axis=1), [0.1, 0, 0.15], atol=0.015)
    assert np.all(goals + assists <= 1)


def test_no_scorer_or_no_eligible_teammate():
    minutes = np.array([[0., 1., 0.], [0., 0., 1.]])
    goals, assists = S._allocate_returns(np.array([2, 2, 2]), minutes, np.array([1., 0.]),
                                         np.ones(2), 1.0, np.random.default_rng(7))
    np.testing.assert_array_equal(goals, [[0, 2, 0], [0, 0, 0]])
    assert not assists.any()


@pytest.mark.parametrize("keyed", [False, True])
def test_clean_sheet_depends_on_goals_conceded_while_playing(monkeypatch, keyed):
    # One away goal. Under the simulator's uniform goal-time assumption a defender
    # playing 70 minutes keeps his clean sheet in 20/90 of the draws.
    def one_away_goal(dc, h, a, n, rng):
        return np.zeros(n, dtype=int), np.ones(n, dtype=int)

    monkeypatch.setattr(S, "_fixture_draws", one_away_goal)
    states = make_states().query("team_code == 1 and pos == 'DEF'").copy()
    states["p_start"] = states["p60"] = 1.0
    states["frac60"] = [70 / 90, 1.0]
    rng = S.MatchSeeds(SEASON, GW) if keyed else np.random.default_rng(7)
    result = sim(rng, states, fixtures=[(1, 3)], n=10000)["summary"]
    assert result["x_clean_sheet"].iloc[0] == pytest.approx(4 * 20 / 90, abs=0.07)
    assert result["x_clean_sheet"].iloc[1] == 0


def test_double_gameweek_needs_sixty_minutes_in_at_least_one_fixture():
    states = make_states(teams=[1]).iloc[:2].copy()
    states["p_start"] = 1.0
    states["p60"] = [0.5, 0.0]
    states["frac_early"] = 0.5  # two 45-minute appearances never qualify
    result = sim(S.MatchSeeds(SEASON, GW), states, fixtures=[(1, 3), (7, 1)], n=10000)["summary"]
    assert result["p_60"].iloc[0] == pytest.approx(0.75, abs=0.02)
    assert result["p_60"].iloc[1] == 0


# ---------------------------------------------------------------------------- keyed streams
def test_season_number():
    assert S.season_number("2026-27") == 2026 and S.season_number("2019-20") == 2019


def test_streams_differ_by_season_gameweek_match_and_team():
    key = S.MatchSeeds(SEASON, GW)

    def first(g: np.random.Generator) -> tuple:
        return tuple(g.random(4))

    ref = first(key.stream(1, 3))
    assert first(S.MatchSeeds(SEASON, GW).stream(1, 3)) == ref  # same key, same stream, on every call
    others = {
        "other season": S.MatchSeeds("2025-26", GW).stream(1, 3),
        "other gameweek": S.MatchSeeds(SEASON, GW + 1).stream(1, 3),
        "reverse fixture": key.stream(3, 1),
        "other match": key.stream(7, 14),
        "home side": key.stream(1, 3, side=1),
        "away side": key.stream(1, 3, side=3),
        "other base seed": S.MatchSeeds(SEASON, GW, base=S.MC_SEED + 1).stream(1, 3),
    }
    seen = {"scoreline": ref, **{k: first(g) for k, g in others.items()}}
    assert len(set(seen.values())) == len(seen), seen


def test_same_key_gives_exactly_the_same_simulation():
    a, b = sim(S.MatchSeeds(SEASON, GW)), sim(S.MatchSeeds(SEASON, GW))
    assert np.array_equal(a["points"], b["points"])
    pd.testing.assert_frame_equal(a["summary"], b["summary"], check_exact=True)
    assert not np.array_equal(a["points"], sim(S.MatchSeeds(SEASON, GW + 1))["points"])


def test_draws_do_not_depend_on_fixture_order_or_on_the_other_matches():
    states = make_states()
    full = by_code(sim(S.MatchSeeds(SEASON, GW)), states)
    reordered = by_code(sim(S.MatchSeeds(SEASON, GW), fixtures=FIXTURES[::-1]), states)
    alone = by_code(sim(S.MatchSeeds(SEASON, GW), fixtures=FIXTURES[:1]), states)
    assert all(np.array_equal(full[c], reordered[c]) for c in full)
    assert all(np.array_equal(full[c], alone[c]) for c in full if c // 1000 in FIXTURES[0])


def test_a_change_in_one_team_only_redraws_that_team():
    """A new player in team 1 (inserted mid-table) leaves its opponent and the other match untouched: the
    scoreline and each side have their own stream. With one shared generator everything after it moved."""
    states = make_states()
    new = states.iloc[[0]].assign(code=1999, p_start=0.3)
    changed = pd.concat([states.iloc[:2], new, states.iloc[2:]], ignore_index=True)
    before = by_code(sim(S.MatchSeeds(SEASON, GW), states), states)
    after = by_code(sim(S.MatchSeeds(SEASON, GW), changed), changed)
    assert all(np.array_equal(before[c], after[c]) for c in before if c // 1000 != 1)
    assert any(not np.array_equal(before[c], after[c]) for c in before if c // 1000 == 1)
    legacy_before = by_code(sim(np.random.default_rng(7), states), states)
    legacy_after = by_code(sim(np.random.default_rng(7), changed), changed)
    assert any(not np.array_equal(legacy_before[c], legacy_after[c]) for c in before if c // 1000 == 14)


def test_keyed_streams_estimate_the_same_expectations():
    """Only the draws change, not the model: both paths agree within Monte Carlo error."""
    n = 20000
    a = sim(np.random.default_rng(7), n=n)["summary"]
    b = sim(S.MatchSeeds(SEASON, GW), n=n)["summary"]
    se = np.sqrt((a["sd"] ** 2 + b["sd"] ** 2) / n)
    assert ((a["xpts"] - b["xpts"]).abs() <= 5 * se + 1e-9).all()
    assert (a["n_fixtures"] == b["n_fixtures"]).all()


# ---------------------------------------------------------------------------- build
def _gameweeks():
    fx = {15: FIXTURES, 16: [(3, 7), (14, 1)]}
    return {g: pd.DataFrame(f, columns=["home_code", "away_code"]) for g, f in fx.items()}


def test_build_simulation_is_keyed_by_season_and_gameweek():
    """stages.simulate_horizon takes no clock: two runs are identical, and GW16 is simulated the same whether it
    is the first gameweek of the horizon or the second (next week's build redraws nothing)."""
    states, fx = make_states(), _gameweeks()
    avail = np.ones((len(states), 2))
    a_sims, a_draws = stages.simulate_horizon(states, fx, SEASON, DC_MODEL, LF, RULES, 3000, avail)
    b_sims, b_draws = stages.simulate_horizon(states, fx, SEASON, DC_MODEL, LF, RULES, 3000, avail)
    assert list(a_sims) == [15, 16] and np.array_equal(a_draws, b_draws)
    for g in a_sims:
        pd.testing.assert_frame_equal(a_sims[g], b_sims[g], check_exact=True)
    later, later_draws = stages.simulate_horizon(states, {16: fx[16]}, SEASON, DC_MODEL, LF, RULES, 3000, avail[:, 1:])
    pd.testing.assert_frame_equal(later[16], a_sims[16], check_exact=True)
    direct = sim(S.MatchSeeds(SEASON, 16), fixtures=[(3, 7), (14, 1)], n=3000, avail=avail[:, 1])
    assert np.array_equal(later_draws, direct["points"])


@pytest.mark.parametrize("bad", [None, 7])
def test_a_generator_or_match_seeds_is_required(bad):
    with pytest.raises(TypeError):
        sim(bad)


@pytest.mark.parametrize("keyed", [False, True])
def test_substitutes_qualify_for_points_at_sixty_minutes(monkeypatch, keyed):
    def goalless(dc, h, a, n, rng):
        return np.zeros(n, dtype=int), np.zeros(n, dtype=int)

    monkeypatch.setattr(S, "_fixture_draws", goalless)
    # Make the 60+ bonus cells pay one point and the others zero.
    bonus = np.ones_like(LF.bonus_cum)
    bonus[1::2, 0] = 0
    monkeypatch.setattr(LF, "bonus_cum", bonus)
    states = make_states([1]).iloc[:3].copy()
    states["pos"] = "DEF"
    states["p_start"] = states["p60"] = 0.0
    states["p_sub"] = 1.0
    states["frac_sub"] = 59 / 90
    states["p_sub60"] = [0.0, 1.0, 1.0]
    states["frac_sub60"] = [60 / 90, 60 / 90, 65 / 90]
    rng = S.MatchSeeds(SEASON, GW) if keyed else np.random.default_rng(7)
    result = sim(rng, states, fixtures=[(1, 3)])["summary"]
    np.testing.assert_allclose(result["exp_minutes"], [59, 60, 65])
    assert result["p_60"].tolist() == [0, 1, 1]
    assert result["x_appearance"].tolist() == [1, 2, 2]
    assert result["x_clean_sheet"].tolist() == [0, 4, 4]
    assert result["x_bonus"].tolist() == [0, 1, 1]


def test_long_sub_probability_is_conditional_on_appearing_off_the_bench():
    states = make_states([1]).iloc[:1].copy()
    states["p_start"], states["p60"] = 0.25, 0.8
    states["p_sub"], states["p_sub60"] = 0.6, 0.25
    states["frac_sub60"] = 65 / 90
    result = sim(S.MatchSeeds(SEASON, GW), states, fixtures=[(1, 3), (7, 1)], n=20000, avail=[0.8])["summary"].iloc[0]
    play = 0.8 * (0.25 + 0.75 * 0.6)
    sixty = 0.8 * (0.25 * 0.8 + 0.75 * 0.6 * 0.25)
    assert result.p_play == pytest.approx(1 - (1 - play)**2, abs=0.015)
    assert result.p_60 == pytest.approx(1 - (1 - sixty)**2, abs=0.015)
    assert result.x_appearance == pytest.approx(2 * (play + sixty), abs=0.025)


def test_return_probability_counts_once_and_does_not_change_draws(monkeypatch):
    def goals_and_assists(team_goals, minutes, *args):
        goals = np.zeros_like(minutes, dtype=int)
        goals[0, :4] = 2
        assists = np.zeros_like(goals)
        assists[0, 2:6] = 1
        return goals, assists

    monkeypatch.setattr(S, "_allocate_returns", goals_and_assists)
    seeds = S.MatchSeeds(SEASON, GW)
    kwargs = dict(fixtures=[(1, 3), (1, 7)], n=10)
    base = sim(seeds, **kwargs)
    tracked = sim(seeds, track_returns=True, **kwargs)
    np.testing.assert_array_equal(tracked["points"], base["points"])
    assert "p_return" not in base["summary"]
    assert tracked["summary"].p_return.iloc[:2].tolist() == [.6, 0]


def test_explicit_flag_then_return_between_double_fixtures():
    states = make_states([1]).iloc[:2].copy()
    states["p_start"] = states["p60"] = states["frac60"] = 1.0
    players = states.iloc[::-1].assign(status=["a", "s"], chance_next=[100, 0],
                                      news=["", "Suspended until 2 Jan"])
    first, second = pd.Timestamp("2026-12-29", tz="UTC"), pd.Timestamp("2027-01-01", tz="UTC")
    week = pd.DataFrame({"home_code": [1], "away_code": [3], "kickoff": [first]})
    double = pd.DataFrame({"home_code": [7, 1], "away_code": [1, 14],
                           "kickoff": [second, second + pd.Timedelta(days=1)]})
    schedule = {15: week, 16: double, 17: week.iloc[:0]}
    weekly, matrices = stages.fixture_availability(states, players, schedule,
                                                   [first, second, second], first.to_pydatetime())
    assert weekly.tolist() == [[0, .9, 0], [1, 1, 0]]
    assert matrices[16].tolist() == [[0, .9], [1, 1]]
    result, _ = stages.simulate_horizon(states, schedule, SEASON, DC_MODEL, LF, RULES, 10000, matrices)
    assert result[15].p_start.tolist() == [0, 1]
    assert result[16].p_start.tolist() == [.9, 1]
    assert result[17].p_start.tolist() == [0, 0]
    assert result[15].exp_minutes.tolist() == [0, 90]
    assert result[16].exp_minutes.tolist() == pytest.approx([81, 180], abs=1)
    assert result[17].exp_minutes.tolist() == [0, 0]


def test_same_day_return_uses_kickoff_with_deadline_fallback_and_respects_zero():
    states = make_states([1]).iloc[:2].copy()
    players = states.assign(status="i", chance_next=[0, None], news="Expected back 30 Dec")
    deadline = pd.Timestamp("2026-12-29", tz="UTC")
    week = pd.DataFrame({"home_code": [1], "away_code": [3], "kickoff": [deadline + pd.Timedelta(days=1)]})

    def available():
        return stages.fixture_availability(states, players, {15: week}, [deadline], deadline.to_pydatetime())[0]

    assert available().ravel().tolist() == [0, .9]
    week["kickoff"] = pd.NaT
    assert available().ravel().tolist() == [0, 0]
