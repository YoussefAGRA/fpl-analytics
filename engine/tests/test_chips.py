"""Lot 3: chips over the season. A chip played twice in the window (one per half season), FPL's ban on Free Hits in
consecutive weeks, the chip plan (which chips to play, and when) and the season calendar of doubles and blanks."""
from __future__ import annotations

import random

import pandas as pd
import pytest

from fpl_edge.optimize import chip_plan, ilp, solve
from fpl_edge.stages import season_calendar
from tests.test_optimizer import RULES, check_week, make_pool
from tests.test_optimizer_properties import check_plan, random_squad
from tests.test_optimizer_properties import make_pool as random_pool

GWS = [10, 11, 12]


@pytest.fixture(scope="module")
def players():
    return make_pool()


@pytest.fixture(scope="module")
def by(players):
    return {p["id"]: p for p in players}


@pytest.fixture(scope="module")
def squad(players):
    return solve(players, GWS, rules=RULES)["plan"][0]["squad"]


@pytest.fixture(scope="module")
def base(players, squad):
    return solve(players, GWS, squad=squad, bank=0.5, ft=1, rules=RULES)


def test_a_chip_twice_in_the_window(players, by, squad):
    r = solve(players, GWS, squad=squad, bank=0.5, ft=1, rules=RULES, chips={"bboost": [10, 12], "3xc": 11})
    assert [w["chip"] for w in r["plan"]] == ["bboost", "3xc", "bboost"]
    for k, w in enumerate(r["plan"]):
        check_week(w, by)
        pts = sum(by[p]["xp"][k] for p in w["xi"]) + by[w["captain"]]["xp"][k] * (2 if w["chip"] == "3xc" else 1)
        if w["chip"] == "bboost":
            pts += sum(by[p]["xp"][k] for p in w["bench"])
        assert abs(w["xp"] - pts) < 0.011


def test_free_hits_in_consecutive_weeks_are_refused(players, squad):
    r = solve(players, GWS, squad=squad, bank=0.5, ft=1, rules=RULES, chips={"freehit": [10, 11]})
    assert r["status"] == "invalid" and "consecutive" in r["error"]
    r = solve(players, GWS, squad=squad, bank=0.5, ft=1, rules=RULES, chips={"freehit": [10, 12]})
    assert [w["chip"] for w in r["plan"]] == ["freehit", None, "freehit"]
    assert r["plan"][1]["transfers"] <= 2 and set(r["plan"][1]["squad"]) - set(squad) == set(r["plan"][1]["in"])


def test_two_chips_in_one_week_are_refused(players, squad):
    r = solve(players, GWS, squad=squad, bank=0.5, ft=1, rules=RULES, chips={"bboost": [10], "3xc": [10]})
    assert r["status"] == "invalid" and "two chips" in r["error"]


@pytest.mark.parametrize("seed", range(8))
def test_random_chip_schedules_follow_every_rule(seed):
    """Several chips in one plan (a chip twice, Free Hits two weeks apart, Wildcard and Free Hit), drawn at random
    and checked by the independent checker of the property tests."""
    rnd = random.Random(3000 + seed)
    n_gw = rnd.choice([3, 4])
    gws = list(range(18, 18 + n_gw))
    players = random_pool(seed, n_gw)
    by = {p["id"]: p for p in players}
    squad = random_squad(rnd, players)
    sell = {p: round(by[p]["price"] - rnd.choice([0.0, 0.1, 0.3]), 1) for p in squad}
    bank, ft, max_hits = round(rnd.uniform(0.0, 2.0), 1), rnd.randint(1, 3), rnd.choice([0, 1, 2])
    weeks = rnd.sample(gws, rnd.randint(2, n_gw))
    names = rnd.choice([["bboost", "bboost", "3xc", "wildcard"], ["freehit", "freehit", "bboost", "3xc"],
                        ["wildcard", "freehit", "3xc", "bboost"]])
    by_gw = dict(zip(weeks, names))
    fh = sorted(g for g, c in by_gw.items() if c == "freehit")
    if any(b - a == 1 for a, b in zip(fh, fh[1:])):  # FPL forbids it: refused, then moved apart
        chips: dict = {}
        for g, c in by_gw.items():
            chips.setdefault(c, []).append(g)
        assert solve(players, gws, squad=squad, bank=bank, ft=ft, sell=sell, chips=chips,
                     rules=ilp.DEFAULT_RULES)["status"] == "invalid"
        del by_gw[fh[1]]
    chips = {}
    for g, c in by_gw.items():
        chips.setdefault(c, []).append(g)
    res = solve(players, gws, squad=squad, bank=bank, ft=ft, sell=sell, chips=chips, max_hits=max_hits,
                rules=ilp.DEFAULT_RULES, time_limit=20)
    check_plan(res, by, squad=squad, bank=bank, ft=ft, sell=sell, max_hits=max_hits, chip=None, chip_gw=None,
               locked=set(), banned=set(), chips_by_gw=by_gw)


def left(*rows):
    return [{"name": n, "start": a, "stop": b} for n, a, b in rows]


def test_expiring_chips_are_placed_and_waiting_ones_kept(players, by, squad, base):
    chips = left(("bboost", 1, 11), ("3xc", 1, 12), ("freehit", 2, 38), ("wildcard", 13, 38))
    r = chip_plan(players, GWS, base, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips, time_limit=20)
    ins = {i["name"]: i for i in r["instances"]}
    assert "wildcard" not in ins  # its window opens after these weeks
    assert ins["bboost"]["expiring"] and ins["bboost"]["weeks"] == [10, 11]
    assert ins["3xc"]["expiring"] and not ins["freehit"]["expiring"]
    rec = r["recommended"]
    assert set(rec["chips"]) == {"bboost", "3xc"}  # the Free Hit can wait: no blank week here
    assert rec["chips"]["bboost"][0] in (10, 11) and ins["bboost"]["recommended"] == rec["chips"]["bboost"][0]
    assert ins["freehit"]["recommended"] is None and not ins["freehit"]["lost"]
    assert rec["gain"] > 0 and all(g["gain"] >= 0 for i in ("bboost", "3xc") for g in ins[i]["gains"])
    assert all(a["gain"] <= rec["gain"] + 1e-9 for a in r["alternatives"])
    assert [w["chip"] for w in rec["plan"]["plan"]].count(None) == 1
    check_plan(rec["plan"], by, squad=squad, bank=0.5, ft=1, sell={}, max_hits=2, chip=None, chip_gw=None,
               locked=set(), banned=set(), chips_by_gw={g: c for c, gs in rec["chips"].items() for g in gs})


def test_a_chip_without_room_is_lost(players, squad, base):
    two = GWS[:2]
    b2 = solve(players, two, squad=squad, bank=0.5, ft=1, rules=RULES)
    chips = left(("bboost", 1, 11), ("3xc", 1, 11), ("freehit", 2, 11))
    r = chip_plan(players, two, b2, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips, time_limit=20)
    played = [g for gs in r["recommended"]["chips"].values() for g in gs]
    assert sorted(played) == two  # one chip a week, both weeks used
    assert sum(i["lost"] for i in r["instances"]) == 1


def test_a_chip_that_can_wait_takes_a_double(players, squad, base):
    chips = left(("bboost", 20, 38))
    r = chip_plan(players, GWS, base, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips,
                  special={11: {"doubles": 4, "blanks": 0}}, time_limit=15)
    assert r["recommended"] is None and r["instances"] == []  # its window opens at 20
    chips = left(("bboost", 1, 38))
    r = chip_plan(players, GWS, base, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips,
                  special={11: {"doubles": 4, "blanks": 0}}, time_limit=15)
    assert r["recommended"]["chips"] == {"bboost": [11]}
    r = chip_plan(players, GWS, base, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips, time_limit=15)
    assert r["recommended"] is None  # no double: it waits


def test_wildcard_then_bench_boost_is_tried(players, squad, base):
    chips = left(("wildcard", 2, 12), ("bboost", 1, 12))
    r = chip_plan(players, GWS, base, squad=squad, bank=0.5, ft=1, rules=RULES, chips_left=chips, time_limit=30)
    tried = [r["recommended"]["chips"]] + [a["chips"] for a in r["alternatives"]]
    assert any(c.get("bboost", [0])[0] - c.get("wildcard", [99])[0] == 1 for c in tried)
    wc = next(i for i in r["instances"] if i["name"] == "wildcard")
    assert wc["gains"]  # a full plan per week while time lasts


def test_season_calendar_finds_doubles_blanks_and_postponed_matches():
    ev = pd.DataFrame({"event": [20, 21, 22], "deadline": ["a", "b", "c"]}).set_index("event")
    fx = pd.DataFrame({
        "event": [20, 20, 21, 21, 21, 22, None],
        "home_code": [1, 3, 1, 2, 1, 1, 3], "away_code": [2, 4, 3, 4, 4, 2, 4],
        "finished": [False] * 7,
    })
    cal = season_calendar(fx, ev, 20)
    w = {x["gw"]: x for x in cal["weeks"]}
    assert w[20]["doubles"] == [] and w[20]["blanks"] == []
    assert w[21]["doubles"] == [1, 4] and w[21]["blanks"] == []
    assert w[22]["blanks"] == [3, 4] and w[22]["fixtures"] == 1
    assert cal["unscheduled"] == 1
