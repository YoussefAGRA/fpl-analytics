"""Precomputed planner (planner.json): the Wildcard draft gets the build's own time limit so that it ends on its
optimality gap rather than on the clock; the optimiser's defaults (shared with the web API) stay as they are."""
import inspect

from fpl_edge import jsonio, stages
from fpl_edge import optimize as O
from fpl_edge import snapshots as SN
from fpl_edge.optimize import ilp
from test_optimizer import GWS, RULES, make_pool


def _index():
    return [{**p, "status": "a"} for p in make_pool()]


def _team_fx():
    # one fixture per team and gameweek: team t plays t + 1 (odd teams at home)
    return {g: {t: [(t + 1 if t % 2 else t - 1, bool(t % 2), 100 * g + t)] for t in range(1, 21)} for g in GWS}


def test_wildcard_gets_the_build_time_limit_and_free_hits_keep_the_default(monkeypatch):
    calls = {"solve": [], "free_hit": []}

    def fake_solve(pool, gws, **kw):
        calls["solve"].append(kw)
        return {"status": "optimal", "seconds": 1.0, "plan": []}

    def fake_free_hit(pool, gws, gw, **kw):
        calls["free_hit"].append(kw)
        return {"status": "optimal", "seconds": 0.1, "plan": [{"xp": 50.0}]}

    monkeypatch.setattr(O, "solve", fake_solve)
    monkeypatch.setattr(O, "free_hit", fake_free_hit)
    out = stages.planner(_index(), GWS, RULES, _team_fx())
    assert [kw["time_limit"] for kw in calls["solve"]] == [stages.PLANNER_TIME_LIMIT]
    assert len(calls["free_hit"]) == len(GWS) and all("time_limit" not in kw for kw in calls["free_hit"])
    assert out["wildcard"]["status"] == "optimal" and set(out["free_hit"]) == set(GWS)
    assert stages.planner(_index(), GWS, RULES, _team_fx(), time_limit=30.0) and calls["solve"][-1]["time_limit"] == 30.0


def test_optimiser_defaults_are_unchanged():
    """The web API runs a synced copy of ilp.py (test_optimizer.test_web_copy_is_in_sync) with these defaults."""
    solve_params = inspect.signature(ilp.solve).parameters
    assert solve_params["time_limit"].default == 12.0 and solve_params["gap"].default == 0.005
    assert "time_limit" not in inspect.signature(ilp.free_hit).parameters
    assert stages.PLANNER_TIME_LIMIT > solve_params["time_limit"].default


def test_a_draft_cut_by_the_time_limit_is_reported(monkeypatch, caplog):
    monkeypatch.setattr(O, "solve", lambda pool, gws, **kw: {"status": "time_limit", "seconds": 120.4, "plan": []})
    monkeypatch.setattr(O, "free_hit", lambda pool, gws, gw, **kw: {"status": "optimal", "seconds": 0.1, "plan": []})
    with caplog.at_level("WARNING", logger="fpl_edge.stages"):
        stages.planner(_index(), GWS, RULES, _team_fx())
    assert "Wildcard draft ended with status time_limit after 120.4s (limit 120s)" in caplog.text


def test_same_inputs_give_the_same_planner_snapshot():
    """Two real solves of the same problem publish the same content: only the solver times differ, and they are
    volatile (snapshots.VOLATILE_KEYS), so publish sees no change."""
    a = jsonio.clean(stages.planner(_index(), GWS, RULES, _team_fx()))
    b = jsonio.clean(stages.planner(_index(), GWS, RULES, _team_fx()))
    assert a["wildcard"]["status"] == "optimal" and "seconds" in a["wildcard"]
    assert all(fh["status"] == "optimal" for fh in a["free_hit"].values())
    assert SN.same_content(a, b)
