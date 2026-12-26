"""Replay the same deadlines with altered future results, including a late second fixture."""
from dataclasses import replace

import pandas as pd
import pytest

from fpl_edge.backtest import minutes, walkforward
from fpl_edge.models import players as P
from test_cutoff import synthetic_season

SEASON = "2024-25"


def history():
    d = synthetic_season(True)
    # Add one outfielder per team to clear the backtest's 50-player threshold.
    extra = d.pm[d.pm["pos"] == "FWD"].copy()
    extra["code"] += 100
    pm = pd.concat([d.pm, extra], ignore_index=True).assign(season=SEASON, selected=100, value=6.0, xp=lambda x: x["event"].astype(float))
    return replace(d, pm=pm, events=d.events.assign(season=SEASON), fixtures=d.fixtures.assign(season=SEASON),
                   team_matches=d.team_matches.assign(season=SEASON), shots=d.shots.assign(season=SEASON))


def test_replay_is_invariant_to_future_outcomes_and_live_coefficients(monkeypatch):
    d = history()

    def replay(data):
        preds = walkforward.run(data, [SEASON], n_sims=100, max_gw={SEASON: 9})["preds"]
        return preds[preds["gw"] == 8].set_index("code")

    original = replay(d)
    changed = d.pm.copy()
    changed.loc[changed["event"] >= 8, ["minutes", "starts", "xp"]] = [0, 0, 99]
    changed.loc[changed["event"] >= 8, "points"] -= 2
    monkeypatch.setitem(P.START_COEF, "const", -50.0)
    revised = replay(replace(d, pm=changed))
    assert len(original) >= 50 and original["actual"].sum() > revised["actual"].sum()
    cols = ["model", "model_matchup", "p_8plus", "fpl_xp", "form", "xg_only"]
    pd.testing.assert_frame_equal(original[cols], revised[cols], check_exact=True)


def test_postponed_match_holds_back_whole_week_including_archived_xp():
    d = history()
    cutoff = d.events.set_index("event").at[8, "deadline"]
    later = d.events.set_index("event").at[10, "deadline"]
    fixture = d.fixtures.loc[d.fixtures["event"] == 7, "fixture"].iloc[0]
    for frame in (d.fixtures, d.pm):
        frame.loc[frame["fixture"] == fixture, "kickoff"] = cutoff
    rows = minutes.training_rows(d, later)
    assert (rows["last_kickoff"] == cutoff).any()
    assert minutes.fit(rows, cutoff) == minutes.fit(minutes.training_rows(d, cutoff), cutoff)
    assert minutes.fit(rows, cutoff) != minutes.fit(rows, cutoff + pd.Timedelta(days=1))
    u = walkforward._universe(d, SEASON, 8, cutoff)
    assert len(u) >= 50 and (u["xp_lag"] == 6).all()


def test_unrecorded_starts_use_only_smoothed_history():
    d = history()
    d.pm["starts"] = float("nan")
    cutoff = d.events.set_index("event").at[8, "deadline"]
    params = minutes.fit(minutes.training_rows(d, cutoff), cutoff)
    assert params.p60_prior == params.sub_prior == (1.0, 0.5)
    u = d.pm[d.pm["event"] == 8].set_index("code")
    hist = d.pm[d.pm["event"] == 7]
    p = P.start_probability(hist, u, params.start_coef)
    assert p.iloc[0] == pytest.approx((float(hist.set_index("code").at[p.index[0], "minutes"] >= 60) + 0.3) / 2)


def test_targets_never_enter_their_own_features_and_doubles_are_excluded():
    d = history()
    cutoff = d.events.set_index("event").at[15, "deadline"]
    rows = minutes.training_rows(d, cutoff)
    last = rows[rows["last_kickoff"] == rows["last_kickoff"].max()]
    # GW14 has a second game for two of the six teams. Only four single-game squads are eligible.
    assert len(last) == 4 * 9
    d.pm.loc[d.pm["event"] == 14, ["minutes", "starts"]] = [0, 0]
    revised = minutes.training_rows(d, cutoff)
    assert not rows["starts"].equals(revised["starts"])
    features = ["fast", "slow", "last_start", "zero_streak", "history"]
    pd.testing.assert_frame_equal(rows[features], revised[features], check_exact=True)
    assert minutes.fit(rows, cutoff).start_coef != minutes.fit(revised, cutoff).start_coef
