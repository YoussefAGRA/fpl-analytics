"""Lot 2.2: the user's settings in the optimiser (players kept, sold or never bought, money kept in the bank, hits
over the whole plan, risk) on the synthetic pool of test_optimizer.py."""
from __future__ import annotations

import random

import pytest

from fpl_edge.optimize import chip_report, ilp, solve
from tests.test_optimizer import GWS, RULES, check_week, make_pool


@pytest.fixture(scope="module")
def players():
    rnd = random.Random(11)
    out = make_pool()
    for p in out:  # spread grows with expected points, with a random part: steady and volatile players alike
        p["sd"] = [round(0.6 + 0.7 * x * rnd.uniform(0.4, 1.6), 2) for x in p["xp"]]
    return out


@pytest.fixture(scope="module")
def by(players):
    return {p["id"]: p for p in players}


@pytest.fixture(scope="module")
def squad(players):
    return solve(players, GWS, rules=RULES)["plan"][0]["squad"]


def test_an_excluded_player_in_the_squad_is_sold_at_once(players, by, squad):
    star = max(squad, key=lambda p: sum(by[p]["xp"]))  # the plan would never sell him on its own
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, banned=[star])
    assert r["status"] in ("optimal", "time_limit")
    assert star in r["plan"][0]["out"]
    assert all(star not in w["squad"] for w in r["plan"])
    for w in r["plan"]:
        check_week(w, by)


def test_an_excluded_player_leaves_after_a_free_hit_week(players, by, squad):
    star = max(squad, key=lambda p: sum(by[p]["xp"]))
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, banned=[star], chips={"freehit": GWS[0]})
    fh, nxt = r["plan"][0], r["plan"][1]
    assert fh["chip"] == "freehit" and star not in fh["squad"]  # not in the one-week squad either
    assert star in nxt["out"] and all(star not in w["squad"] for w in r["plan"])


def test_money_kept_in_the_bank(players, by, squad):
    free = solve(players, GWS, squad=squad, bank=0.0, ft=2, rules=RULES, decay=1.0)
    r = solve(players, GWS, squad=squad, bank=0.0, ft=2, rules=RULES, decay=1.0, min_bank=1.5)
    assert r["plan"][-1]["bank"] >= 1.5 - 1e-9
    assert r["total_xp"] <= free["total_xp"] + 0.05  # a constraint never adds points
    for w in r["plan"]:
        check_week(w, by)


def test_settings_no_squad_can_meet_are_reported(players, squad):
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, min_bank=60.0, time_limit=5)
    assert r["status"] == "infeasible" and "plan" not in r
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, banned=squad[:3], max_hits=0)
    assert r["status"] == "infeasible"  # three to sell with one free transfer and no hit


def test_contradictory_settings_are_refused(players, squad):
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, locked=[squad[0]], banned=[squad[0]])
    assert r["status"] == "invalid" and "kept and excluded" in r["error"]
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, locked=[99999])
    assert r["status"] == "invalid"
    no_sd = [{k: v for k, v in p.items() if k != "sd"} for p in players]
    r = solve(no_sd, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, risk=-0.3)
    assert r["status"] == "invalid" and "sd" in r["error"]


def test_hits_over_the_whole_plan(players, by, squad):
    # make five starters worthless: one free transfer a week, so replacing them all needs hits
    xi = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES)["plan"][0]["xi"]
    dead = set(sorted((p for p in xi if by[p]["pos"] != "GKP"), key=lambda p: -sum(by[p]["xp"]))[:5])
    pool = [{**p, "xp": [0.0] * len(GWS)} if p["id"] in dead else p for p in players]
    loose = solve(pool, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, max_hits=2, decay=1.0)
    assert loose["hits"] >= 2  # the setting below binds
    for total in (0, 1):
        r = solve(pool, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, max_hits=2, max_total_hits=total, decay=1.0)
        assert r["hits"] <= total


def _parts(plan: dict, by: dict, key: str) -> float:
    """The plan's XI + captain total of `key` (expected points or spread), summed over its weeks."""
    return sum(sum(by[p][key][k] for p in w["xi"]) + by[w["captain"]][key][k] for k, w in enumerate(plan["plan"]))


def test_risk_trades_expected_points_for_spread(players, by):
    # one week from scratch (a Free Hit squad): small enough to solve to proven optimality at each setting
    one = [{**p, "xp": [p["xp"][0]], "sd": [p["sd"][0]]} for p in players]
    b1 = {p["id"]: p for p in one}
    res = {r: solve(one, GWS[:1], rules=RULES, risk=r, gap=1e-6, bench_weight=0.0, ft_value=0) for r in (-0.5, 0.0, 0.5)}
    xp = {r: _parts(v, b1, "xp") for r, v in res.items()}
    sd = {r: _parts(v, b1, "sd") for r, v in res.items()}
    assert sd[-0.5] <= sd[0.0] + 1e-6 <= sd[0.5] + 2e-6  # steadier one way, more upside the other
    assert xp[-0.5] <= xp[0.0] + 1e-6 and xp[0.5] <= xp[0.0] + 1e-6  # balanced has the most expected points
    assert sd[-0.5] < sd[0.5]  # the setting changes the squad
    w = res[-0.5]["plan"][0]  # captain by expected points minus half the spread
    assert w["captain"] == max(w["xi"], key=lambda p: (b1[p]["xp"][0] - 0.5 * b1[p]["sd"][0], -p))
    assert res[0.0]["risk"] == 0.0 and res[-0.5]["risk"] == -0.5


def test_chip_report_applies_the_settings(players, squad):
    top = sorted(players, key=lambda p: -sum(p["xp"]))
    never = [p["id"] for p in top[:4] if p["id"] not in squad]
    banned = [squad[0], *never]
    base = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, banned=banned)
    rep = chip_report(players, GWS, base, bank=0.0, available={"wildcard", "freehit"}, rules=RULES, time_limit=6,
                      settings={"banned": banned, "locked": [squad[1]], "risk": -0.3})
    wc = rep["wildcard"]["plan"]
    assert all(squad[1] in w["squad"] and not set(banned) & set(w["squad"]) for w in wc["plan"])
    assert all(not set(banned) & set(g["squad"]) for g in rep["freehit"]["by_gw"])


def test_ilp_docstring_names_the_settings():
    doc = ilp.__doc__ or ""
    for word in ("locked", "banned", "min_bank", "max_total_hits", "risk"):
        assert word in doc
