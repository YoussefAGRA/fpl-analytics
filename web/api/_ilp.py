"""Multi-gameweek squad optimiser (integer linear programme, PuLP).

Self-contained on purpose (stdlib + pulp only): the web API runs a synced copy of this file.

Decisions per gameweek t of the horizon
    x[p,t]   player p in the squad that carries over          i[p,t] / o[p,t]  bought / sold before t
    y[p,t]   Free Hit squad (only in a Free Hit week)          s[p,t] starts, c[p,t] captain
    hits[t]  paid transfers (-4 each)                          ft[t]  free transfers available
Rules modelled: 15-man squad by position, max 3 per club, valid formation, budget with selling prices,
free transfers banked up to `max_ft` (kept through Wildcard / Free Hit weeks), at most one chip per week,
Wildcard (unlimited free transfers), Free Hit (one-week squad, reverts), Bench Boost, Triple Captain.
"""
from __future__ import annotations

import time

import pulp

POSITIONS = ("GKP", "DEF", "MID", "FWD")
POOL = {"GKP": 6, "DEF": 18, "MID": 22, "FWD": 12}
DEFAULT_RULES = {
    "squad_size": 15, "xi": 11, "club_limit": 3, "budget": 100.0, "max_extra_ft": 4,
    "positions": {"GKP": {"squad": 2, "min": 1, "max": 1}, "DEF": {"squad": 5, "min": 3, "max": 5},
                  "MID": {"squad": 5, "min": 2, "max": 5}, "FWD": {"squad": 3, "min": 1, "max": 3}},
}


def _solver(time_limit: float, gap: float):
    try:
        s = pulp.HiGHS(msg=False, timeLimit=time_limit, gapRel=gap)
        if s.available():
            return s
    except Exception:  # noqa: BLE001 - HiGHS bindings missing: fall back to CBC
        pass
    return pulp.PULP_CBC_CMD(msg=False, timeLimit=time_limit, gapRel=gap)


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
    """
    t0 = time.time()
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
    s = {(p, t): V(f"s_{p}_{t}", cat=B) for p in P for t in T}
    c = {(p, t): V(f"c_{p}_{t}", cat=B) for p in P for t in T}
    hits = {t: V(f"h_{t}", 0, max_hits, cat=pulp.LpInteger) for t in T}
    hb = {t: V(f"hb_{t}", cat=B) for t in T}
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

    m += ftv[0] == max(1, min(int(ft), max_ft))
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
        # transfers and free transfers
        if t in (wc_t, fh_t):
            m += hits[t] == 0
            m += ftv[t + 1] <= ftv[t]  # banked transfers are kept through Wildcard / Free Hit
        else:
            m += hits[t] >= n[t] - ftv[t]
            m += hits[t] <= max_hits * hb[t]
            m += ftv[t + 1] <= ftv[t] - n[t] + 1 + max_ft * hb[t]
            m += ftv[t + 1] <= 1 + max_ft * (1 - hb[t])
            if max_transfers is not None:
                m += n[t] <= max_transfers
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
    status = m.solve(_solver(time_limit, gap))
    if m.sol_status not in (pulp.LpSolutionOptimal, pulp.LpSolutionIntegerFeasible):
        return {"status": pulp.LpStatus[status], "seconds": round(time.time() - t0, 2)}
    label = "optimal" if m.sol_status == pulp.LpSolutionOptimal else "time_limit"

    val = lambda v: (v if isinstance(v, (int, float)) else (v.value() or 0))  # noqa: E731
    plan, total_raw, total_hits = [], 0.0, 0
    for t in T:
        zs = [p for p in P if val(z[(p, t)]) > 0.5]
        xi = [p for p in zs if val(s[(p, t)]) > 0.5]
        cap = max(xi, key=lambda p: val(c[(p, t)]))
        vice = max((p for p in xi if p != cap), key=lambda p: by[p]["xp"][t])
        bench_gk = [p for p in zs if p not in xi and by[p]["pos"] == "GKP"]
        bench = bench_gk + sorted([p for p in zs if p not in xi and by[p]["pos"] != "GKP"], key=lambda p: -by[p]["xp"][t])
        chip = ("wildcard" if t == wc_t and not fresh else "freehit" if t == fh_t
                else "bboost" if bb[t] else "3xc" if tc[t] else None)
        pts = sum(by[p]["xp"][t] for p in xi) + by[cap]["xp"][t] * (2 if chip == "3xc" else 1)
        if chip == "bboost":
            pts += sum(by[p]["xp"][t] for p in bench)
        h = int(round(val(hits[t])))
        total_raw += pts - hit_cost * h
        total_hits += h
        ins = [p for p in P if val(i[(p, t)]) > 0.5]
        outs = [p for p in P if val(o[(p, t)]) > 0.5]
        plan.append({
            "gw": gws[t], "chip": chip, "in": [] if fresh and t == 0 else ins, "out": outs,
            "transfers": 0 if fresh and t == 0 else len(ins), "hits": h, "ft": int(round(val(ftv[t]))),
            "bank": round(val(bank_v[t]), 1), "squad": zs, "xi": xi, "bench": bench, "captain": cap, "vice": vice,
            "xp": round(pts, 2), "value": round(sum(price[p] for p in zs), 1),
        })
    return {"status": label, "gap": gap, "gws": gws, "plan": plan, "total_xp": round(total_raw, 2), "hits": total_hits,
            "objective": round(pulp.value(m.objective), 2), "pool": len(P), "seconds": round(time.time() - t0, 2)}


def free_hit(players: list[dict], gws: list[int], gw: int, budget: float = 100.0, rules: dict | None = None,
             banned: list[int] | None = None) -> dict:
    """Best 15 for one gameweek from scratch (no carry-over), e.g. the Free Hit XI."""
    k = gws.index(gw)
    one = [{**p, "xp": [p["xp"][k]]} for p in players]
    return solve(one, [gw], rules={**(rules or {}), "budget": budget}, bench_weight=0.05, ft_value=0, banned=banned)


def chip_report(players: list[dict], gws: list[int], base: dict, *, bank: float, available: set[str],
                rules: dict | None = None, decay: float = 0.9, sell: dict | None = None) -> dict:
    """Value of each available chip in each week of the horizon, measured against the base plan.

    bboost  : projected bench points of the planned squad that week
    3xc     : projected points of the planned captain that week
    freehit : best one-week squad (budget = squad selling value + bank) minus the planned XI
    wildcard: fresh squad over the whole horizon from now minus the base plan (decayed points)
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
        wc = solve(players, gws, rules={**(rules or {}), "budget": round(money, 1)}, decay=decay)
        if wc.get("plan"):
            w = [decay ** k for k in range(len(gws))]
            base_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, plan))
            wc_d = sum(wk * (g["xp"] - 4 * g["hits"]) for wk, g in zip(w, wc["plan"]))
            out["wildcard"] = {"now_gain": round(wc_d - base_d, 2), "plan": wc}
    return out
