import json

import pandas as pd
import pytest

from fpl_edge.backtest.pvi_snapshot import snapshot


def test_freeze_keeps_published_forecast_and_separates_revised_flag(tmp_path):
    deadline = "2026-12-29T18:00:00Z"
    now = pd.Timestamp("2026-12-27T16:00:00Z")
    state = dict(next=18, next_deadline=deadline)
    meta = dict(state=state, season="2026-27", generated_at=now.isoformat())
    (tmp_path / "meta.json").write_text(json.dumps(meta))
    (tmp_path / "fixtures.json").write_text(json.dumps([
        dict(gw=18, home=88, away=2, xg_home=1.09, xg_away=1.238)]))
    proj = dict(gw=18, fixtures=[dict(opp=2, home=True)], avail=.9, mins=52, p_play=.7, p60=.5, xp=2.37, p8=.1)
    player = dict(id=1, code=123, name="Example", pos="DEF", team=88, status="i", chance=0,
                  news="Expected back 29 Dec", rates=dict(p_start=.8), projection=[proj])
    (tmp_path / "players.json").write_text(json.dumps([player]))
    (tmp_path / "players").mkdir()
    (tmp_path / "players/1.json").write_text(json.dumps(player))
    scores = pd.DataFrame([dict(upcoming=True, season="2026-27", gw=18, deadline=deadline, code=123,
                                team_code=88, opp_code=2, home=True, eligible=True, role="CB", role_factor=1.08)])
    row = snapshot(tmp_path, scores, now).iloc[0]
    assert row.avail == .9 and row.revised_avail == 0 and row.xp == 2.37
    assert row.p_start == pytest.approx(.72)
    assert row.team_xg == 1.09 and row.role_factor == 1.08
    assert pd.isna(snapshot(tmp_path, scores.assign(opp_code=3), now).iloc[0].role)
    with pytest.raises(ValueError, match="deadline"):
        snapshot(tmp_path, scores, pd.Timestamp(deadline))
    with pytest.raises(ValueError, match="gameweek"):
        snapshot(tmp_path, scores.assign(gw=17), now)
