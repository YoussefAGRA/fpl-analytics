"""The availability comparison uses information available before the match."""
from dataclasses import replace

import pandas as pd
import pytest

from fpl_edge.backtest import availability
from fpl_edge.models import participation
from test_backtest_minutes import history
from test_returns import rows, states


def test_features_use_five_known_matches_and_distinguish_short_starts_from_subs():
    recent = rows(1, [26, 26, 0, 90, 85, 90])
    recent.loc[0, "starts"] = 1
    unknown = rows(2, [90]*5)
    unknown.loc[0, "starts"] = float("nan")
    hist = pd.concat([recent, unknown, rows(3, [90]*4)], ignore_index=True)
    squad = states({1: [26, 26, 0, 90, 85, 90], 2: [90]*5, 3: [90]*4}).reset_index()
    x = participation.features(hist.iloc[::-1], squad)
    assert list(x.index) == [1]
    assert x.at[1, "last_short_start"] == 1 and x.at[1, "last_sub"] == 0
    assert x.at[1, "sub"] == 1 and x.at[1, "full"] == 2 and x.at[1, "unused"] == 1
    assert participation.predict(x, {"const": 0, "p_start": 1}).at[1] == pytest.approx(squad.p_start[0])


def test_evaluation_outcomes_and_prices_do_not_enter_forecasts():
    d = history()
    events = d.events[d.events.event.eq(12)]
    *_, before, actual = next(availability.weeks(replace(d, events=events)))
    altered = d.pm.copy()
    altered.loc[altered.event.ge(12), ["minutes", "starts", "value"]] = [0, 0, 15.]
    *_, after, changed = next(availability.weeks(replace(d, events=events, pm=altered)))
    assert len(before) and actual.minutes.sum() > changed.minutes.sum()
    pd.testing.assert_frame_equal(before, after)


def test_live_predictions_use_the_validated_model_only_after_training():
    from fpl_edge.models import players
    from test_returns import CUTOFF
    hist = pd.concat([rows(c, [90]*10) for c in [1, 2, 3]], ignore_index=True)
    roster = pd.DataFrame(dict(code=[1, 2, 3], pos=["GKP", "FWD", "MID"], team_code=10, value=6.0))
    hist.loc[hist.code.eq(3) & hist.kickoff.eq(hist.kickoff.max()), "minutes"] = 20
    shots = pd.DataFrame(dict(kickoff=pd.to_datetime([], utc=True), situation=[], team_code=[], code=[]))
    before = players.PlayerParams(calibrate_participation=False)
    old = players.build_states(hist, shots, CUTOFF, roster)
    pd.testing.assert_frame_equal(old, players.build_states(hist, shots, CUTOFF, roster, params=before))
    later = CUTOFF + pd.Timedelta(days=365)
    hist["kickoff"] += pd.Timedelta(days=365)
    base = players.build_states(hist, shots, later, roster, params=before)
    fit = players.build_states(hist, shots, later, roster)
    pd.testing.assert_frame_equal(fit, participation.apply(
        base, participation.features(hist, base), participation.COEFFICIENTS))
    assert fit.p_sub.iloc[0] < fit.p_sub.iloc[1]
    assert fit.p_start.iloc[2] < base.p_start.iloc[2]
    assert fit[["p_sub", "p_start", "p60"]].apply(lambda col: col.between(0, 1)).all().all()
    expanding = players.PlayerParams(start_coef=players.START_COEF)
    pd.testing.assert_frame_equal(base, players.build_states(hist, shots, later, roster, params=expanding))


def test_live_calibration_leaves_flag_explained_returns_to_existing_return_model():
    from fpl_edge.models import players
    from test_returns import CUTOFF, OUT5
    hist = rows(1, OUT5)
    hist["kickoff"] += pd.Timedelta(days=365)
    later = CUTOFF + pd.Timedelta(days=365)
    roster = pd.DataFrame([dict(code=1, pos="MID", team_code=10, value=6.0, status="d",
                                news="Knock", news_added=later.isoformat())])
    shots = pd.DataFrame(dict(kickoff=pd.to_datetime([], utc=True), situation=[], team_code=[], code=[]))
    fit = players.build_states(hist, shots, later, roster)
    assert fit.back_after.iloc[0] == 5
    baseline = players.PlayerParams(calibrate_participation=False)
    pd.testing.assert_frame_equal(fit, players.build_states(hist, shots, later, roster, params=baseline))
