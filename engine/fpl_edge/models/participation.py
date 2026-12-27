"""Calibrate start, substitute and 60-minute probabilities separately."""
from __future__ import annotations

import numpy as np
import pandas as pd


def features(history: pd.DataFrame, states: pd.DataFrame) -> pd.DataFrame:
    """Input history is already cut at the deadline. Both frames use FPL player codes."""
    u = states.set_index("code")
    h = history.sort_values("kickoff", ascending=False)
    h = h.loc[h.groupby("code").cumcount().lt(5)].copy()
    start = h.starts.gt(0)
    sub = ~start & h.minutes.gt(0)
    known = h.starts.notna() & h.minutes.notna() & ~h.duplicated(["code", "kickoff"], keep=False)
    h = h.assign(known=known, sub=sub, full=h.minutes.ge(85), short=start & h.minutes.lt(45),
                 unused=h.minutes.eq(0))
    group = h.groupby("code")
    # Do not extrapolate to signings or players with incomplete records.
    idx = u.index.intersection(group.known.sum().loc[lambda n: n.eq(5)].index)
    u = u.loc[idx]
    last = group.head(1).set_index("code").loc[idx]
    recent = group[["full", "sub", "unused"]].sum().loc[idx]
    x = pd.DataFrame(index=idx)
    for name in ("p_start", "p_sub", "p60"):
        p = u[name].clip(.001, .999)
        x[name] = np.log(p / (1 - p))
    for pos in ("GKP", "DEF", "FWD"):
        x[pos] = u.pos.eq(pos)
    x["last_short_start"] = last.short
    x["last_sub"] = last["sub"]
    x["last_unused"] = last.unused
    x["last_full"] = last.full
    return x.join(recent).astype(float)


def predict(x, coefficients):
    eta = coefficients["const"] + sum(x[k] * v for k, v in coefficients.items() if k != "const")
    return 1 / (1 + np.exp(-eta))
