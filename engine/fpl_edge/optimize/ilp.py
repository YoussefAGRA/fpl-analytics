"""Multi-gameweek squad optimiser (integer linear programme, PuLP + HiGHS).

Self-contained on purpose (stdlib + pulp only): the web API runs a synced copy of this file.

Decisions per gameweek t of the horizon
    x[p,t]   player p in the squad that carries over          i[p,t] / o[p,t]  bought / sold before t
    y[p,t]   Free Hit squad (only in a Free Hit week)          s[p,t] starts, c[p,t] captain
    hits[t]  paid transfers (-4 each)                          ft[t]  free transfers available
Rules modelled: 15-man squad by position, max 3 per club, valid formation, budget with selling prices,
free transfers banked up to `max_ft` (kept through Wildcard / Free Hit weeks), at most one chip per week,
Wildcard (unlimited free transfers), Free Hit (one-week squad, reverts), Bench Boost, Triple Captain.
User settings: players kept (`locked`: never sold, bought at once if not owned; a Free Hit squad may leave them
out for its week), players excluded (`banned`: never bought, and one already owned is sold in the first week that
allows transfers), money left in the bank at the end (`min_bank`), hits per week (`max_hits`) and over the whole
plan (`max_total_hits`), and `risk`: the plan maximises expected points + risk x the simulated standard deviation
of each player's points (`sd`, one per week): negative prefers steady scorers, positive more upside. The points it
reports stay expected points.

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


def pool(players: list[dict], weights: list[float], keep: set[int], sizes: dict | None = None,
         key: str = "xp") -> list[dict]:
    """Keep the players that can matter: best by (discounted) projected points, cheapest enablers, `keep`."""
    sizes = sizes or POOL
    out = {p["id"]: p for p in players if p["id"] in keep}
    for pos, n in sizes.items():
        ps = [p for p in players if p["pos"] == pos]
        score = {p["id"]: sum(w * x for w, x in zip(weights, p[key])) for p in ps}
        picks = sorted(ps, key=lambda p: -score[p["id"]])[:n]
        # value picks (points per million) and the best in each single week (doubles, one-off fixtures)
        picks += sorted(ps, key=lambda p: -score[p["id"]] / max(p["price"], 3.5))[: max(3, n // 4)]
        for k in range(len(weights)):
            picks += sorted(ps, key=lambda p: -p[key][k])[: max(2, n // 6)]
        lo = min((p["price"] for p in ps), default=0)
        picks += sorted([p for p in ps if p["price"] <= lo + 0.5], key=lambda p: -score[p["id"]])[:2]
        for p in picks:
            out[p["id"]] = p
    return list(out.values())


def _best_xi(squad: list[int], k: int, by: dict, rules: dict, bench_w, key: str = "xp") -> list[int]:
    """Best valid XI of a squad in week k: what starting adds over sitting on the bench, summed, is maximal.
    The captain (most projected points) starts in every formation, so he does not change the choice."""
    lim = rules["positions"]
    gain = {p: by[p][key][k] * (1 - bench_w(p)) for p in squad}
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
          pool_sizes: dict | None = None, gap: float = 0.005, min_bank: float = 0.0,
          max_total_hits: int | None = None, risk: float = 0.0) -> dict:
    """
    players : [{id, pos, team, price, xp: [one value per gw in `gws`], name?}]
    squad   : current 15 player ids (None = build a fresh squad from `rules.budget`, e.g. Wildcard / Free Hit XI)
    sell    : {id: selling price} for the current squad (defaults to current price)
    chips   : {"wildcard": gw, "freehit": gw, "bboost": gw, "3xc": gw} chips fixed to a gameweek, or a list of
              gameweeks for a chip played twice in the window (one per half season); where to play them is answered
              by `chip_report` / `chip_plan`, far cheaper than a MIP choice
    time_limit : seconds for the whole call; gap : relative optimality gap at which the search stops
    min_bank : money left in the bank after the last week;  max_total_hits : hits over the whole plan
    risk    : weight of each player's `sd` (standard deviation of his points, one per week) in what is maximised
    Returns status "invalid" (with `error`) for contradictory settings, "infeasible" when no squad meets them.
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
    locked, banned = {int(p) for p in locked or []}, {int(p) for p in banned or []}

    def invalid(error: str) -> dict:
        return {"status": "invalid", "error": error, "seconds": round(time.time() - t0, 2)}

    if locked & banned:
        return invalid(f"players both kept and excluded: {sorted(locked & banned)}")
    key = "xp"
    if risk:
        if any(not p.get("sd") or len(p["sd"]) < H for p in players):
            return invalid("the risk setting needs the spread (sd) of every projection")
        key = "score"
        players = [{**p, "score": [x + risk * d for x, d in zip(p["xp"], p["sd"])]} for p in players]
    if prune:
        players = pool(players, w, set(squad) | locked, pool_sizes, key=key)
    players = [p for p in players if p["id"] not in banned or p["id"] in squad]
    P = [p["id"] for p in players]
    if locked - set(P):
        return invalid(f"players to keep are not in the player list: {sorted(locked - set(P))}")
    by = {p["id"]: p for p in players}
    price = {p: float(by[p]["price"]) for p in P}
    sellv = {p: sell.get(p, price[p]) for p in P}
    x0 = {p: int(p in squad) for p in P}
    budget0 = float(R["budget"]) if fresh else float(bank)
    max_ft = 1 + int(R.get("max_extra_ft", 4))
    ft0 = max(0, min(int(ft), max_ft))  # the manager may have used every free transfer already
    def weeks(name: str) -> set[int]:
        v = chips.get(name)
        return {gws.index(g) for g in ([v] if isinstance(v, int) else list(v or [])) if g in gws}

    wc_ts, fh_ts, bb_ts, tc_ts = weeks("wildcard"), weeks("freehit"), weeks("bboost"), weeks("3xc")
    if fresh and 0 not in fh_ts:
        wc_ts = wc_ts | {0}  # a squad built from nothing: the first week is free, like a Wildcard
    if any(t + 1 in fh_ts and gws[t + 1] == gws[t] + 1 for t in fh_ts):
        return invalid("two Free Hits in consecutive gameweeks (FPL does not allow it)")

    m = pulp.LpProblem("fpl", pulp.LpMaximize)
    B = pulp.LpBinary

    def V(name, lo=None, hi=None, cat=pulp.LpContinuous):
        if cat == B:
            lo, hi = 0, 1
        return m.add_variable(name, lo, hi, cat=cat) if hasattr(m, "add_variable") else pulp.LpVariable(name, lo, hi, cat=cat)

    x = {(p, t): V(f"x_{p}_{t}", cat=B) for p in P for t in T}
    i = {(p, t): V(f"i_{p}_{t}", cat=B) for p in P for t in T}
    o = {(p, t): V(f"o_{p}_{t}", cat=B) for p in P for t in T}
    y = {(p, t): V(f"y_{p}_{t}", cat=B) for p in P for t in sorted(fh_ts)}
    z = {(p, t): (y[(p, t)] if t in fh_ts else x[(p, t)]) for p in P for t in T}
    s = {(p, t): V(f"s_{p}_{t}", 0, 1) for p in P for t in T}  # continuous: see the module docstring
    c = {(p, t): V(f"c_{p}_{t}", 0, 1) for p in P for t in T}
    week_hits = max_hits if max_total_hits is None else min(max_hits, max_total_hits)
    hits = {t: V(f"h_{t}", 0, week_hits, cat=pulp.LpInteger) for t in T}
    ftv = {t: V(f"ft_{t}", 0, max_ft, cat=pulp.LpInteger) for t in range(H + 1)}
    bank_v = {t: V(f"bank_{t}", 0) for t in T}
    n = {t: pulp.lpSum(i[(p, t)] for p in P) for t in T}

    bb = {t: int(t in bb_ts) for t in T}
    tc = {t: int(t in tc_ts) for t in T}
    played_wc = {t for t in wc_ts if not (fresh and t == 0)}
    for t in T:
        if bb[t] + tc[t] + int(t in played_wc) + int(t in fh_ts) > 1:
            return invalid(f"two chips in GW{gws[t]}")
    bbx = {(p, t): V(f"bbx_{p}_{t}", 0, 1) for p in P for t in T if bb[t]}
    tcx = {(p, t): V(f"tcx_{p}_{t}", 0, 1) for p in P for t in T if tc[t]}
    paid = [t for t in T if t not in wc_ts | fh_ts]  # weeks where transfers count against free transfers

    m += ftv[0] == ft0
    if max_total_hits is not None:
        m += pulp.lpSum(hits.values()) <= max_total_hits
    if min_bank > 0:
        m += bank_v[H - 1] >= min_bank
    # an excluded player already owned leaves in the first week that allows transfers (and stays out)
    first_sale = next((t for t in T if t not in fh_ts), None)
    for p in banned & set(squad) & set(P):
        for t in T:
            if first_sale is not None and t >= first_sale:
                m += x[(p, t)] == 0
        for t in fh_ts:
            m += y[(p, t)] == 0
    for t in T:
        prev = (lambda p: x0[p]) if t == 0 else (lambda p, t=t: x[(p, t - 1)])
        bank_prev = budget0 if t == 0 else bank_v[t - 1]
        for p in P:
            m += x[(p, t)] == prev(p) + i[(p, t)] - o[(p, t)]
            m += o[(p, t)] <= prev(p)  # only owned players can be sold, only others bought (tighter relaxation)
            m += i[(p, t)] <= 1 - prev(p)
            if t in fh_ts:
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
        squads = [(lambda p, t=t: x[(p, t)])] + ([lambda p, t=t: y[(p, t)]] if t in fh_ts else [])
        for sq in squads:
            m += pulp.lpSum(sq(p) for p in P) == R["squad_size"]
            for pos, lim in R["positions"].items():
                m += pulp.lpSum(sq(p) for p in P if by[p]["pos"] == pos) == lim["squad"]
            for team in {by[p]["team"] for p in P}:
                m += pulp.lpSum(sq(p) for p in P if by[p]["team"] == team) <= R["club_limit"]
        if t in fh_ts:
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
            v = float(by[p][key][t])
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
            if bound == -math.inf:
                return bound, None  # the relaxation has no solution: no plan meets the settings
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
        plan, value, ok, ftk, hits_so_far = [], 0.0, True, ft0, 0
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
                hits_so_far += h
                nxt = min(max_ft, max(ftk - len(ins), 0) + 1)
            else:
                h, nxt = 0, ftk
            xi = _best_xi(zs, t, by, R, bw, key)
            cap = max(xi, key=lambda p: (by[p][key][t], -p))
            vice = max((p for p in xi if p != cap), key=lambda p: (by[p][key][t], -p))
            bench_gk = [p for p in zs if p not in xi and by[p]["pos"] == "GKP"]
            bench = bench_gk + sorted([p for p in zs if p not in xi and by[p]["pos"] != "GKP"],
                                      key=lambda p: (-by[p][key][t], p))
            chip = ("wildcard" if t in played_wc else "freehit" if t in fh_ts
                    else "bboost" if bb[t] else "3xc" if tc[t] else None)
            xp = lambda p: by[p]["xp"][t]  # noqa: E731
            pts = sum(xp(p) for p in xi) + xp(cap) * (2 if chip == "3xc" else 1)
            if chip == "bboost":
                pts += sum(xp(p) for p in bench)
            sc = lambda p: by[p][key][t]  # noqa: E731 - what the model maximises (expected points + risk x sd)
            model_pts = sum(sc(p) for p in xi) + sc(cap) * (2 if chip == "3xc" else 1) + sum(
                sc(p) * (1.0 if chip == "bboost" else bw(p)) for p in bench)
            value += w[t] * (model_pts - hit_cost * h)
            plan.append({
                "gw": gws[t], "chip": chip, "in": ins, "out": outs, "transfers": len(ins), "hits": h, "ft": ftk,
                "bank": round(val(bank_v[t]), 1), "squad": zs, "xi": xi, "bench": bench, "captain": cap,
                "vice": vice, "xp": round(pts, 2), "value": round(sum(price[p] for p in zs), 1),
            })
            ftk = nxt
        if max_total_hits is not None:
            ok = ok and hits_so_far <= max_total_hits
        return plan, value + ft_value * ftk, ok

    bound, status = run(deadline)
    if status is None:
        return {"status": "infeasible" if bound == -math.inf or m.status == pulp.LpStatusInfeasible
                else pulp.LpStatus[m.status], "seconds": round(time.time() - t0, 2)}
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
            "objective": round(value, 2), "risk": risk, "pool": len(P), "seconds": round(time.time() - t0, 2)}


def free_hit(players: list[dict], gws: list[int], gw: int, budget: float = 100.0, rules: dict | None = None,
             banned: list[int] | None = None, risk: float = 0.0) -> dict:
    """Best 15 for one gameweek from scratch (no carry-over), e.g. the Free Hit XI."""
    k = gws.index(gw)
    one = [{**p, "xp": [p["xp"][k]], **({"sd": [p["sd"][k]]} if p.get("sd") else {})} for p in players]
    return solve(one, [gw], rules={**(rules or {}), "budget": budget}, bench_weight=0.05, ft_value=0, banned=banned,
                 risk=risk)


def chip_report(players: list[dict], gws: list[int], base: dict, *, bank: float, available: set[str],
                rules: dict | None = None, decay: float = 0.9, sell: dict | None = None,
                time_limit: float = 12.0, settings: dict | None = None) -> dict:
    """Value of each available chip in each week of the horizon, measured against the base plan.

    bboost  : projected bench points of the planned squad that week
    3xc     : projected points of the planned captain that week
    freehit : best one-week squad (budget = squad selling value + bank) minus the planned XI
    wildcard: fresh squad over the whole horizon from now minus the base plan (decayed points), solved within
              `time_limit` seconds (a Free Hit XI is a one-week problem: a fraction of a second)
    settings: the user's settings of the base plan (locked, banned, min_bank, max_hits, max_total_hits, risk), applied
              to the Wildcard plan too; the Free Hit squad uses banned and risk (it lasts one week)
    """
    settings = dict(settings or {})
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
            fh = free_hit(players, gws, g["gw"], budget=round(money, 1), rules=rules,
                          banned=settings.get("banned"), risk=settings.get("risk", 0.0))
            if fh.get("plan"):
                gains.append({"gw": g["gw"], "gain": round(fh["plan"][0]["xp"] - g["xp"], 2), "xi": fh["plan"][0]["xi"],
                              "squad": fh["plan"][0]["squad"], "captain": fh["plan"][0]["captain"], "xp": fh["plan"][0]["xp"]})
        if gains:
            out["freehit"] = {"by_gw": gains, "best": max(gains, key=lambda r: r["gain"])}
    if "wildcard" in available and plan:
        money = bank + sum(sell.get(p, by[p]["price"]) for p in plan[0]["squad"] if p in by)
        wc = solve(players, gws, rules={**(rules or {}), "budget": round(money, 1)}, decay=decay, time_limit=time_limit,
                   **settings)
        if wc.get("plan"):
            w = [decay ** k for k in range(len(gws))]
            base_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, plan))
            wc_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, wc["plan"]))
            out["wildcard"] = {"now_gain": round(wc_d - base_d, 2), "plan": wc}
    return out


CHIPS = ("wildcard", "freehit", "bboost", "3xc")


def chip_plan(players: list[dict], gws: list[int], base: dict, *, squad: list[int], bank: float, ft: int,
              chips_left: list[dict], sell: dict | None = None, rules: dict | None = None,
              special: dict | None = None, settings: dict | None = None, decay: float = 0.9,
              time_limit: float = 25.0, top: int = 3) -> dict:
    """Which chips to play in the window, and when, for a squad whose transfer plan without chips is `base`.

    chips_left : chip instances not played yet, [{"name", "start", "stop"}] (FPL gives one of each per half season)
    special    : {gw: {"doubles": n, "blanks": n}} teams with two matches / none in that week
    1. An instance can be played in the weeks of `gws` inside its window. One whose window closes inside `gws`
       ("expiring": stop <= last week) is played there or lost; one that can wait is only placed on a double
       (Bench Boost, Triple Captain) or blank (Free Hit) week, since its value later is beyond the projections.
    2. Quick gains against `base`: Bench Boost the planned bench, Triple Captain the planned captain, Free Hit the
       best one-week squad minus the planned XI, an expiring Wildcard a full plan with it (one solve per week, while
       time lasts).
    3. Schedules: one chip a week, no Free Hits in consecutive weeks (FPL rules), as many expiring chips as fit;
       the `top` best by summed quick gains, and the best that plays a Wildcard the week before a Bench Boost.
    4. Each schedule is solved in full with its chips fixed; the one with the most expected points over the window
       (hits included) is recommended. Its gain, and each alternative's, is measured against `base`. The best of the
       schedules solved, not a proof over every schedule: each solve stops within its own tolerance (`gap`).
    """
    t0 = time.time()
    deadline = t0 + time_limit
    settings = {k: v for k, v in (settings or {}).items() if k != "chips"}
    sell = {int(k): float(v) for k, v in (sell or {}).items()}
    special = {int(g): v for g, v in (special or {}).items()}
    by = {p["id"]: p for p in players}
    plan, last = base["plan"], gws[-1]
    base_total, base_obj = base["total_xp"], base["objective"]
    common = dict(squad=squad, bank=bank, ft=ft, sell=sell, rules=rules, decay=decay, **settings)

    insts = []
    for c in chips_left:
        weeks = [g for g in gws if c.get("name") in CHIPS and c["start"] <= g <= c["stop"]]
        if weeks:
            insts.append({"name": c["name"], "start": int(c["start"]), "stop": int(c["stop"]), "weeks": weeks,
                          "expiring": c["stop"] <= last, "gains": {}})

    # 2. quick gains
    solved: dict = {}  # frozen schedule -> full solve
    fh_gain: dict = {}
    for k, g in enumerate(gws):
        w = plan[k]
        for ins in insts:
            if g not in ins["weeks"]:
                continue
            if ins["name"] == "bboost":
                ins["gains"][g] = round(sum(by[p]["xp"][k] for p in w["bench"]), 2)
            elif ins["name"] == "3xc":
                ins["gains"][g] = round(by[w["captain"]]["xp"][k], 2)
            elif ins["name"] == "freehit":
                if g not in fh_gain:
                    prev = plan[k - 1] if k else None
                    owned = prev["squad"] if prev else squad
                    money = (prev["bank"] if prev else bank) + sum(sell.get(p, by[p]["price"]) for p in owned if p in by)
                    fh = free_hit(players, gws, g, budget=round(money, 1), rules=rules,
                                  banned=settings.get("banned"), risk=settings.get("risk", 0.0))
                    fh_gain[g] = round(fh["plan"][0]["xp"] - w["xp"], 2) if fh.get("plan") else None
                if fh_gain[g] is not None:
                    ins["gains"][g] = fh_gain[g]
    for ins in insts:
        if ins["name"] != "wildcard" or not ins["expiring"]:
            continue  # a Wildcard that can wait is never placed here: no full plan spent on it
        for g in ins["weeks"]:
            key = frozenset({("wildcard", g)})
            if key not in solved:
                left = deadline - time.time()
                if left < 4.0:
                    break
                solved[key] = solve(players, gws, chips={"wildcard": g}, time_limit=min(6.0, left / 2), **common)
            r = solved[key]
            if r.get("plan"):
                ins["gains"][g] = round(r["total_xp"] - base_total, 2)

    # 3. schedules
    def options(ins):
        if ins["expiring"]:
            return [g for g in ins["weeks"] if g in ins["gains"]]
        if ins["name"] in ("bboost", "3xc"):
            return [g for g in ins["weeks"] if g in ins["gains"] and special.get(g, {}).get("doubles")]
        if ins["name"] == "freehit":
            return [g for g in ins["weeks"] if g in ins["gains"] and special.get(g, {}).get("blanks")]
        return []

    found = []

    def walk(j: int, taken: dict):
        if j == len(insts):
            placed = sum(1 for n, ins in enumerate(insts) if ins["expiring"] and n in taken)
            found.append((placed, sum(insts[n]["gains"][g] for n, g in taken.items()), dict(taken)))
            return
        walk(j + 1, taken)
        for g in options(insts[j]):
            if g in taken.values():
                continue
            if insts[j]["name"] == "freehit" and any(
                    insts[n]["name"] == "freehit" and abs(h - g) == 1 for n, h in taken.items()):
                continue
            taken[j] = g
            walk(j + 1, taken)
            del taken[j]

    walk(0, {})
    found.sort(key=lambda f: (-f[0], -f[1]))
    picks, seen = [], set()

    def add(f):
        key = frozenset((insts[n]["name"], g) for n, g in f[2].items())
        if key and key not in seen:
            seen.add(key)
            picks.append(key)

    for f in found[:top]:
        add(f)
    combo = next((f for f in found if any(insts[a]["name"] == "wildcard" and insts[b]["name"] == "bboost"
                                          and g2 - g1 == 1 for a, g1 in f[2].items() for b, g2 in f[2].items())), None)
    if combo:
        add(combo)

    # 4. full solves
    cands = []
    for n, key in enumerate(picks):
        if key not in solved:
            left = deadline - time.time()
            if left < 2.0:
                break
            chips: dict = {}
            for name, g in sorted(key, key=lambda x: x[1]):
                chips.setdefault(name, []).append(g)
            solved[key] = solve(players, gws, chips=chips, time_limit=max(2.0, min(7.0, left / (len(picks) - n))),
                                **common)
        r = solved[key]
        if not r.get("plan"):
            continue
        chips = {}
        for name, g in sorted(key, key=lambda x: x[1]):
            chips.setdefault(name, []).append(g)
        cands.append({"chips": chips, "gain": round(r["total_xp"] - base_total, 2),
                      "objective_gain": round(r["objective"] - base_obj, 2), "status": r["status"],
                      "proven_gap": r.get("proven_gap"), "result": r})
    cands.sort(key=lambda c: -c["gain"])
    best = cands[0] if cands and (cands[0]["gain"] > 0 or any(i["expiring"] for i in insts)) else None
    played = {(name, g) for name, gs in (best["chips"] if best else {}).items() for g in gs}
    used = set()
    for ins in insts:  # which instance each recommended (chip, week) is: the expiring one first
        ins["recommended"] = None
    for ins in sorted(insts, key=lambda i: (not i["expiring"], i["stop"])):
        for g in ins["weeks"]:
            if (ins["name"], g) in played and (ins["name"], g) not in used:
                ins["recommended"] = g
                used.add((ins["name"], g))
                break
    return {
        "instances": [{"name": i["name"], "start": i["start"], "stop": i["stop"], "expiring": i["expiring"],
                       "weeks": i["weeks"], "gains": [{"gw": g, "gain": i["gains"][g]} for g in i["weeks"] if g in i["gains"]],
                       "recommended": i["recommended"],
                       "lost": i["expiring"] and i["recommended"] is None} for i in insts],
        "recommended": None if best is None else {k: v for k, v in best.items() if k != "result"} | {"plan": best["result"]},
        "alternatives": [{k: v for k, v in c.items() if k != "result"} for c in cands[1:]],
        "special": special, "seconds": round(time.time() - t0, 2),
    }
