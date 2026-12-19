"""Property tests of the optimiser (lot 2.3): random squads, banks, free transfers, hit limits and chips; every plan
is checked against FPL's rules by code that does not share anything with the solver."""
from __future__ import annotations

import random
from collections import Counter
from itertools import combinations

import pytest

from fpl_edge.optimize import ilp, solve

SHAPE = {"GKP": 2, "DEF": 6, "MID": 6, "FWD": 4}
SQUAD = {"GKP": 2, "DEF": 5, "MID": 5, "FWD": 3}
XI_LIMITS = {"GKP": (1, 1), "DEF": (3, 5), "MID": (2, 5), "FWD": (1, 3)}
CHIPS = (None, "wildcard", "freehit", "bboost", "3xc")


def make_pool(seed: int, n_gw: int) -> list[dict]:
    rnd = random.Random(seed)
    out, pid = [], 1
    for team in range(1, 21):
        for pos, k in SHAPE.items():
            for _ in range(k):
                price = round(rnd.uniform(4.0, 12.0 if pos in ("MID", "FWD") else 6.5) * 2) / 2
                base = 1.0 + 0.45 * (price - 4.0) + rnd.uniform(-0.6, 0.6)
                out.append({"id": pid, "pos": pos, "team": team, "price": price,
                            "xp": [round(max(0.0, base + rnd.uniform(-1.5, 1.5)), 2) for _ in range(n_gw)]})
                pid += 1
    return out


def random_squad(rnd: random.Random, players: list[dict]) -> list[int]:
    """Any legal squad (15 by position, at most 3 per club): an existing squad may be worth more than 100m."""
    need, clubs, out = dict(SQUAD), Counter(), []
    for p in rnd.sample(players, len(players)):
        if need[p["pos"]] and clubs[p["team"]] < 3:
            need[p["pos"]] -= 1
            clubs[p["team"]] += 1
            out.append(p["id"])
    assert len(out) == 15
    return out


def best_xi_points(squad: list[int], k: int, by: dict, key: str = "xp") -> float:
    """Most projected points (or `key`) any legal XI of the squad can score (brute force over the 1365 XIs)."""
    best = -1e9
    for xi in combinations(squad, 11):
        f = Counter(by[p]["pos"] for p in xi)
        if all(lo <= f[pos] <= hi for pos, (lo, hi) in XI_LIMITS.items()):
            best = max(best, sum(by[p][key][k] for p in xi))
    return best


def check_plan(res: dict, by: dict, *, squad: list[int], bank: float, ft: int, sell: dict, max_hits: int,
               chip: str | None, chip_gw: int | None, locked: set, banned: set, min_bank: float = 0.0,
               max_total_hits: int | None = None, key: str = "xp", chips_by_gw: dict | None = None) -> None:
    """`key`: what the XI and the captain are chosen by ("score" = expected points + risk x sd).
    `chips_by_gw`: {gw: chip} for a plan with several chips (lot 3), in place of `chip` and `chip_gw`."""
    assert res["status"] in ("optimal", "time_limit"), res
    prev, money, free = set(squad), bank, max(1, min(ft, 5))
    sold = banned & set(squad)  # excluded players already owned: never in a squad shown
    paid_price = {p: sell.get(p, by[p]["price"]) for p in squad}
    for k, w in enumerate(res["plan"]):
        sq, xi, bench = w["squad"], w["xi"], w["bench"]
        # the squad: 15 by position, max 3 per club
        assert len(sq) == 15 and len(set(sq)) == 15
        assert Counter(by[p]["pos"] for p in sq) == Counter(SQUAD)
        assert max(Counter(by[p]["team"] for p in sq).values()) <= 3
        # the XI: legal formation, the best one, captain and vice in it, the bench is the rest (keeper first)
        f = Counter(by[p]["pos"] for p in xi)
        assert len(xi) == 11 and set(xi) <= set(sq)
        assert all(lo <= f[pos] <= hi for pos, (lo, hi) in XI_LIMITS.items())
        assert abs(sum(by[p][key][k] for p in xi) - best_xi_points(sq, k, by, key)) < 1e-6
        assert w["captain"] in xi and w["vice"] in xi and w["captain"] != w["vice"]
        assert by[w["captain"]][key][k] == max(by[p][key][k] for p in xi)
        assert not sold & set(sq)
        assert set(bench) == set(sq) - set(xi) and len(bench) == 4 and by[bench[0]]["pos"] == "GKP"
        this_chip = chips_by_gw.get(w["gw"]) if chips_by_gw is not None else chip if chip_gw == w["gw"] else None
        assert w["chip"] == this_chip
        pts = sum(by[p]["xp"][k] for p in xi) + by[w["captain"]]["xp"][k] * (2 if this_chip == "3xc" else 1)
        if this_chip == "bboost":
            pts += sum(by[p]["xp"][k] for p in bench)
        assert abs(w["xp"] - pts) < 0.011
        assert w["ft"] == free
        if this_chip == "freehit":
            # kept players are never sold; the one-week Free Hit squad may leave them out
            assert locked <= prev
            # a one-week squad within squad value + bank; the carried squad is untouched
            assert w["transfers"] == 0 and w["hits"] == 0 and w["in"] == [] and w["out"] == []
            assert sum(by[p]["price"] for p in sq) <= money + sum(paid_price[p] for p in prev) + 1e-6
            assert not (set(sq) - prev) & banned
            continue
        assert locked <= set(sq)
        ins, outs = set(sq) - prev, prev - set(sq)
        assert set(w["in"]) == ins and set(w["out"]) == outs and w["transfers"] == len(ins)
        assert not ins & banned
        # money: sold at selling price, bought at current price, never below zero
        money += sum(paid_price[p] for p in outs) - sum(by[p]["price"] for p in ins)
        assert money >= -1e-6 and abs(w["bank"] - money) < 0.051
        for p in ins:
            paid_price[p] = by[p]["price"]
        # free transfers and hits, FPL's rule: a hit per transfer beyond the free ones, and then one free next week
        if this_chip == "wildcard":
            assert w["hits"] == 0
        else:
            assert w["hits"] == max(0, len(ins) - free) <= max_hits
            free = min(5, max(free - len(ins), 0) + 1)
        prev = set(sq)
    assert money >= min_bank - 1e-6
    assert max_total_hits is None or res["hits"] <= max_total_hits
    assert abs(res["total_xp"] - sum(w["xp"] - 4 * w["hits"] for w in res["plan"])) < 0.05
    assert res["hits"] == sum(w["hits"] for w in res["plan"])
    assert res["proven_gap"] is None or 0 <= res["proven_gap"] <= 0.05


CASES = list(range(12))


@pytest.mark.parametrize("seed", CASES)
def test_random_squads_follow_every_rule(seed):
    rnd = random.Random(1000 + seed)
    n_gw = rnd.choice([2, 3, 4])
    gws = list(range(20, 20 + n_gw))
    players = make_pool(seed, n_gw)
    by = {p["id"]: p for p in players}
    squad = random_squad(rnd, players)
    sell = {p: round(by[p]["price"] - rnd.choice([0.0, 0.0, 0.1, 0.3, 0.5]), 1) for p in squad}
    bank = round(rnd.uniform(0.0, 3.0), 1)
    ft = rnd.randint(1, 5)
    max_hits = rnd.choice([0, 1, 2])
    chip, chip_gw = rnd.choice(CHIPS), rnd.choice(gws)
    chips = {chip: chip_gw} if chip else None
    locked = {rnd.choice(squad)} if seed % 3 == 0 else set()
    banned = {p["id"] for p in sorted(players, key=lambda p: -sum(p["xp"]))[:3]} - set(squad) if seed % 4 == 0 else set()
    res = solve(players, gws, squad=squad, bank=bank, ft=ft, sell=sell, chips=chips, max_hits=max_hits,
                locked=sorted(locked) or None, banned=sorted(banned) or None, rules=ilp.DEFAULT_RULES)
    check_plan(res, by, squad=squad, bank=bank, ft=ft, sell=sell, max_hits=max_hits, chip=chip,
               chip_gw=chip_gw if chip else None, locked=locked, banned=banned)


@pytest.mark.parametrize("seed", range(10))
def test_random_settings_follow_every_rule(seed):
    """Lot 2.2: players kept, players sold or never bought, money kept in the bank, hits over the plan and the risk
    setting, drawn at random on top of random squads and chips."""
    rnd = random.Random(5000 + seed)
    n_gw = rnd.choice([2, 3, 4])
    gws = list(range(20, 20 + n_gw))
    players = make_pool(100 + seed, n_gw)
    for p in players:
        p["sd"] = [round(rnd.uniform(0.5, 3.5), 2) for _ in range(n_gw)]
    risk = rnd.choice([0.0, -0.3, 0.3])
    by = {p["id"]: {**p, "score": [x + risk * d for x, d in zip(p["xp"], p["sd"])]} for p in players}
    squad = random_squad(rnd, players)
    sell = {p: round(by[p]["price"] - rnd.choice([0.0, 0.1, 0.3]), 1) for p in squad}
    bank = round(rnd.uniform(0.0, 3.0), 1)
    ft = rnd.randint(1, 5)
    max_hits = rnd.choice([1, 2])
    total = rnd.choice([None, 0, 1, 2])
    min_bank = rnd.choice([0.0, round(bank / 2, 1), 2.0])
    chip, chip_gw = rnd.choice(CHIPS), rnd.choice(gws)
    chips = {chip: chip_gw} if chip else None
    picks = rnd.sample(squad, 2)
    locked = {picks[0]} if seed % 2 == 0 else set()
    banned = {picks[1]} | ({p["id"] for p in sorted(players, key=lambda p: -sum(p["xp"]))[:3]} - set(squad))
    res = solve(players, gws, squad=squad, bank=bank, ft=ft, sell=sell, chips=chips, max_hits=max_hits,
                max_total_hits=total, min_bank=min_bank, risk=risk, locked=sorted(locked) or None,
                banned=sorted(banned), rules=ilp.DEFAULT_RULES)
    check_plan(res, by, squad=squad, bank=bank, ft=ft, sell=sell, max_hits=max_hits, chip=chip,
               chip_gw=chip_gw if chip else None, locked=locked, banned=banned, min_bank=min_bank,
               max_total_hits=total, key="score" if risk else "xp")


def test_never_pays_a_hit_to_bank_a_free_transfer():
    """Four starters lose all value in week 2 while their replacements shine: with 2 free transfers and at most one
    hit a week, FPL allows three of the four swaps. Paying a hit in week 1 for nothing to hold 3 free transfers in
    week 2 would allow all four, and the plan would score more: the solver must not do it (FPL has no such move)."""
    gws = [30, 31]
    players = make_pool(7, 2)
    by = {p["id"]: p for p in players}
    rnd = random.Random(7)
    squad = random_squad(rnd, players)
    clubs = Counter(by[p]["team"] for p in squad)
    out_field = [p for p in squad if by[p]["pos"] in ("DEF", "MID")]
    fading, idle = out_field[:4], out_field[4]
    repl, used = {}, set()
    for a in fading + [idle]:
        r = next(q for q in players if q["id"] not in squad and q["pos"] == by[a]["pos"] and clubs[q["team"]] <= 1
                 and q["team"] not in used)
        used.add(r["team"])
        repl[a] = r["id"]
    xp = {p["id"]: ([3.0, 3.0] if p["id"] in squad else [0.0, 0.0]) for p in players}
    for a in fading:
        xp[a], xp[repl[a]] = [8.0, 0.0], [0.0, 9.0]
    xp[idle], xp[repl[idle]] = [0.0, 0.0], [5.0, 5.0]
    src = {r: a for a, r in repl.items()}
    pool = [dict(p, xp=xp[p["id"]], price=by[src[p["id"]]]["price"] if p["id"] in src else p["price"]) for p in players]
    pby = {p["id"]: p for p in pool}
    sell = {p: by[p]["price"] for p in squad}
    res = solve(pool, gws, squad=squad, bank=0.0, ft=2, sell=sell, max_hits=1, decay=1.0, ft_value=0.0, prune=False)
    check_plan(res, pby, squad=squad, bank=0.0, ft=2, sell=sell, max_hits=1, chip=None, chip_gw=None,
               locked=set(), banned=set())
    w1, w2 = res["plan"]
    assert w1["hits"] == 0 and w2["ft"] == 2 and w2["transfers"] <= 3


def test_time_limited_solve_still_returns_a_legal_plan():
    """Cut short, the solve returns its best plan so far (at worst the quick RENS plan), legal all the same."""
    gws = list(range(20, 26))
    players = make_pool(11, 6)
    by = {p["id"]: p for p in players}
    rnd = random.Random(11)
    squad = random_squad(rnd, players)
    res = solve(players, gws, squad=squad, bank=1.0, ft=1, max_hits=2, time_limit=1.5)
    check_plan(res, by, squad=squad, bank=1.0, ft=1, sell={}, max_hits=2, chip=None, chip_gw=None,
               locked=set(), banned=set())
