"""Lot 1.3: an absence FPL's flag explains leaves the minutes model, and a signing is not missing the
matches before he joined."""
from __future__ import annotations

import pandas as pd
import pytest

from fpl_edge.models import players as P
from fpl_edge.models.data import unused_player_rows

CUTOFF = pd.Timestamp("2025-03-01", tz="UTC")
REF = CUTOFF.to_pydatetime()


def rows(code: int, minutes: list[int]) -> pd.DataFrame:
    """One player's matches, latest first, one a week; a start is 60+ minutes."""
    k = range(len(minutes))
    return pd.DataFrame({
        "code": code, "team_code": 10, "pos": "MID", "kickoff": [CUTOFF - pd.Timedelta(days=7 * (i + 1)) for i in k],
        "minutes": minutes, "starts": [int(m >= 60) for m in minutes], "npxg": 0.1, "xa": 0.05, "yc": 0,
        "saves": 0, "defcon": 5.0, "np_shots": 1, "box_shots": 1})


REGULAR = [90] * 10            # started every match
OUT5 = [0] * 5 + [90] * 10     # a regular, then five matches without a minute


def flags(**by_code) -> pd.DataFrame:
    """code -> (status, news, news_added)."""
    return pd.DataFrame([{"code": c, "status": s, "news": n, "news_added": a} for c, (s, n, a) in by_code.items()])


def test_return_factor_falls_with_the_length_of_the_absence():
    assert P.return_factor(0) == 1.0
    assert [P.return_factor(k) for k in (1, 2, 3, 4, 5, 6, 12)] == [0.9, 0.74, 0.74, 0.58, 0.58, 0.51, 0.51]


def test_flags_decide_which_absences_are_explained():
    hist = pd.concat([rows(c, OUT5) for c in range(1, 9)] + [rows(9, [90] + [0] * 4 + [90] * 5)], ignore_index=True)
    latest = CUTOFF - pd.Timedelta(days=7)
    u = flags(**{
        "1": ("d", "Hamstring injury - 75% chance of playing", "2025-02-27T10:00:00Z"),
        "2": ("i", "Knee injury - Expected back 10 Mar", "2025-02-20T10:00:00Z"),
        "3": ("i", "Knee injury - Unknown return date", "2025-02-20T10:00:00Z"),
        "4": ("a", "", str(latest + pd.Timedelta(days=2))),   # flag lifted after his latest match
        "5": ("a", "", str(latest - pd.Timedelta(days=2))),   # lifted before it, and he still did not play
        "6": ("a", "", None),
        "7": ("s", "Suspended until 08 Mar", "2025-02-20T10:00:00Z"),
        "8": ("a", "Joined Lyon on loan", str(latest + pd.Timedelta(days=2))),  # news not cleared
        "9": ("d", "Knock - 75% chance of playing", "2025-02-27T10:00:00Z"),    # played his latest match
    })
    u["code"] = u["code"].astype(int)
    drop, back = P.explained_absences(hist, u.set_index("code"), REF)
    assert back.to_dict() == {1: 5, 2: 5, 3: 0, 4: 5, 5: 0, 6: 0, 7: 5, 8: 0, 9: 0}
    dropped = hist.loc[drop]
    assert sorted(dropped["code"].unique()) == [1, 2, 4, 7]
    assert (dropped["minutes"] == 0).all() and len(dropped) == 20
    assert (dropped["kickoff"] >= CUTOFF - pd.Timedelta(days=35)).all()  # only the current run


def test_without_flags_nothing_is_explained():
    hist = rows(1, OUT5)
    u = pd.DataFrame({"pos": ["MID"], "value": [6.0]}, index=pd.Index([1], name="code"))
    drop, back = P.explained_absences(hist, u, REF)
    assert drop.empty and back.tolist() == [0]


def states(minutes: dict[int, list[int]], fl: pd.DataFrame | None = None) -> pd.DataFrame:
    pm = pd.concat([rows(c, m) for c, m in minutes.items()], ignore_index=True)
    shots = pd.DataFrame(columns=["kickoff", "situation", "team_code", "code"])
    shots["kickoff"] = pd.to_datetime(shots["kickoff"], utc=True)
    u = pd.DataFrame({"code": list(minutes), "pos": "MID", "team_code": 10, "value": 6.5})
    if fl is not None:
        u = u.merge(fl, on="code", how="left")
    return P.build_states(pm, shots, CUTOFF, u).set_index("code")


def test_a_regular_cleared_to_play_gets_back_most_of_his_chance_to_start():
    lifted = str(CUTOFF - pd.Timedelta(days=3))
    fl = pd.DataFrame([{"code": 1, "status": "a", "news": "", "news_added": lifted},
                       {"code": 2, "status": "a", "news": "", "news_added": None}])
    s = states({1: OUT5, 2: OUT5, 3: REGULAR}, fl)
    before = states({1: OUT5})
    assert before.loc[1, "p_start"] < 0.05                       # the run read as a player left out
    assert s.loc[2, "p_start"] == pytest.approx(before.loc[1, "p_start"])  # no flag: unchanged
    clean = states({1: [90] * 10})
    assert s.loc[1, "p_start"] == pytest.approx(clean.loc[1, "p_start"] * 0.58)
    assert s.loc[1, "back_after"] == 5 and s.loc[2, "back_after"] == 0
    assert s.loc[1, "p_sub"] == pytest.approx(clean.loc[1, "p_sub"])  # the run does not read as unused
    assert s.loc[1, "mins_last6"] == [0, 0, 0, 0, 0, 90]           # what he played is still shown as it was


def test_a_doubtful_regular_is_scaled_by_the_return_factor_not_by_the_run():
    fl = pd.DataFrame([{"code": 1, "status": "d", "news": "Thigh injury - 75% chance of playing",
                        "news_added": "2025-02-27T10:00:00Z"}])
    s = states({1: [0, 0, 90, 90, 90, 90, 90, 90, 90, 90]}, fl)
    clean = states({1: [90] * 8})
    assert s.loc[1, "p_start"] == pytest.approx(clean.loc[1, "p_start"] * 0.74)


def test_a_signing_gets_no_rows_for_the_matches_before_he_joined():
    bs = {"elements": [
        {"id": 1, "code": 101, "element_type": 3, "team_code": 10, "now_cost": 70, "team_join_date": "2026-08-25"},
        {"id": 2, "code": 102, "element_type": 3, "team_code": 10, "now_cost": 50, "team_join_date": "2024-07-01"},
        {"id": 3, "code": 103, "element_type": 3, "team_code": 10, "now_cost": 50, "team_join_date": None},
    ]}
    fx = pd.DataFrame({
        "season": "2026-27", "fixture": [1, 2, 3], "event": [1, 2, 3],
        "kickoff": pd.to_datetime(["2026-08-15", "2026-08-22", "2026-08-29"], utc=True),
        "team_h": [5, 7, 5], "team_a": [7, 5, 8], "home_code": [10, 20, 10], "away_code": [20, 10, 30],
        "hg": [1, 2, 0], "ag": [0, 2, 0], "finished": [True, True, True]})
    out = unused_player_rows(bs, fx, set(), "2026-27")
    assert out.groupby("code")["fixture"].apply(list).to_dict() == {101: [3], 102: [1, 2, 3], 103: [1, 2, 3]}


@pytest.mark.parametrize("chance, expected", [(0, 0), (50, .5), (75, .75), (None, .9), (float("nan"), .9)])
def test_next_round_flag_overrides_estimated_return_date(chance, expected):
    deadlines = [CUTOFF, CUTOFF + pd.Timedelta(days=7)]
    assert P.availability("i", chance, "Concussion - Expected back 01 Mar", deadlines, REF) == [expected, .9]
    assert P.availability("d", 75, "Expected back 05 Mar", deadlines, REF) == [.75, .9]
    assert P.availability("u", 75, "", deadlines, REF) == [0, 0]
