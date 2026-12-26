"""Lot 2.2: the web API (web/api/optimize.py) reads the user's settings, refuses contradictory ones with a 400 and
explains settings no squad can meet. Runs the API's plan() on a synthetic players.json (no network, no files)."""
from __future__ import annotations

import importlib.util
import random
import sys
from pathlib import Path

import pytest

from tests.test_optimizer import GWS, RULES, make_pool

API = Path(__file__).resolve().parents[2] / "web" / "api" / "optimize.py"


@pytest.fixture()
def api():
    if not API.exists():
        pytest.skip("web app not generated yet")
    sys.path.insert(0, str(API.parent))
    try:
        spec = importlib.util.spec_from_file_location("web_optimize", API)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    finally:
        sys.path.remove(str(API.parent))
    rnd = random.Random(4)
    players = [{**p, "name": f"P{p['id']}", "photo": None, "status": "a",
                "sd": [round(0.6 + 0.7 * x * rnd.uniform(0.4, 1.6), 2) for x in p["xp"]]} for p in make_pool()]
    mod._cache["players.json"] = players
    mod._cache["meta.json"] = {"horizon": GWS, "rules": {"squad": RULES}, "generated_at": "2026-12-19T00:00:00Z"}
    mod.PLAN_SECONDS = 5.0
    return mod


@pytest.fixture()
def squad(api):
    from fpl_edge.optimize import solve

    return solve(api._cache["players.json"], GWS, rules=RULES)["plan"][0]["squad"]


def body(squad, **kw):
    return {"squad": squad, "bank": 0.5, "ft": 1, "sell": {}, "horizon": 3, **kw}


def test_settings_reach_the_plan(api, squad):
    by = {p["id"]: p for p in api._cache["players.json"]}
    star = max(squad, key=lambda p: sum(by[p]["xp"]))
    keep = [p for p in squad if p != star][0]
    never = next(p["id"] for p in sorted(by.values(), key=lambda p: -sum(p["xp"])) if p["id"] not in squad)
    res = api.plan(body(squad, locked=[keep], banned=[star, never], min_bank=1.0, max_hits=1, max_total_hits=1,
                        risk="steady"))
    assert res["settings"] == {"risk": "steady", "min_bank": 1.0, "max_total_hits": 1, "locked": [keep],
                               "banned": sorted([star, never])}
    assert res["risk"] == api.RISK["steady"] < 0
    assert all(keep in w["squad"] and star not in w["squad"] and never not in w["squad"] for w in res["plan"])
    assert res["plan"][-1]["bank"] >= 1.0 - 1e-9 and res["hits"] <= 1
    assert {keep, star, never} <= set(res["people"])  # named on the page even when the plan leaves them out


def test_contradictions_and_impossible_settings_are_explained(api, squad):
    with pytest.raises(ValueError, match="both kept and excluded"):
        api.plan(body(squad, locked=[squad[0]], banned=[squad[0]]))
    with pytest.raises(ValueError, match="No legal plan meets these settings"):
        api.plan(body(squad, min_bank=60))
    with pytest.raises(ValueError, match="No legal plan meets these settings"):
        api.plan(body(squad, banned=squad[:3], max_hits=0, max_total_hits=0))
    with pytest.raises(ValueError, match="Unknown risk"):
        api.plan(body(squad, risk="upside"))


def test_steady_waits_for_the_spread_in_the_data(api, squad):
    api._cache["players.json"] = [{k: v for k, v in p.items() if k != "sd"} for p in api._cache["players.json"]]
    with pytest.raises(ValueError, match="next data update"):
        api.plan(body(squad, risk="steady"))
    res = api.plan(body(squad))  # the default (expected points) still works on data without the spread
    assert res["plan"] and res["settings"]["risk"] == "balanced"


def test_chip_plan_through_the_api(api, squad):
    """Lot 3: with the chips left and their windows, the API answers which chips to play and when."""
    api.CHIP_PLAN_SECONDS = 15.0
    api._cache["meta.json"]["calendar"] = {"weeks": [{"gw": g, "deadline": "", "fixtures": 10, "doubles": [], "blanks": []}
                                                     for g in GWS], "unscheduled": 0}
    left = [{"name": "bboost", "start": 1, "stop": GWS[1]}, {"name": "3xc", "start": 1, "stop": GWS[-1]},
            {"name": "freehit", "start": 20, "stop": 38}, {"name": "bogus", "start": 1, "stop": 38}]
    res = api.plan(body(squad, compare_chips=True, chips_left=left))
    cp = res["chip_plan"]
    assert {i["name"] for i in cp["instances"]} == {"bboost", "3xc"}  # the Free Hit's window opens later
    assert set(cp["recommended"]["chips"]) == {"bboost", "3xc"} and "chips" not in res
    for w in cp["recommended"]["plan"]["plan"]:
        assert set(w["squad"]) <= set(res["people"])
    forced = api.plan(body(squad, compare_chips=True, chips_left=left, chip="bboost"))
    assert "chip_plan" not in forced and forced["plan"][0]["chip"] == "bboost"


def test_zero_free_transfers_requires_a_hit_for_a_forced_sale(api, squad):
    with pytest.raises(ValueError, match="No legal plan meets these settings"):
        api.plan(body(squad, ft=0, banned=[squad[0]], max_total_hits=0))
    plan = api.plan(body(squad, ft=0, banned=[squad[0]], max_total_hits=1))["plan"]
    assert plan[0]["ft"] == 0 and plan[0]["hits"] == 1
    assert plan[1]["ft"] == 1
