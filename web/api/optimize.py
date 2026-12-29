"""Vercel Python function: plan transfers for an imported FPL squad.

POST JSON {squad: [15 ids], bank, ft, sell: {id: price}, chip?, horizon?, max_hits?, max_total_hits?, min_bank?,
           locked?, banned?, risk?, compare_chips?, chips_available?, chips_left?}
compare_chips with chips_left ([{name, start, stop}], chips not played yet with their windows) and no chip forced:
the chip plan (which chips to play in the window, and when; lot 3). Without chips_left: the older chip report.
locked: players kept every week; banned: players never bought (one in the squad is sold in the first week);
min_bank: money left in the bank after the last week; max_total_hits: hits over the whole plan;
risk: "balanced" (expected points) | "steady" (needs the per-week spread `sd` in players.json).
Uses the engine's ILP (api/_ilp.py is a byte-for-byte copy of engine/fpl_edge/optimize/ilp.py, checked by the engine
tests) and the projections exported to data/players.json. Nothing is stored.
"""
from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _ilp  # noqa: E402

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
CHIPS = ("wildcard", "freehit", "bboost", "3xc")
# Weight of each player's spread (standard deviation of his points) in what the plan maximises. The spread is
# calibrated (backtest 2024-25 to 2026-27: 2.49 predicted, 2.57 realised). At -0.5 six-week plans keep 0.65% fewer
# expected points for 1.8% less spread; a positive weight barely changes a plan (the players with the most upside
# already have the most expected points), so no "upside" setting. See docs/phase-2-plan.md, lot 2.2.
RISK = {"balanced": 0.0, "steady": -0.5}
# Seconds for the transfer plan, then for the Wildcard comparison of the chip report. A solve cut short still
# returns a good plan (at worst the quick RENS plan, typically within 1-2% of the best) and its proven gap.
PLAN_SECONDS = 7.0
WILDCARD_SECONDS = 3.0
CHIP_PLAN_SECONDS = 25.0  # the chip plan: quick gains, then a few full plans with chips fixed (maxDuration is 60 s)
_cache: dict = {}


def _load(name: str):
    if name not in _cache:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            _cache[name] = json.load(f)
    return _cache[name]


def _ids(v) -> list[int]:
    return [int(x) for x in (v or [])][:30]


def plan(body: dict) -> dict:
    players = _load("players.json")
    meta = _load("meta.json")
    # Between the deadline and the next snapshot all player columns still
    # include the locked gameweek. Shift the weeks, means, spreads and labels together.
    start = int(body.get("start_gw") or meta["horizon"][0])
    if start not in meta["horizon"]:
        raise ValueError("Waiting for projections for the next gameweek.")
    offset = meta["horizon"].index(start)
    gws = meta["horizon"][offset:offset + max(1, min(6, int(body.get("horizon") or 6)))]
    market = body.get("market") or {}
    if isinstance(market, dict) and market:
        def refresh(p):
            row = market.get(str(p["id"]))
            if isinstance(row, list) and len(row) == 2 and isinstance(row[0], int) and 0 < row[0] < 1000:
                return {**p, "price": row[0] / 10, "status": row[1]}
            return p
        players = [refresh(p) for p in players]
    by = {p["id"]: p for p in players}
    squad = _ids(body.get("squad"))
    if len(squad) != 15 or len(set(squad)) != 15:
        raise ValueError("A squad has 15 different players.")
    unknown = [s for s in squad if s not in by]
    if unknown:
        raise ValueError(f"Unknown player ids: {unknown}")
    risk_name = body.get("risk") or "balanced"
    if risk_name not in RISK:
        raise ValueError(f"Unknown risk setting: {risk_name}.")
    risk = RISK[risk_name]
    spread = all(p.get("sd") for p in players if p.get("xp"))
    if risk and not spread:
        raise ValueError("Steady plans arrive with the next data update. Plan without that setting for now.")
    n = len(gws)
    pool = [{"id": p["id"], "pos": p["pos"], "team": p["team"], "price": p["price"], "xp": p["xp"][offset:offset+n],
             **({"sd": p["sd"][offset:offset+n]} if p.get("sd") else {})}
            for p in players if p.get("xp") and p.get("status") != "u"]
    have = {p["id"] for p in pool}
    for s in squad:  # a player who left the league can still be sold
        if s not in have:
            p = by[s]
            pool.append({"id": s, "pos": p["pos"], "team": p["team"], "price": p["price"], "xp": [0.0] * n, "sd": [0.0] * n})
    locked, banned = set(_ids(body.get("locked"))), set(_ids(body.get("banned")))
    if locked & banned:
        raise ValueError("A player cannot be both kept and excluded.")
    if locked - {p["id"] for p in pool}:
        raise ValueError("Only players with a projection can be kept.")
    min_bank = round(max(0.0, min(100.0, float(body.get("min_bank") or 0))), 1)
    total = body.get("max_total_hits")
    total = None if total is None else max(0, min(12, int(total)))
    bank = float(body.get("bank") or 0)
    ft = max(0, min(5, int(body["ft"] if body.get("ft") is not None else 1)))
    sell = {int(k): float(v) for k, v in (body.get("sell") or {}).items() if int(k) in set(squad)}
    chip = body.get("chip")
    chips = {chip: gws[0]} if chip in CHIPS else None
    rules = meta["rules"]["squad"]
    settings = dict(max_hits=max(0, min(3, int(body.get("max_hits", 2)))), max_total_hits=total, min_bank=min_bank,
                    locked=sorted(locked) or None, banned=sorted(banned) or None, risk=risk)
    kw = dict(squad=squad, bank=bank, ft=ft, sell=sell, chips=chips, rules=rules, **settings)
    res = _ilp.solve(pool, gws, time_limit=PLAN_SECONDS, **kw)
    _settings_ok(res)
    if not res.get("plan") and len(gws) > 3:
        # no plan at all in time (a very busy machine): a three-week plan solves in a couple of seconds
        asked = len(gws)
        gws = gws[:3]
        pool = [{**p, "xp": p["xp"][:3]} for p in pool]
        res = _ilp.solve(pool, gws, time_limit=PLAN_SECONDS, **kw)
        _settings_ok(res)
        res["note"] = f"The {asked}-gameweek plan took too long, so this one covers three gameweeks."
    if not res.get("plan"):
        raise TimeoutError(res.get("status") or "not solved")
    left = [{"name": c["name"], "start": int(c["start"]), "stop": int(c["stop"])}
            for c in (body.get("chips_left") or [])[:8] if isinstance(c, dict) and c.get("name") in CHIPS]
    if body.get("compare_chips") and res.get("plan") and left and not chips:
        weeks = (meta.get("calendar") or {}).get("weeks") or []
        special = {w["gw"]: {"doubles": len(w["doubles"]), "blanks": len(w["blanks"])} for w in weeks if w["gw"] in gws}
        res["chip_plan"] = _ilp.chip_plan(pool, gws, res, squad=squad, bank=bank, ft=ft, chips_left=left, sell=sell,
                                          rules=rules, special=special, settings=settings,
                                          time_limit=CHIP_PLAN_SECONDS)
    elif body.get("compare_chips") and res.get("plan"):
        avail = {c for c in (body.get("chips_available") or []) if c in CHIPS}
        if avail:
            res["chips"] = _ilp.chip_report(pool, gws, res, bank=bank, available=avail, rules=rules, sell=sell,
                                            time_limit=WILDCARD_SECONDS, settings=settings)
    ids = set(squad) | locked | banned  # names of the players the settings mention, even when the plan drops them
    for w in res.get("plan", []):
        ids |= set(w["squad"])
    for w in (res.get("chips") or {}).get("freehit", {}).get("by_gw", []):
        ids |= set(w.get("squad") or [])
    for w in (((res.get("chip_plan") or {}).get("recommended") or {}).get("plan") or {}).get("plan", []):
        ids |= set(w["squad"])
    res["people"] = {i: {"name": by[i]["name"], "team": by[i]["team"], "pos": by[i]["pos"], "price": by[i]["price"],
                         "photo": by[i].get("photo"), "xp": by[i]["xp"][offset:offset+len(gws)]} for i in ids if i in by}
    res["gws"] = gws
    res["generated_at"] = meta["generated_at"]
    res["settings"] = {"risk": risk_name, "min_bank": min_bank, "max_total_hits": total,
                       "locked": sorted(locked), "banned": sorted(banned)}
    return res


def _settings_ok(res: dict) -> None:
    """Settings no squad can meet, or that contradict each other, are the caller's to change: a 400, not a 504."""
    if res.get("status") == "infeasible":
        raise ValueError("No legal plan meets these settings. Keep fewer players, keep less money in the bank, "
                         "allow more hits or exclude fewer players.")
    if res.get("status") == "invalid":
        raise ValueError(f"These settings cannot be used together: {res.get('error')}.")


class handler(BaseHTTPRequestHandler):
    def _send(self, code: int, obj: dict) -> None:
        data = json.dumps(obj, default=float).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:  # noqa: N802
        try:
            n = int(self.headers.get("content-length") or 0)
            if n > 20_000:
                raise ValueError("Request too large.")
            body = json.loads(self.rfile.read(n) or b"{}")
            self._send(200, plan(body))
        except (ValueError, KeyError, TypeError) as e:
            self._send(400, {"error": str(e)})
        except TimeoutError:
            self._send(504, {"error": "No plan found in time. Try the three-gameweek horizon."})
        except Exception:  # pragma: no cover - reported to the client, details stay in the logs
            import traceback

            traceback.print_exc()
            self._send(500, {"error": "The optimiser failed on this squad."})

    def do_GET(self) -> None:  # noqa: N802
        self._send(405, {"error": "POST a squad to plan transfers."})
