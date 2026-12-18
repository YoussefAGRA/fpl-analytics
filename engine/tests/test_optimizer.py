"""Optimiser tests on a synthetic, deterministic player pool: every FPL rule is checked on the output."""
from __future__ import annotations

import random
from collections import Counter
from pathlib import Path

import pytest

from fpl_edge.optimize import chip_report, free_hit, ilp, solve

RULES = ilp.DEFAULT_RULES
GWS = [10, 11, 12]
SHAPE = {"GKP": 2, "DEF": 6, "MID": 6, "FWD": 4}


def make_pool(seed: int = 3) -> list[dict]:
    rnd = random.Random(seed)
    out, pid = [], 1
    for team in range(1, 21):
        for pos, k in SHAPE.items():
            for _ in range(k):
                price = round(rnd.uniform(4.0, 12.0 if pos in ("MID", "FWD") else 6.5) * 2) / 2
                base = 1.0 + 0.45 * (price - 4.0) + rnd.uniform(-0.6, 0.6)
                out.append({"id": pid, "pos": pos, "team": team, "price": price,
                            "xp": [round(max(0.0, base + rnd.uniform(-0.8, 0.8)), 2) for _ in GWS]})
                pid += 1
    return out


@pytest.fixture(scope="module")
def players():
    return make_pool()


@pytest.fixture(scope="module")
def fresh(players):
    return solve(players, GWS, rules=RULES)


def check_week(week: dict, by: dict, budget_cap: float | None = None):
    sq = week["squad"]
    assert len(sq) == 15 and len(set(sq)) == 15
    assert Counter(by[p]["pos"] for p in sq) == Counter({"GKP": 2, "DEF": 5, "MID": 5, "FWD": 3})
    assert max(Counter(by[p]["team"] for p in sq).values()) <= 3
    xi = week["xi"]
    assert len(xi) == 11 and set(xi) <= set(sq)
    f = Counter(by[p]["pos"] for p in xi)
    assert f["GKP"] == 1 and 3 <= f["DEF"] <= 5 and 2 <= f["MID"] <= 5 and 1 <= f["FWD"] <= 3
    assert week["captain"] in xi and week["vice"] in xi and week["captain"] != week["vice"]
    assert set(week["bench"]) == set(sq) - set(xi) and by[week["bench"][0]]["pos"] == "GKP"
    assert week["bank"] >= -1e-6
    if budget_cap is not None:
        assert sum(by[p]["price"] for p in sq) <= budget_cap + 1e-6


def test_fresh_squad_is_valid(players, fresh):
    by = {p["id"]: p for p in players}
    assert fresh["status"] in ("optimal", "time_limit")
    for week in fresh["plan"]:
        check_week(week, by, budget_cap=100.0)


def test_best_xi_and_captain_are_optimal_for_the_squad(players, fresh):
    by = {p["id"]: p for p in players}
    for k, week in enumerate(fresh["plan"]):
        cap = week["captain"]
        assert by[cap]["xp"][k] == max(by[p]["xp"][k] for p in week["xi"])
        # nobody on the bench would improve the XI in a like-for-like swap
        worst = {pos: min((by[p]["xp"][k] for p in week["xi"] if by[p]["pos"] == pos), default=99) for pos in SHAPE}
        for b in week["bench"]:
            pos = by[b]["pos"]
            assert by[b]["xp"][k] <= worst[pos] + 1e-6 or pos == "GKP"


def test_free_transfers_and_hits(players, fresh):
    by = {p["id"]: p for p in players}
    squad, xi = fresh["plan"][0]["squad"], fresh["plan"][0]["xi"]
    # make the three best starting midfielders worthless: replacing them is worth far more than a hit (a bench
    # player made worthless may rightly stay, when keeping the free transfer is worth more)
    weak = sorted((p for p in xi if by[p]["pos"] == "MID"), key=lambda p: -by[p]["xp"][0])[:3]
    assert len(weak) == 3
    pool = [dict(p, xp=[0.0] * len(GWS)) if p["id"] in weak else p for p in players]
    r = solve(pool, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, max_hits=2, decay=1.0)
    first = r["plan"][0]
    assert set(weak) & set(first["out"])
    assert first["hits"] == max(0, first["transfers"] - first["ft"])
    total_out = {p for w in r["plan"] for p in w["out"]}
    assert set(weak) <= total_out
    for w in r["plan"]:
        check_week(w, by)
        assert w["ft"] <= 5
    # with no hits allowed, at most one transfer per week from a single free transfer
    r0 = solve(pool, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, max_hits=0)
    assert all(w["hits"] == 0 for w in r0["plan"])
    assert r0["plan"][0]["transfers"] <= 1


def test_banked_transfers_accumulate_to_five(players, fresh):
    squad = fresh["plan"][0]["squad"]
    r = solve(players, GWS, squad=squad, bank=0.0, ft=5, rules=RULES, ft_value=0.0)
    assert r["plan"][0]["ft"] == 5
    for a, b in zip(r["plan"], r["plan"][1:]):
        assert b["ft"] <= min(5, a["ft"] - a["transfers"] + 1) or a["hits"] > 0


def test_selling_price_limits_budget(players, fresh):
    squad = fresh["plan"][0]["squad"]
    by = {p["id"]: p for p in players}
    sell = {p: by[p]["price"] - 1.0 for p in squad}  # every player would sell for 1.0m less
    r = solve(players, GWS, squad=squad, bank=0.0, ft=5, sell=sell, rules=RULES, decay=1.0)
    w0 = r["plan"][0]
    spent = sum(by[p]["price"] for p in w0["in"])
    got = sum(sell[p] for p in w0["out"])
    assert spent <= got + 1e-6
    assert abs(w0["bank"] - (got - spent)) < 0.051


def test_locked_and_banned(players, fresh):
    squad = fresh["plan"][0]["squad"]
    keep = squad[3]
    banned = [p["id"] for p in sorted(players, key=lambda p: -sum(p["xp"]))[:5] if p["id"] not in squad]
    r = solve(players, GWS, squad=squad, bank=0.5, ft=3, rules=RULES, locked=[keep], banned=banned)
    for w in r["plan"]:
        assert keep in w["squad"]
        assert not set(banned) & set(w["in"])


def test_free_hit_reverts(players, fresh):
    by = {p["id"]: p for p in players}
    squad = fresh["plan"][0]["squad"]
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, chips={"freehit": GWS[1]}, max_hits=0)
    before, fh, after = r["plan"]
    assert fh["chip"] == "freehit" and fh["transfers"] == 0 and fh["hits"] == 0
    check_week(fh, by)
    assert set(after["squad"]) - set(after["in"]) <= set(before["squad"])  # carried squad unaffected by the Free Hit
    assert after["ft"] >= 1


def test_chips_bench_boost_and_triple_captain(players, fresh):
    by = {p["id"]: p for p in players}
    squad = fresh["plan"][0]["squad"]
    r = solve(players, GWS, squad=squad, bank=0.0, ft=1, rules=RULES, chips={"bboost": GWS[0], "3xc": GWS[2]})
    w0, _, w2 = r["plan"]
    assert w0["chip"] == "bboost" and w2["chip"] == "3xc"
    assert abs(w0["xp"] - (sum(by[p]["xp"][0] for p in w0["squad"]) + by[w0["captain"]]["xp"][0])) < 0.02
    assert abs(w2["xp"] - (sum(by[p]["xp"][2] for p in w2["xi"]) + 2 * by[w2["captain"]]["xp"][2])) < 0.02
    bad = solve(players, GWS, squad=squad, rules=RULES, chips={"bboost": GWS[0], "3xc": GWS[0]})
    assert bad["status"] == "invalid"


def test_free_hit_xi_and_chip_report(players, fresh):
    by = {p["id"]: p for p in players}
    fh = free_hit(players, GWS, GWS[1], budget=100.0, rules=RULES)
    check_week(fh["plan"][0], by, budget_cap=100.0)
    rep = chip_report(players, GWS, fresh, bank=fresh["plan"][0]["bank"], available={"bboost", "3xc", "freehit"},
                      rules=RULES)
    assert {"bboost", "3xc", "freehit"} <= set(rep)
    assert rep["3xc"]["best"]["gain"] == max(r["gain"] for r in rep["3xc"]["by_gw"])
    # a free hit can never be worse than keeping the planned XI by more than solver tolerance
    assert all(r["gain"] >= -0.6 for r in rep["freehit"]["by_gw"])


def test_web_copy_is_in_sync():
    web = Path(__file__).resolve().parents[2] / "web" / "api" / "_ilp.py"
    if not web.exists():
        pytest.skip("web app not generated yet")
    assert web.read_text(encoding="utf-8") == Path(ilp.__file__).read_text(encoding="utf-8")
