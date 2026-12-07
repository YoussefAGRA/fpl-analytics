"""Player identity linking between sources.

* FotMob -> FPL: exact, FotMob ``optaId`` equals FPL ``code``.
* Understat -> FPL (past seasons): fuzzy name match restricted to the player's club(s), with
  minutes as a tie-breaker and a one-to-one greedy assignment. Validated against vaastav's
  exact ``id_dict`` for 2022-23 (see tests).
"""
from __future__ import annotations

from difflib import SequenceMatcher

import pandas as pd

from .teams import code_for, norm


def _tokens(s: str) -> set[str]:
    return {t for t in norm(s).replace("'", " ").replace("-", " ").split() if len(t) > 1}


def name_score(a: str, b_full: str, b_web: str) -> float:
    a_n, full_n, web_n = norm(a), norm(b_full), norm(b_web)
    if a_n == full_n or a_n == web_n:
        return 1.0
    seq = max(SequenceMatcher(None, a_n, full_n).ratio(), SequenceMatcher(None, a_n, web_n).ratio())
    ta, tf, tw = _tokens(a), _tokens(b_full), _tokens(b_web)
    overlap = len(ta & tf) / max(1, min(len(ta), len(tf)))
    web_hit = 1.0 if tw and tw <= ta else 0.0
    return max(seq, 0.55 * overlap + 0.45 * web_hit, overlap if len(ta & tf) >= 2 else 0)


def match_understat(us: pd.DataFrame, fpl: pd.DataFrame, min_score: float = 0.62) -> pd.DataFrame:
    """us: id, player_name, team_title, time  |  fpl: code, first_name, second_name, web_name, team_code, minutes.

    Returns columns us_id, code, score.
    """
    fpl = fpl.assign(full=fpl["first_name"].astype(str) + " " + fpl["second_name"].astype(str))
    cands = []
    for _, r in us.iterrows():
        clubs = {code_for(t.strip()) for t in str(r["team_title"]).split(",")} - {None}
        pool = fpl[fpl["team_code"].isin(clubs)] if clubs else fpl
        for _, p in pool.iterrows():
            sc = name_score(r["player_name"], p["full"], p["web_name"])
            if sc >= min_score:
                mins_gap = abs(float(r.get("time") or 0) - float(p.get("minutes") or 0)) / 3420
                cands.append((sc - 0.1 * min(mins_gap, 1.0), int(r["id"]), int(p["code"]), sc))
    cands.sort(reverse=True)
    used_us, used_code, rows = set(), set(), []
    for _rank, us_id, code, sc in cands:
        if us_id in used_us or code in used_code:
            continue
        used_us.add(us_id)
        used_code.add(code)
        rows.append({"us_id": us_id, "code": code, "score": round(sc, 3)})
    return pd.DataFrame(rows, columns=["us_id", "code", "score"])
