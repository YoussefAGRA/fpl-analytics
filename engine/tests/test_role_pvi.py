import pandas as pd
import pytest

from fpl_edge.models import roles
from fpl_edge.backtest.pvi import outcomes


def match(day=1, opp=90):
    ids = [32, 34, 36, 38, 64, 66, 83, 85, 87, 115]
    pm = pd.DataFrame({
        "season": "A", "fixture": day, "kickoff": pd.Timestamp(f"2026-01-{day:02d}", tz="UTC"),
        "team_code": 1, "opp_code": opp, "code": range(10), "minutes": 90,
        "pos": ["DEF"] * 4 + ["MID"] * 5 + ["FWD"],
        "npxg": [0.0] * 6 + [0.8, 0, 0, 0.4], "xa": 0.0,
    })
    pm["npxg_shot"] = pm.npxg
    pm["sp_xg"] = 0.0
    return pm, pm[roles.KEY].assign(formation="4-2-3-1", position_id=ids)


def test_slots_and_incomplete_lineups():
    pm, lu = match()
    lu.loc[0:2, "position_id"] = [62, 68, 999]
    lu.loc[0, "formation"] = "3-4-3"
    mapped = roles.role_labels(lu)
    assert list(mapped.role[:2]) == ["WB1", "W2"]
    assert pd.isna(mapped.role.iloc[2])
    assert roles.observations(pm, lu).expected.isna().all()


def test_vulnerabilities_are_relative_and_include_zero_shot_starters():
    h = roles.observations(*match())
    assert h.expected.sum() == pytest.approx(h.threat.sum())
    assert h.expected.gt(0).all()
    t = roles.defence(h, pd.Timestamp("2026-01-02", tz="UTC"))
    assert 1 < t.at[(90, "W1"), "factor"] <= 1.25
    assert 0.75 <= t.at[(90, "W2"), "factor"] < 1
    assert t.at[(90, "CB"), "starts"] == 2


def test_future_start_and_points_do_not_change_deadline_forecasts():
    pm, lu = match()
    new, selection = match(2)
    cutoff = new.kickoff.iloc[0]
    new["npxg"] = 20
    selection["position_id"] = 115
    before = roles.observations(pm, lu)
    after = roles.observations(pd.concat([new, pm]), pd.concat([selection, lu]))
    games = [(1, 90), (91, 1)]
    predictions = roles.forecasts(before, cutoff, "A", games)
    pd.testing.assert_frame_equal(predictions, roles.forecasts(after, cutoff, "A", games))
    assert len(predictions) == 20
    assert predictions.loc[predictions.opp_code.eq(91), "role_factor"].eq(1).all()
    assert predictions.loc[predictions.opp_code.eq(90), "role_factor"].max() > 1


def test_new_role_is_neutral_and_no_show_stays_in_evaluation():
    pm, lu = match()
    h = roles.observations(pm, lu.iloc[:9])
    pred = roles.forecasts(h, pd.Timestamp("2026-01-02", tz="UTC"), "A", [(1, 90)])
    assert pred.role_factor.eq(1).all()
    h = h.assign(points=0, goals=0, assists=0)
    result = outcomes(pred.assign(minutes=270), h.iloc[:-1])
    assert len(result) == len(pred)
    assert result.iloc[-1].points == 0
    assert result.missing.sum() == 1


def test_archive_duplicates_do_not_double_count_or_invent_appearances(caplog):
    pm, lu = match()
    extra = pd.concat([pm.iloc[:2], pm.iloc[:1].assign(minutes=0, team_code=999)])
    pd.testing.assert_frame_equal(roles.observations(pm, lu), roles.observations(pd.concat([pm, extra]), lu))
    conflict = pm.iloc[:1].assign(npxg=0.8)
    h = roles.observations(pd.concat([pm, conflict]), lu)
    assert len(h) == 9 and h.expected.isna().all()
    assert "ambiguous" in caplog.text


def test_formation_slots_match_the_archived_arsenal_coventry_lineups(tmp_store, fotmob_match):
    from fpl_edge.backtest.pvi import lineups
    from fpl_edge.sources import fotmob

    tmp_store.put_raw("fm_match", fotmob_match["key"], fotmob_match["data"], season=fotmob_match["season"])
    fotmob.parse(tmp_store)
    fixtures = pd.DataFrame([{"season": fotmob_match["season"], "home_code": 3, "away_code": 9, "fixture": 1}])
    starters = lineups(tmp_store, fixtures)
    labels = roles.role_labels(starters).set_index(starters.name)
    # The trimmed fixture retains playerStats for only 13 of the 22 starters.
    assert len(labels) == 13 and labels.role.count() == 11
    assert "Cristhian Mosquera" not in labels.index
    assert labels.at["Bukayo Saka", "role"] == "W1"
    assert labels.at["Gabriel", "role"] == "CB"
    assert labels.at["Kai Havertz", "role"] == "ST"


def test_double_is_not_scored_as_two_player_weeks():
    pm, lu = match()
    h = roles.observations(pm, lu)
    pred = roles.forecasts(h, pd.Timestamp("2026-01-02", tz="UTC"), "A", [(1, 90), (91, 1)])
    assert outcomes(pred.assign(minutes=360), h.assign(points=4, goals=0, assists=0)).empty


def test_phase_vulnerability_is_relative_and_excludes_assists_and_unlinked_shots():
    pm, lu = match()
    # One defender takes the set-piece chances, another the open-play chances.
    pm.loc[[1, 2], "npxg"] = [0.8, 0.2]
    pm.loc[[1, 2], "npxg_shot"] = [0.6, 0.3]
    pm.loc[1, "sp_xg"] = 0.6
    pm.loc[0, "xa"] = 0.5
    pm.loc[3, "npxg"] = 0.4  # no matching shot
    h = roles.observations(pm, lu)
    assert h.dead.sum() == pytest.approx(0.8)
    assert h.tagged.sum() == pytest.approx(2.2)
    cutoff = pd.Timestamp("2026-01-02", tz="UTC")
    cb = roles.defence(h, cutoff).loc[(90, "CB")]
    assert 0.75 <= cb.open_play < 1 < cb.set_piece <= 1.25
    assert 0.25 * cb.set_piece + 0.75 * cb.open_play == pytest.approx(1)
    forecasts = roles.forecasts(h, cutoff, "A", [(1, 90)]).set_index("code")
    assert forecasts.at[1, "role_factor"] == forecasts.at[2, "role_factor"]
    assert forecasts.at[1, "split_factor"] > forecasts.at[1, "role_factor"] > forecasts.at[2, "split_factor"]
    assert forecasts.loc[[0, 3], "shot_share"].eq(0).all()
    assert forecasts.loc[[0, 3], "split_factor"].equals(forecasts.loc[[0, 3], "role_factor"])


def test_phase_mix_uses_only_earlier_shots_and_leaves_unseen_opponents_neutral():
    pm, lu = match()
    later, lineup = match(2)
    later["sp_xg"] = later.npxg_shot
    h = roles.observations(pd.concat([later, pm]), pd.concat([lineup, lu]))
    cutoff = later.kickoff.iloc[0]
    only_first = roles.observations(pm, lu)
    games = [(1, 90), (91, 1)]
    rows = roles.forecasts(h, cutoff, "A", games)
    pd.testing.assert_frame_equal(rows, roles.forecasts(only_first, cutoff, "A", games))
    assert rows.loc[rows.opp_code.eq(91), ["set_piece", "open_play", "split_factor"]].eq(1).all().all()
    assert h.loc[h.fixture.eq(2) & h.code.eq(6), "dead_weight"].item() == pytest.approx(0.25 / 7)


def test_invalid_set_piece_volume_is_rejected():
    pm, lu = match()
    pm.loc[0, "sp_xg"] = 1
    with pytest.raises(ValueError, match="Invalid set-piece"):
        roles.observations(pm, lu)


def creative_match(day=1):
    pm, lu = match(day)
    pm[roles.DELIVERY] = 0.0
    pm.loc[0, ["xa", *roles.DELIVERY]] = [0.6, 4, 8, 3]
    pm.loc[8, ["xa", "chances_created"]] = [0.3, 2]
    return pm, lu


def test_delivery_expected_totals_and_zeroes():
    h = roles.observations(*creative_match())
    assert h.expected_xa.sum() == pytest.approx(0.9)
    assert h.expected_chances_created.sum() == pytest.approx(6)
    assert h.expected_crosses_att.sum() == pytest.approx(8)
    assert h.expected_crosses_acc.sum() == pytest.approx(8 * 0.2)
    assert h.expected_crosses_acc.gt(0).all()
    table = roles.defence(h, pd.Timestamp("2026-01-02", tz="UTC"))
    assert table.at[(90, "FB1"), "crossing"] > 1 > table.at[(90, "FB2"), "crossing"]


def test_creator_signals_only_replace_the_assist_component():
    h = roles.observations(*creative_match())
    f = roles.forecasts(h, pd.Timestamp("2026-01-02", tz="UTC"), "A", [(1, 90)]).set_index("code")
    wide = f.loc[0]
    assert wide.xa_share == 1 and 0 < wide.cross_weight < 1
    assert wide.combined_delta == pytest.approx((1 - wide.cross_weight) * wide.creation_delta + wide.crossing_delta)
    assert wide.combined_delta + wide.role_factor == pytest.approx(
        (1 - wide.cross_weight) * wide.creation + wide.cross_weight * wide.crossing)
    assert f.at[8, "crossing_delta"] == 0  # creates without crossing
    assert f.at[8, "combined_delta"] == f.at[8, "creation_delta"]
    assert f.at[6, "combined_delta"] == f.at[6, "creation_delta"] == f.at[6, "crossing_delta"] == 0


def test_missing_delivery_and_future_records():
    pm, lu = creative_match()
    pm.loc[2, roles.DELIVERY] = float("nan")
    h = roles.observations(pm, lu)
    assert h.expected_xa.isna().all()
    cutoff = pd.Timestamp("2026-01-02", tz="UTC")
    rows = roles.forecasts(h, cutoff, "A", [(1, 90)])
    assert rows[["creation_delta", "crossing_delta", "combined_delta"]].eq(0).all().all()
    new, start = creative_match(2)
    after = roles.observations(pd.concat([new, pm]), pd.concat([start, lu]))
    pd.testing.assert_frame_equal(rows, roles.forecasts(after, cutoff, "A", [(1, 90)]))


def test_impossible_cross_counts_are_rejected():
    pm, lu = creative_match()
    pm.loc[0, "crosses_acc"] = 9
    with pytest.raises(ValueError, match="Invalid chance"):
        roles.observations(pm, lu)


def position_week():
    return pd.DataFrame({
        "pos": ["DEF", "DEF", "MID", "MID", "FWD", "FWD"],
        "style": [1.25, 0.8] * 3, "fixture": 1., "role_pvi": 1., "split_pvi": 1.,
        "creation_pvi": 1., "crossing_pvi": 1., "base_pick": 0.3,
        "season": "A", "gw": 1, "team_code": 1, "opp_code": 2,
        "threat": [2., 0., 0., 2., 1., 1.], "ready_at": pd.Timestamp("2026-01-02", tz="UTC"),
    })


def test_position_model_learns_opposite_effects_while_control_is_shared():
    from fpl_edge.models.position_pvi import predict

    h = position_week()
    upcoming = h.drop(columns=["threat", "ready_at"]).assign(gw=2)
    result = predict(upcoming, [h], pd.Timestamp("2026-01-03", tz="UTC"))
    assert result.training_weeks.eq(1).all()
    assert result.shared_pvi.nunique() == 1
    assert result.position_pvi.iloc[0] > result.position_pvi.iloc[1]
    assert result.position_pvi.iloc[2] < result.position_pvi.iloc[3]
    assert result.position_pvi.iloc[4] == pytest.approx(result.position_pvi.iloc[5])
    assert result.position_pick.to_numpy() == pytest.approx(0.3 * result.position_pvi.to_numpy())


def test_position_model_waits_for_last_fixture_and_ignores_target_results():
    from fpl_edge.models.position_pvi import predict

    h = position_week()
    cutoff = pd.Timestamp("2026-01-03", tz="UTC")
    h.loc[5, "ready_at"] = cutoff
    target = h.assign(gw=2, role_pvi=1.1)
    out = predict(target, [h], cutoff)
    assert out.training_weeks.eq(0).all()
    for k in ("shared_pvi", "position_pvi"):
        assert out[k].to_numpy() == pytest.approx(target.role_pvi.to_numpy())
    later = cutoff + pd.Timedelta(hours=2)
    assert predict(target, [h], later).position_pvi.equals(
        predict(target.assign(threat=90), [h], later).position_pvi)


def test_position_model_is_invariant_to_team_scale_and_unseen_slots():
    from fpl_edge.models.position_pvi import fit, predict

    h = position_week()
    h = h[h.pos.ne("FWD")]
    extra = h.assign(gw=2, base_pick=10., threat=[0., 0., 0., 0.])
    w = fit(h, separate=True)
    assert fit(pd.concat([h.assign(base_pick=2.), extra]), separate=True) == pytest.approx(w)
    with pytest.raises(ValueError, match="outfield"):
        predict(h.assign(pos="GKP"), [], pd.Timestamp("2026-01-03", tz="UTC"))
    with pytest.raises(ValueError, match="positive"):
        predict(h.assign(style=0.), [], pd.Timestamp("2026-01-03", tz="UTC"))


def test_points_audit_keeps_realised_minutes_out_of_picks():
    from fpl_edge.backtest.pvi_audit import attach_results, top

    prior = pd.DataFrame({
        "team_code": 1, "opp_code": 2, "season": "A", "gw": 1, "code": range(4),
        "pos": "DEF", "minutes": 360, "role": "CB", "fixture": 1.25, "rate90": 0.2,
        "base_pick": 0.2, "role_pvi": 1.375, "exp_minutes": [80., 70., 60., 50.],
        "goals": [0, 1, 0, 0], "assists": [0, 0, 1, 0],
    })
    actual = prior.rename(columns={"gw": "event"}).assign(minutes=[0, 15, 90, 90], role="FB1")
    result = attach_results(prior, actual)
    assert result.attack_points.tolist() == [0, 6, 3, 0]
    assert result.last_five.eq(72).all()
    assert result.played.tolist() == [0, 15, 90, 90]
    assert result.role.eq("CB").all() and result.actual_role.eq("FB1").all()
    assert result.role_only.to_numpy() == pytest.approx([1.1] * 4)
    assert result.player_only.to_numpy() == pytest.approx([0.16] * 4)
    assert top(result, "engine_minutes").code.tolist() == [0, 1, 2]


def test_audit_rejects_seasons_used_to_train_the_minutes_model():
    from fpl_edge.backtest.pvi_audit import engine_predictions
    from fpl_edge.models.players import MINUTES_TRAINED_THROUGH

    with pytest.raises(ValueError, match="minutes training"):
        engine_predictions(None, MINUTES_TRAINED_THROUGH, 1, None)


def test_recent_blend_mixes_joint_events_and_preserves_incomplete_history():
    from fpl_edge.backtest.pvi_audit import recent_blend
    states = pd.DataFrame(dict(code=[2, 1], p_start=[1., .8], p60=[1., .75], p_sub=[0., .5]), index=[8, 9])
    past = pd.DataFrame(dict(code=[1]*6 + [2], kickoff=range(7), fixture=range(7),
                             minutes=[90, 90, 65, 30, 10, 0, 90], starts=[1, 1, 1, 1, 0, 0, 1]))
    mixed = recent_blend(states, past.iloc[::-1])
    pd.testing.assert_series_equal(states.loc[8], mixed.loc[8])
    row = mixed.loc[9]
    assert row.p_start == pytest.approx(.7)
    assert row.p_start * row.p60 == pytest.approx(.5)
    assert (1 - row.p_start) * row.p_sub == pytest.approx(.15)


def test_paired_loss_resamples_entire_weeks_and_weights_by_player():
    from fpl_edge.backtest.pvi_audit import compare_loss
    df = pd.DataFrame(dict(season=["a"]*3, gw=[1, 1, 2], base=[0., 1., 0.], alt=[1., 0., .5]))
    actual = pd.Series([False]*3)
    assert compare_loss(df, actual, "base", "alt") == pytest.approx((1/3, 1.25/3, 0, .25))
    df.loc[0, "alt"] = float("nan")
    with pytest.raises(ValueError, match="Missing forecast"):
        compare_loss(df, actual, "base", "alt")
