"""Vercel Python function: plan transfers for an imported FPL squad.

POST JSON {squad: [15 ids], bank, ft, sell: {id: price}, chip?, horizon?, max_hits?, locked?, banned?, compare_chips?}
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
# Seconds for the transfer plan, then for the Wildcard comparison of the chip report. A solve cut short still
# returns a good plan (at worst the quick RENS plan, typically within 1-2% of the best) and its proven gap.
PLAN_SECONDS = 7.0
WILDCARD_SECONDS = 3.0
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
    gws = meta["horizon"][: max(1, min(int(body.get("horizon") or 6), len(meta["horizon"])))]
    by = {p["id"]: p for p in players}
    squad = _ids(body.get("squad"))
    if len(squad) != 15 or len(set(squad)) != 15:
        raise ValueError("A squad has 15 different players.")
    unknown = [s for s in squad if s not in by]
    if unknown:
        raise ValueError(f"Unknown player ids: {unknown}")
    pool = [{"id": p["id"], "pos": p["pos"], "team": p["team"], "price": p["price"], "xp": p["xp"][: len(gws)]}
            for p in players if p.get("xp") and p.get("status") != "u"]
    have = {p["id"] for p in pool}
    for s in squad:  # a player who left the league can still be sold
        if s not in have:
            p = by[s]
            pool.append({"id": s, "pos": p["pos"], "team": p["team"], "price": p["price"], "xp": [0.0] * len(gws)})
    bank = float(body.get("bank") or 0)
    ft = max(0, min(5, int(body.get("ft") or 1)))
    sell = {int(k): float(v) for k, v in (body.get("sell") or {}).items() if int(k) in set(squad)}
    chip = body.get("chip")
    chips = {chip: gws[0]} if chip in CHIPS else None
    rules = meta["rules"]["squad"]
    kw = dict(squad=squad, bank=bank, ft=ft, sell=sell, chips=chips, rules=rules,
              max_hits=max(0, min(3, int(body.get("max_hits", 2)))),
              locked=set(_ids(body.get("locked"))) or None, banned=set(_ids(body.get("banned"))) or None)
    res = _ilp.solve(pool, gws, time_limit=PLAN_SECONDS, **kw)
    if not res.get("plan") and len(gws) > 3:
        # no plan at all in time (a very busy machine): a three-week plan solves in a couple of seconds
        asked = len(gws)
        gws = gws[:3]
        pool = [{**p, "xp": p["xp"][:3]} for p in pool]
        res = _ilp.solve(pool, gws, time_limit=PLAN_SECONDS, **kw)
        res["note"] = f"The {asked}-gameweek plan took too long, so this one covers three gameweeks."
    if not res.get("plan"):
        raise TimeoutError(res.get("status") or "not solved")
    if body.get("compare_chips") and res.get("plan"):
        avail = {c for c in (body.get("chips_available") or []) if c in CHIPS}
        if avail:
            res["chips"] = _ilp.chip_report(pool, gws, res, bank=bank, available=avail, rules=rules, sell=sell,
                                            time_limit=WILDCARD_SECONDS)
    ids = set(squad)
    for w in res.get("plan", []):
        ids |= set(w["squad"])
    for w in (res.get("chips") or {}).get("freehit", {}).get("by_gw", []):
        ids |= set(w.get("squad") or [])
    res["people"] = {i: {"name": by[i]["name"], "team": by[i]["team"], "pos": by[i]["pos"], "price": by[i]["price"],
                         "photo": by[i].get("photo"), "xp": by[i]["xp"][: len(gws)]} for i in ids if i in by}
    res["gws"] = gws
    res["generated_at"] = meta["generated_at"]
    return res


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
