"""Multi-gameweek squad optimiser (integer linear programme, PuLP + HiGHS).

Self-contained on purpose (stdlib + pulp only): the web API runs a synced copy of this file.

Decisions per gameweek t of the horizon
    x[p,t]   player p in the squad that carries over          i[p,t] / o[p,t]  bought / sold before t
    y[p,t]   Free Hit squad (only in a Free Hit week)          s[p,t] starts, c[p,t] captain
    hits[t]  paid transfers (-4 each)                          ft[t]  free transfers available
Rules modelled: 15-man squad by position, max 3 per club, valid formation, budget with selling prices,
free transfers banked up to `max_ft` (kept through Wildcard / Free Hit weeks), at most one chip per week,
Wildcard (unlimited free transfers), Free Hit (one-week squad, reverts), Bench Boost, Triple Captain.

How it stays fast (a six-week plan in seconds on one CPU):
- s and c are continuous. Once the squads are whole, choosing the XI and the captain is a network flow, whose
  optimum is whole too; the published XI is recomputed exactly by `_best_xi` in any case.
- Free transfers use one inequality, ft[t+1] <= ft[t] - n[t] + 1 + hits[t], instead of a big-M switch. It is exact
  unless a hit is paid for nothing to bank an extra free transfer, which FPL does not allow: every plan is checked
  against the real rule, and in that rare case the exact switch is added and the model solved again.
- The MIP starts from a good plan. The LP relaxation (an upper bound on any plan) is almost whole: keeping every
  squad choice it made whole leaves a small MIP (RENS) whose optimum is usually within 1% of the bound. Within
  `gap` of it, that is already a proof and the full MIP is skipped. Otherwise one branch on the fractional choice
  that moves the most money (keep or sell a premium player) gives two more RENS plans and a tighter bound, and the
  full MIP starts from the best plan, so even a solve cut short by `time_limit` returns a good plan.
Each result reports `proven_gap`: how far its value can be, at most, below the best possible plan.
"""
from __future__ import annotations

import math
import time
from itertools import product

import pulp

POSITIONS = ("GKP", "DEF", "MID", "FWD")
POOL = {"GKP": 6, "DEF": 18, "MID": 22, "FWD": 12}
DEFAULT_RULES = {
    "squad_size": 15, "xi": 11, "club_limit": 3, "budget": 100.0, "max_extra_ft": 4,
    "positions": {"GKP": {"squad": 2, "min": 1, "max": 1}, "DEF": {"squad": 5, "min": 3, "max": 5},
                  "MID": {"squad": 5, "min": 2, "max": 5}, "FWD": {"squad": 3, "min": 1, "max": 3}},
}
_OK = (pulp.LpSolutionOptimal, pulp.LpSolutionIntegerFeasible)


class _HiGHS(pulp.HiGHS):
    """PuLP's HiGHS bindings, optionally given a feasible plan to start from (a MIP start)."""

    def __init__(self, start: dict | None = None, **kw):
        super().__init__(**kw)
        self.start = start

    def callSolver(self, lp):  # noqa: N802 - PuLP's method name
        if self.start:
            import highspy

            sol = highspy.HighsSolution()
            sol.col_value = [float(self.start.get(v.name) or 0.0) for v in lp.variables()]
            lp.solverModel.setSolution(sol)
        lp.solverModel.run()


def _highs(time_limit: float, gap: float | None = None, start: dict | None = None):
    try:
        s = _HiGHS(start, msg=False, timeLimit=max(0.5, time_limit), gapRel=gap)
        return s if s.available() else None
    except Exception:  # noqa: BLE001 - HiGHS bindings missing or broken: the caller falls back to CBC
        return None


def pool(players: list[dict], weights: list[float], keep: set[int], sizes: dict | None = None) -> list[dict]:
    """Keep the players that can matter: best by (discounted) projected points, cheapest enablers, `keep`."""
    sizes = sizes or POOL
    out = {p["id"]: p for p in players if p["id"] in keep}
    for pos, n in sizes.items():
        ps = [p for p in players if p["pos"] == pos]
        score = {p["id"]: sum(w * x for w, x in zip(weights, p["xp"])) for p in ps}
        picks = sorted(ps, key=lambda p: -score[p["id"]])[:n]
        # value picks (points per million) and the best in each single week (doubles, one-off fixtures)
        picks += sorted(ps, key=lambda p: -score[p["id"]] / max(p["price"], 3.5))[: max(3, n // 4)]
        for k in range(len(weights)):
            picks += sorted(ps, key=lambda p: -p["xp"][k])[: max(2, n // 6)]
        lo = min((p["price"] for p in ps), default=0)
        picks += sorted([p for p in ps if p["price"] <= lo + 0.5], key=lambda p: -score[p["id"]])[:2]
        for p in picks:
            out[p["id"]] = p
    return list(out.values())


def _best_xi(squad: list[int], k: int, by: dict, rules: dict, bench_w) -> list[int]:
    """Best valid XI of a squad in week k: what starting adds over sitting on the bench, summed, is maximal.
    The captain (most projected points) starts in every formation, so he does not change the choice."""
    lim = rules["positions"]
    gain = {p: by[p]["xp"][k] * (1 - bench_w(p)) for p in squad}
    ranked = {pos: sorted((p for p in squad if by[p]["pos"] == pos), key=lambda p: (-gain[p], p)) for pos in lim}
    best, xi = None, []
    for counts in product(*(range(v["min"], v["max"] + 1) for v in lim.values())):
        if sum(counts) != rules["xi"] or any(n > len(ranked[pos]) for pos, n in zip(lim, counts)):
            continue
        pick = [p for pos, n in zip(lim, counts) for p in ranked[pos][:n]]
        v = sum(gain[p] for p in pick)
        if best is None or v > best + 1e-9:
            best, xi = v, pick
    return xi


def _rens(m: pulp.LpProblem, ints: list, picks: list, gap: float, deadline: float):
    """LP relaxation (an upper bound on every plan), then the best plan that keeps each squad choice the LP made
    whole: a small MIP, as the relaxation is nearly whole. Returns (bound, plan, value, lp): the bound (-inf when
    no plan exists, None if unknown), the plan's variable values and value (None if none found), and the LP values
    of `picks` by name."""
    for v in ints:
        v.cat = pulp.LpContinuous
    try:
        m.solve(_highs(deadline - time.time()))
    finally:
        for v in ints:
            v.cat = pulp.LpInteger
    if m.status == pulp.LpStatusInfeasible:
        return -math.inf, None, None, {}
    if m.status != pulp.LpStatusOptimal:
        return None, None, None, {}
    bound = pulp.value(m.objective)
    lp = {v.name: v.value() or 0.0 for v in picks}
    fixed = []
    for v in picks:
        val = lp[v.name]
        if val < 1e-6 or val > 1 - 1e-6:
            fixed.append((v, v.lowBound, v.upBound))
            v.lowBound = v.upBound = int(round(val))
    try:
        left = deadline - time.time()
        m.solve(_highs(min(3.0, max(0.5, 0.4 * left)), gap))
    finally:
        for v, lo, hi in fixed:
            v.lowBound, v.upBound = lo, hi
    if m.sol_status not in _OK:
        return bound, None, None, lp
    return bound, {v.name: v.value() for v in m.variables()}, pulp.value(m.objective), lp


def solve(players: list[dict], gws: list[int], *, squad: list[int] | None = None, bank: float = 0.0,
          ft: int = 1, sell: dict | None = None, chips: dict | None = None, rules: dict | None = None,
          decay: float = 0.9, bench_weight: float = 0.1, hit_cost: int = 4, max_hits: int = 2,
          ft_value: float = 1.0, locked: list[int] | None = None, banned: list[int] | None = None,
          max_transfers: int | None = None, time_limit: float = 12.0, prune: bool = True,
          pool_sizes: dict | None = None, gap: float = 0.005) -> dict:
    """
    players : [{id, pos, team, price, xp: [one value per gw in `gws`], name?}]
    squad   : current 15 player ids (None = build a fresh squad from `rules.budget`, e.g. Wildcard / Free Hit XI)
    sell    : {id: selling price} for the current squad (defaults to current price)
    chips   : {"wildcard": gw, "freehit": gw, "bboost": gw, "3xc": gw} chips fixed to a gameweek
              (where to play a chip is answered by `chip_report`, which is far cheaper than a MIP choice)
    time_limit : seconds for the whole call; gap : relative optimality gap at which the search stops
    """
    t0 = time.time()
    deadline = t0 + time_limit
    R = {**DEFAULT_RULES, **(rules or {})}
    chips = {k: v for k, v in (chips or {}).items() if v is not None and v != "auto"}
    sell = {int(k): float(v) for k, v in (sell or {}).items()}
    H = len(gws)
    T = range(H)
    w = [decay ** t for t in T]
    fresh = not squad
    squad = [int(p) for p in (squad or [])]
    locked, banned = set(locked or []), set(banned or [])
    if prune:
        players = pool(players, w, set(squad) | locked, pool_sizes)
    players = [p for p in players if p["id"] not in banned or p["id"] in squad]
    P = [p["id"] for p in players]
    by = {p["id"]: p for p in players}
    price = {p: float(by[p]["price"]) for p in P}
    sellv = {p: sell.get(p, price[p]) for p in P}
    x0 = {p: int(p in squad) for p in P}
    budget0 = float(R["budget"]) if fresh else float(bank)
    max_ft = 1 + int(R.get("max_extra_ft", 4))
    ft0 = max(1, min(int(ft), max_ft))
    wc_t = gws.index(chips["wildcard"]) if chips.get("wildcard") in gws else None
    fh_t = gws.index(chips["freehit"]) if chips.get("freehit") in gws else None
    if fresh:
        wc_t = 0 if fh_t != 0 else wc_t

    m = pulp.LpProblem("fpl", pulp.LpMaximize)
    B = pulp.LpBinary

    def V(name, lo=None, hi=None, cat=pulp.LpContinuous):
        if cat == B:
            lo, hi = 0, 1
        return m.add_variable(name, lo, hi, cat=cat) if hasattr(m, "add_variable") else pulp.LpVariable(name, lo, hi, cat=cat)

    x = {(p, t): V(f"x_{p}_{t}", cat=B) for p in P for t in T}
    i = {(p, t): V(f"i_{p}_{t}", cat=B) for p in P for t in T}
    o = {(p, t): V(f"o_{p}_{t}", cat=B) for p in P for t in T}
    y = {(p, fh_t): V(f"y_{p}", cat=B) for p in P} if fh_t is not None else {}
    z = {(p, t): (y[(p, t)] if t == fh_t else x[(p, t)]) for p in P for t in T}
    s = {(p, t): V(f"s_{p}_{t}", 0, 1) for p in P for t in T}  # continuous: see the module docstring
    c = {(p, t): V(f"c_{p}_{t}", 0, 1) for p in P for t in T}
    hits = {t: V(f"h_{t}", 0, max_hits, cat=pulp.LpInteger) for t in T}
    ftv = {t: V(f"ft_{t}", 0, max_ft, cat=pulp.LpInteger) for t in range(H + 1)}
    bank_v = {t: V(f"bank_{t}", 0) for t in T}
    n = {t: pulp.lpSum(i[(p, t)] for p in P) for t in T}

    bb = {t: int(chips.get("bboost") == gws[t]) for t in T}
    tc = {t: int(chips.get("3xc") == gws[t]) for t in T}
    for t in T:
        if bb[t] + tc[t] + int(t == wc_t and not fresh) + int(t == fh_t) > 1:
            return {"status": "invalid", "error": f"two chips in GW{gws[t]}", "seconds": 0}
    bbx = {(p, t): V(f"bbx_{p}_{t}", 0, 1) for p in P for t in T if bb[t]}
    tcx = {(p, t): V(f"tcx_{p}_{t}", 0, 1) for p in P for t in T if tc[t]}
    paid = [t for t in T if t not in (wc_t, fh_t)]  # weeks where transfers count against free transfers

    m += ftv[0] == ft0
    for t in T:
        prev = (lambda p: x0[p]) if t == 0 else (lambda p, t=t: x[(p, t - 1)])
        bank_prev = budget0 if t == 0 else bank_v[t - 1]
        for p in P:
            m += x[(p, t)] == prev(p) + i[(p, t)] - o[(p, t)]
            m += o[(p, t)] <= prev(p)  # only owned players can be sold, only others bought (tighter relaxation)
            m += i[(p, t)] <= 1 - prev(p)
            if t == fh_t:
                m += i[(p, t)] == 0
                m += o[(p, t)] == 0
            if p in locked:
                m += x[(p, t)] == 1
            if p in banned:
                m += i[(p, t)] == 0
        if fresh and t == 0:
            for p in P:
                m += o[(p, t)] == 0
        m += bank_v[t] == bank_prev + pulp.lpSum(sellv[p] * o[(p, t)] - price[p] * i[(p, t)] for p in P)
        # transfers and free transfers (exact unless a hit buys a free transfer: checked after the solve)
        if t in paid:
            m += hits[t] >= n[t] - ftv[t]
            m += ftv[t + 1] <= ftv[t] - n[t] + 1 + hits[t]
            if max_transfers is not None:
                m += n[t] <= max_transfers
        else:
            m += hits[t] == 0
            m += ftv[t + 1] <= ftv[t]  # banked transfers are kept through Wildcard / Free Hit
        # squad validity (carried squad, and the Free Hit squad in that week)
        squads = [(lambda p, t=t: x[(p, t)])] + ([lambda p, t=t: y[(p, t)]] if t == fh_t else [])
        for sq in squads:
            m += pulp.lpSum(sq(p) for p in P) == R["squad_size"]
            for pos, lim in R["positions"].items():
                m += pulp.lpSum(sq(p) for p in P if by[p]["pos"] == pos) == lim["squad"]
            for team in {by[p]["team"] for p in P}:
                m += pulp.lpSum(sq(p) for p in P if by[p]["team"] == team) <= R["club_limit"]
        if t == fh_t:
            m += pulp.lpSum(price[p] * y[(p, t)] for p in P) <= bank_prev + pulp.lpSum(
                sellv[p] * (x0[p] if t == 0 else x[(p, t - 1)]) for p in P)
        # starting XI and captain
        m += pulp.lpSum(s[(p, t)] for p in P) == R["xi"]
        m += pulp.lpSum(c[(p, t)] for p in P) == 1
        for pos, lim in R["positions"].items():
            k = pulp.lpSum(s[(p, t)] for p in P if by[p]["pos"] == pos)
            m += k >= lim["min"]
            m += k <= lim["max"]
        for p in P:
            m += s[(p, t)] <= z[(p, t)]
            m += c[(p, t)] <= s[(p, t)]
            if bb[t]:
                m += bbx[(p, t)] <= z[(p, t)] - s[(p, t)]
            if tc[t]:
                m += tcx[(p, t)] <= c[(p, t)]

    def bw(p):
        return 0.02 if by[p]["pos"] == "GKP" else bench_weight

    obj = []
    for t in T:
        for p in P:
            v = float(by[p]["xp"][t])
            obj.append(w[t] * v * (s[(p, t)] + c[(p, t)] + bw(p) * (z[(p, t)] - s[(p, t)])))
            if bb[t]:
                obj.append(w[t] * v * (1 - bw(p)) * bbx[(p, t)])
            if tc[t]:
                obj.append(w[t] * v * tcx[(p, t)])
        obj.append(-w[t] * hit_cost * hits[t])
    m += pulp.lpSum(obj) + ft_value * ftv[H]

    ints = list(x.values()) + list(i.values()) + list(o.values()) + list(y.values()) + list(hits.values()) + list(ftv.values())
    picks = list(x.values()) + list(y.values())

    def run(until: float):
        """Best plan by `until`: (upper bound or None, 'optimal' / 'time_limit' / None if no plan)."""
        bound, start = None, None
        if _highs(1.0) is not None:
            bound, start, best, lp = _rens(m, ints, picks, gap, until)
            if start is not None and bound is not None and bound - best <= gap * abs(bound):
                return bound, "optimal"  # the RENS plan is within `gap` of the LP bound: nothing left to prove
            frac = [(price[p] * min(lp[v.name], 1 - lp[v.name]), -t, p) for (p, t), v in x.items()
                    if 1e-6 < lp.get(v.name, 0.0) < 1 - 1e-6]
            if start is not None and bound is not None and frac and until - time.time() > 3.0:
                # Branch once on the fractional choice that moves the most money (typically: keep or sell a
                # premium player). Each side gets its own bound and RENS plan: the larger bound is the new bound.
                _, nt, p = max(frac)
                var, sides = x[(p, -nt)], []
                for side in (0, 1):
                    var.lowBound = var.upBound = side
                    try:
                        b, plan_, val_, _ = _rens(m, ints, picks, gap, until)
                    finally:
                        var.lowBound, var.upBound = 0, 1
                    sides.append(b)
                    if plan_ is not None and val_ > best:
                        best, start = val_, plan_
                if all(b is not None for b in sides):
                    bound = min(bound, max(sides))
                for v in m.variables():
                    v.varValue = start.get(v.name)
                if bound - best <= gap * abs(bound):
                    return bound, "optimal"
        solver = _highs(until - time.time(), gap, start) or pulp.PULP_CBC_CMD(
            msg=False, timeLimit=max(1.0, until - time.time()), gapRel=gap)
        m.solve(solver)
        if m.sol_status in _OK:
            if isinstance(solver, _HiGHS):
                dual = -solver_bound(m)
                if math.isfinite(dual):
                    bound = dual if bound is None else min(bound, dual)
            return bound, "optimal" if m.sol_status == pulp.LpSolutionOptimal else "time_limit"
        if start is not None:  # the full solve found nothing better in time: keep the RENS plan
            for v in m.variables():
                v.varValue = start.get(v.name)
            return bound, "time_limit"
        return bound, None

    def solver_bound(model) -> float:
        try:
            return float(model.solverModel.getInfo().mip_dual_bound)
        except Exception:  # noqa: BLE001 - no MIP information (e.g. presolve solved it): no extra bound
            return -math.inf

    def read() -> tuple[list[dict], float, bool]:
        """The plan in the current solution, its exact value (the model objective, with hits and free
        transfers recounted by FPL's rule) and whether it obeys that rule within `max_hits`."""
        val = lambda v: (v if isinstance(v, (int, float)) else (v.value() or 0))  # noqa: E731
        plan, value, ok, ftk = [], 0.0, True, ft0
        last = sorted(squad)
        for t in T:
            zs = sorted(p for p in P if val(z[(p, t)]) > 0.5)
            carried = sorted(p for p in P if val(x[(p, t)]) > 0.5)
            ins = [] if fresh and t == 0 else sorted(set(carried) - set(last))
            outs = [] if fresh and t == 0 else sorted(set(last) - set(carried))
            last = carried
            if t in paid:
                h = max(0, len(ins) - ftk)
                ok = ok and h <= max_hits
                nxt = min(max_ft, max(ftk - len(ins), 0) + 1)
            else:
                h, nxt = 0, ftk
            xi = _best_xi(zs, t, by, R, bw)
            cap = max(xi, key=lambda p: (by[p]["xp"][t], -p))
            vice = max((p for p in xi if p != cap), key=lambda p: (by[p]["xp"][t], -p))
            bench_gk = [p for p in zs if p not in xi and by[p]["pos"] == "GKP"]
            bench = bench_gk + sorted([p for p in zs if p not in xi and by[p]["pos"] != "GKP"],
                                      key=lambda p: (-by[p]["xp"][t], p))
            chip = ("wildcard" if t == wc_t and not fresh else "freehit" if t == fh_t
                    else "bboost" if bb[t] else "3xc" if tc[t] else None)
            xp = lambda p: by[p]["xp"][t]  # noqa: E731
            pts = sum(xp(p) for p in xi) + xp(cap) * (2 if chip == "3xc" else 1)
            if chip == "bboost":
                pts += sum(xp(p) for p in bench)
            model_pts = sum(xp(p) for p in xi) + xp(cap) * (2 if chip == "3xc" else 1) + sum(
                xp(p) * (1.0 if chip == "bboost" else bw(p)) for p in bench)
            value += w[t] * (model_pts - hit_cost * h)
            plan.append({
                "gw": gws[t], "chip": chip, "in": ins, "out": outs, "transfers": len(ins), "hits": h, "ft": ftk,
                "bank": round(val(bank_v[t]), 1), "squad": zs, "xi": xi, "bench": bench, "captain": cap,
                "vice": vice, "xp": round(pts, 2), "value": round(sum(price[p] for p in zs), 1),
            })
            ftk = nxt
        return plan, value + ft_value * ftk, ok

    bound, status = run(deadline)
    if status is None:
        return {"status": pulp.LpStatus[m.status], "seconds": round(time.time() - t0, 2)}
    plan, value, ok = read()
    if not ok:
        # the plan paid a hit to bank a free transfer: add FPL's exact switch (a hit resets free transfers to 1)
        for t in paid:
            hb = V(f"hb_{t}", cat=B)
            ints.append(hb)  # relaxed with the others in the LP step
            m += hits[t] <= max_hits * hb
            m += ftv[t + 1] <= 1 + max_ft * (1 - hb)
        b2, status = run(max(deadline, time.time() + 5.0))
        if status is None:
            return {"status": pulp.LpStatus[m.status], "seconds": round(time.time() - t0, 2)}
        bound = b2 if bound is None or b2 is None else min(bound, b2)
        plan, value, ok = read()
        if not ok:  # cannot happen with the exact switch; refuse rather than publish an illegal plan
            return {"status": "invalid", "error": "free transfer rule broken", "seconds": round(time.time() - t0, 2)}
    proven = None if bound is None else max(0.0, (bound - value) / max(abs(bound), 1e-9))
    if proven is not None and proven <= gap + 1e-9:
        status = "optimal"
    total_raw = sum(g["xp"] - hit_cost * g["hits"] for g in plan)
    return {"status": status, "gap": gap, "proven_gap": None if proven is None else round(proven, 4),
            "gws": gws, "plan": plan, "total_xp": round(total_raw, 2), "hits": sum(g["hits"] for g in plan),
            "objective": round(value, 2), "pool": len(P), "seconds": round(time.time() - t0, 2)}


def free_hit(players: list[dict], gws: list[int], gw: int, budget: float = 100.0, rules: dict | None = None,
             banned: list[int] | None = None) -> dict:
    """Best 15 for one gameweek from scratch (no carry-over), e.g. the Free Hit XI."""
    k = gws.index(gw)
    one = [{**p, "xp": [p["xp"][k]]} for p in players]
    return solve(one, [gw], rules={**(rules or {}), "budget": budget}, bench_weight=0.05, ft_value=0, banned=banned)


def chip_report(players: list[dict], gws: list[int], base: dict, *, bank: float, available: set[str],
                rules: dict | None = None, decay: float = 0.9, sell: dict | None = None,
                time_limit: float = 12.0) -> dict:
    """Value of each available chip in each week of the horizon, measured against the base plan.

    bboost  : projected bench points of the planned squad that week
    3xc     : projected points of the planned captain that week
    freehit : best one-week squad (budget = squad selling value + bank) minus the planned XI
    wildcard: fresh squad over the whole horizon from now minus the base plan (decayed points), solved within
              `time_limit` seconds (a Free Hit XI is a one-week problem: a fraction of a second)
    """
    by = {p["id"]: p for p in players}
    sell = {int(k): float(v) for k, v in (sell or {}).items()}
    out: dict = {}
    plan = base["plan"]
    if "bboost" in available:
        gains = [{"gw": g["gw"], "gain": round(sum(by[p]["xp"][k] for p in g["bench"]), 2)} for k, g in enumerate(plan)]
        out["bboost"] = {"by_gw": gains, "best": max(gains, key=lambda r: r["gain"])}
    if "3xc" in available:
        gains = [{"gw": g["gw"], "gain": round(by[g["captain"]]["xp"][k], 2), "player": g["captain"]} for k, g in enumerate(plan)]
        out["3xc"] = {"by_gw": gains, "best": max(gains, key=lambda r: r["gain"])}
    if "freehit" in available:
        gains = []
        for k, g in enumerate(plan):
            prev = plan[k - 1] if k else None
            squad = prev["squad"] if prev else g["squad"]
            money = (prev["bank"] if prev else bank) + sum(sell.get(p, by[p]["price"]) for p in squad if p in by)
            fh = free_hit(players, gws, g["gw"], budget=round(money, 1), rules=rules)
            if fh.get("plan"):
                gains.append({"gw": g["gw"], "gain": round(fh["plan"][0]["xp"] - g["xp"], 2), "xi": fh["plan"][0]["xi"],
                              "squad": fh["plan"][0]["squad"], "captain": fh["plan"][0]["captain"], "xp": fh["plan"][0]["xp"]})
        if gains:
            out["freehit"] = {"by_gw": gains, "best": max(gains, key=lambda r: r["gain"])}
    if "wildcard" in available and plan:
        money = bank + sum(sell.get(p, by[p]["price"]) for p in plan[0]["squad"] if p in by)
        wc = solve(players, gws, rules={**(rules or {}), "budget": round(money, 1)}, decay=decay, time_limit=time_limit)
        if wc.get("plan"):
            w = [decay ** k for k in range(len(gws))]
            base_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, plan))
            wc_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, wc["plan"]))
            out["wildcard"] = {"now_gain": round(wc_d - base_d, 2), "plan": wc}
    return out
