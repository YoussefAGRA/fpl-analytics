import numpy as np
import pandas as pd
import pytest

from fpl_edge.backtest import box_roles as br
from fpl_edge.models.roles import KEY


def sample():
    pm = pd.DataFrame(dict(code=range(10), team_code=1, opp_code=2, fixture=1, season="A",
                           pos=["DEF"] * 4 + ["MID"] * 5 + ["FWD"], minutes=90,
                           kickoff=pd.Timestamp("2025-11-01T13:00Z"), xa=.1, npxg=.2,
                           box_touches=[0, 1, 3, 0, 2, 5, 3, 1, 9, 10]))
    lu = pm[KEY].assign(position_id=[32, 34, 36, 38, 64, 66, 83, 85, 87, 115], formation="4-2-3-1")
    chart = pm[["code", "team_code", "pos"]].assign(gw=12, season="A", opp=2, pvi=50,
        deadline=pd.Timestamp("2025-11-05T13:00Z"), npxg90=.2, xa90=.1, exp_minutes=80,
        x_goals=.9, x_assists=.3, xpts=4., points=3., threat=pm.box_touches / 10)
    return pm, lu, chart


def test_only_completed_past_games_and_current_club_slots():
    pm, lu, chart = sample()
    h = br.history(pm, lu)
    assert h.expected_box_touches.sum() == pytest.approx(pm.box_touches.sum())
    deadline = chart.deadline.iloc[0]
    result = br.features(chart, h, deadline)
    assert result.allowed_box.max() > 0 > result.allowed_box.min()
    future = br.history(pm.assign(kickoff=deadline, box_touches=90), lu)
    pd.testing.assert_frame_equal(result, br.features(chart, pd.concat([h, future], ignore_index=True), deadline))
    assert (br.features(chart.assign(team_code=8), h, deadline)[br.PERSONAL + br.MATCHUP] == 0).all().all()
    assert (br.features(chart, h, pm.kickoff.iloc[0])[br.MATCHUP] == 0).all().all()


def test_missing_provider_row_not_zero_and_no_incomplete_defence():
    pm, lu, chart = sample()
    pm.loc[5, "box_touches"] = np.nan
    h = br.history(pm, lu)
    assert len(h) == 9 and not h.complete.any()
    assert (br.features(chart, h, chart.deadline.iloc[0])[br.MATCHUP] == 0).all().all()


def test_blind_predictions_conserve_points_and_ignore_test_outcomes(capsys):
    pm, lu, chart = sample()
    train = br.features(chart, br.history(pm, lu), chart.deadline.iloc[0])
    test = train.assign(season="B", deadline=pd.Timestamp("2026-11-05T13:00Z"))
    with pytest.raises(ValueError):
        br.predict(test, train)
    a = br.predict(train, test)
    b = br.predict(train, test.assign(threat=9., points=18.))
    assert np.allclose(a.adjusted, b.adjusted)
    assert np.allclose(a.candidate, b.candidate)
    assert a.adjusted.sum() == pytest.approx(test.xpts.sum())
    br.report(a)
    assert "BOX decision STOP" in capsys.readouterr().out
