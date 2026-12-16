"""Shot order (lot 1.6, step 5): the same shots read in another order give the same data, models and exports.

The engine does not control the order the shots arrive in: FotMob matches come out of SQLite without an
ORDER BY, and Understat rows come in the order of its release file. Yet that order reached the published shot
lists and the floating-point sums. models.data.sort_shots now fixes it when the shots are unified.

The end-to-end tests write the synthetic season of test_cutoff into a store, as fetch would: half of the
matches as Understat shots and half as FotMob shots. Minutes are drawn from a narrow range, so many shots of a
match tie on the minute. Some shots have no linked player, and a few rows appear twice."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from fpl_edge import profile as PR
from fpl_edge import stages
from fpl_edge.models import data as D
from fpl_edge.store import Store
from fpl_edge.teams import CODES
from test_cutoff import DEADLINE, RULES, SEASON, TEAMS, assert_same_models, synthetic_season

NAME = {code: name for name, code in CODES.items()}
FM_ID = 1000  # FotMob team id = FM_ID + FPL code


def shot_tables(d: D.Data) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """us_shots, fm_shots and fm_matches as the fetch writes them, from the synthetic season's shots."""
    rng = np.random.default_rng(5)
    s = d.shots.copy()
    s["minute"] = rng.integers(1, 10, len(s))
    s["player_name"] = "Player " + s["code"].astype(int).astype(str)
    s.loc[rng.random(len(s)) < 0.05, "code"] = np.nan  # shooter not linked to an FPL player
    us = s[s["fixture"] % 2 == 0]
    us = us[["season", "team_code", "opp_code", "is_home", "code", "player_name", "minute", "x", "y", "xg", "body",
             "situation", "outcome", "on_target"]].assign(
        xgot=None, last_action=rng.choice(["Pass", "Cross", "Rebound"], len(us)))
    fm = s[s["fixture"] % 2 == 1]
    fm = fm.assign(team_id=fm["team_code"] + FM_ID, opp_id=fm["opp_code"] + FM_ID, opta=fm["code"])[
        ["season", "team_id", "opp_id", "is_home", "opta", "player_name", "minute", "x", "y", "xg", "xgot", "body",
         "situation", "outcome", "on_target"]]
    matches = pd.DataFrame({"home_id": [FM_ID + t for t in TEAMS], "away_id": [FM_ID + t for t in TEAMS],
                            "home_name": [NAME[t] for t in TEAMS], "away_name": [NAME[t] for t in TEAMS]})
    dup = lambda df: pd.concat([df, df.iloc[[0, 7, 7]]], ignore_index=True)  # rows read twice
    return dup(us), dup(fm), matches


def write_store(path, order_seed: int | None) -> Store:
    """A store holding the 30 played matches of the synthetic season (one per home/away pair, as in a real
    season). order_seed: None keeps the shot rows as generated, otherwise they are shuffled."""
    d = synthetic_season(postponed_played=False)
    store = Store(path / "edge.sqlite")
    store.put_raw("fpl_bootstrap", SEASON, d.bootstrap, SEASON)
    store.write("fpl_teams", d.teams)
    store.write("fpl_players", d.players)
    id_of = dict(zip(d.teams["code"], d.teams["id"]))
    fx = d.fixtures[d.fixtures["finished"]]
    store.write("fpl_fixtures", pd.DataFrame({
        "id": fx["fixture"], "event": fx["event"], "kickoff": fx["kickoff"], "team_h": fx["home_code"].map(id_of),
        "team_a": fx["away_code"].map(id_of), "team_h_score": fx["hg"], "team_a_score": fx["ag"],
        "finished": fx["finished"]}))
    store.write("hist_fixtures", pd.DataFrame(columns=["id", "kickoff_time", "team_h_score", "team_a_score", "season",
                                                       "event", "home_code", "away_code", "finished"]))
    pm = d.pm.rename(columns={"event": "gw", "goals": "goals_scored", "points": "total_points", "cs": "clean_sheets",
                              "gc": "goals_conceded", "yc": "yellow_cards"})
    pm = pm[["season", "fixture", "gw", "code", "pos", "was_home", "minutes", "starts", "goals_scored", "assists",
             "xg", "xa", "clean_sheets", "goals_conceded", "bonus", "bps", "defcon", "yellow_cards", "saves",
             "total_points"]]
    pm = pm.assign(red_cards=0, own_goals=0, penalties_missed=0, penalties_saved=0, xgc=0.0, value=55, selected=0,
                   xp=0.0)
    store.write("fpl_player_gw", pm)
    store.write("hist_player_gw", pm.iloc[:0])
    us, fm, matches = shot_tables(d)
    if order_seed is not None:
        us = us.sample(frac=1, random_state=order_seed).reset_index(drop=True)
        fm = fm.sample(frac=1, random_state=order_seed + 1).reset_index(drop=True)
    store.write("us_shots", us)
    store.write("fm_shots", fm)
    store.write("fm_matches", matches)
    return store


def results(d: D.Data) -> tuple[stages.Models, dict, dict]:
    """What the build takes from the shots: models at the GW15 deadline, and the exported shot lists."""
    players = d.players[~d.players["removed"]].assign(value=lambda p: p["price"])
    models = stages.fit_models(d.pm, d.shots, d.team_matches, DEADLINE, players, TEAMS, set(), RULES, SEASON)
    shots = d.shots.assign(event=d.fixtures.set_index(["season", "fixture"])["event"]
                           .reindex(pd.MultiIndex.from_frame(d.shots[["season", "fixture"]])).to_numpy())
    conceded = {t: PR.shot_arrays(shots[shots["opp_code"] == t], SEASON) for t in TEAMS}
    own = {int(c): PR.shot_arrays(g, SEASON) for c, g in shots[shots["code"].notna()].groupby("code")}
    return models, conceded, own


@pytest.fixture
def loads(tmp_path):
    def load(order_seed):
        sub = tmp_path / f"order-{order_seed}"
        sub.mkdir()
        return D.load(write_store(sub, order_seed))
    return load


# ---------------------------------------------------------------------------- end to end
def test_same_shots_in_another_order_give_the_same_data_and_results(loads):
    base = loads(None)
    assert len(base.shots) == 2 * 3 + len(synthetic_season(False).shots)  # nothing lost, duplicates kept
    for seed in (1, 2):
        other = loads(seed)
        for name in ("shots", "pm", "team_matches", "fixtures", "events"):
            pd.testing.assert_frame_equal(getattr(base, name), getattr(other, name), check_exact=True, obj=name)
        (m1, c1, o1), (m2, c2, o2) = results(base), results(other)
        assert_same_models(m1, m2)
        assert c1 == c2 and o1 == o2


def test_without_the_sort_the_order_leaked_into_the_exports(loads, monkeypatch):
    """Control: with the rows left as read (the behaviour before step 5), the same shots give other lists."""
    monkeypatch.setattr(D, "sort_shots", lambda shots: shots.reset_index(drop=True))
    base, other = loads(None), loads(1)
    assert not base.shots.equals(other.shots)
    _, c1, o1 = results(base)
    _, c2, o2 = results(other)
    assert c1 != c2 and o1 != o2
    assert all(sorted(map(str, c1[t])) == sorted(map(str, c2[t])) for t in TEAMS)  # same shots, other order


def test_loaded_shots_are_in_match_order_with_their_fixture(loads):
    d = loads(2)
    s = d.shots
    assert s["kickoff"].is_monotonic_increasing
    assert (s.groupby(["fixture"])["minute"].apply(lambda m: m.is_monotonic_increasing)).all()
    assert list(s.index) == list(range(len(s)))
    fx = d.fixtures.set_index("fixture")
    home = np.where(s["is_home"], s["team_code"], s["opp_code"])
    assert (fx.loc[s["fixture"], "home_code"].to_numpy() == home).all()  # each shot still sits in its own match
    assert (fx.loc[s["fixture"], "kickoff"].to_numpy() == s["kickoff"].to_numpy()).all()


# ---------------------------------------------------------------------------- sort_shots itself
def test_sort_shots_is_a_pure_reordering_whatever_the_input_order():
    d = synthetic_season(postponed_played=True)
    rng = np.random.default_rng(11)
    s = d.shots.assign(minute=rng.integers(1, 4, len(d.shots)).astype(float), player_name="x", last_action=None)
    s.loc[rng.random(len(s)) < 0.1, "code"] = np.nan
    s.loc[rng.random(len(s)) < 0.1, "minute"] = np.nan
    s.loc[rng.random(len(s)) < 0.3, "last_action"] = "Pass"
    s = pd.concat([s, s.iloc[:5]], ignore_index=True)
    ref = D.sort_shots(s)
    assert list(ref.columns) == list(s.columns) and (ref.dtypes == s.dtypes).all()
    canon = lambda df: df.sort_values(list(df.columns), na_position="last").reset_index(drop=True)
    pd.testing.assert_frame_equal(canon(ref), canon(s), check_exact=True)  # same rows, nothing changed
    for seed in range(20):
        shuffled = s.sample(frac=1, random_state=seed)
        pd.testing.assert_frame_equal(D.sort_shots(shuffled), ref, check_exact=True)


def test_shot_order_keys_tell_any_two_different_shots_apart():
    """Every column is a sort key or follows from the keys, so two rows that tie on every key are identical."""
    derived = {"opp_code", "is_home", "on_target", "zone", "in_box"}
    s = synthetic_season(postponed_played=True).shots.assign(minute=1.0, player_name="x", last_action=None)
    assert set(s.columns) == set(D.SHOT_ORDER) | derived
