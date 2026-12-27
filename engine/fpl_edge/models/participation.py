"""Calibrate start, substitute and 60-minute probabilities separately."""
from __future__ import annotations

import numpy as np
import pandas as pd


# Reproduce with python -m fpl_edge.backtest.availability, training through 2024-25.
# The three logits are the original estimates, computed before applying any adjustment.
COEFFICIENTS = {
    "p_start": {
        "const": -1.4660852, "p_start": 0.8949482, "p_sub": -0.0525003,
        "p60": 0.3798636, "GKP": -0.2744978, "DEF": 0.0572221,
        "FWD": -0.1195075, "last_short_start": -2.1535167, "last_sub": 0.4975445,
        "last_unused": -0.0025771, "last_full": 0.7635039, "full": 0.0449213,
        "sub": 0.0178883, "unused": 0.041522,
    },
    "p_sub": {
        "const": -0.75254, "p_start": 0.599296, "p_sub": 0.6938598,
        "p60": 0.1868395, "GKP": -2.5129533, "DEF": -0.4037125,
        "FWD": 0.062041, "last_short_start": -2.2228914, "last_sub": 0.8140831,
        "last_unused": 0.6395888, "last_full": 0.1359306, "full": -0.2509288,
        "sub": 0.0661474, "unused": 0.2161293,
    },
    "p60": {
        "const": 0.3516653, "p_start": 0.2925365, "p_sub": -0.002911,
        "p60": 0.3482238, "GKP": 1.3811849, "DEF": 0.3029607,
        "FWD": 0.1270319, "last_short_start": 0.4741622, "last_sub": 0.5295241,
        "last_unused": 0.6829856, "last_full": 0.2505898, "full": 0.2013574,
        "sub": 0.0842827, "unused": 0.1435924,
    },
}


def features(history: pd.DataFrame, states: pd.DataFrame) -> pd.DataFrame:
    """Input history is already cut at the deadline. Both frames use FPL player codes."""
    u = states.set_index("code")
    h = history.sort_values("kickoff", ascending=False)
    h = h.assign(ambiguous=h.duplicated(["code", "kickoff"], keep=False))
    h = h.loc[h.groupby("code").cumcount().lt(5)].copy()
    start = h.starts.gt(0)
    sub = ~start & h.minutes.gt(0)
    known = h.starts.notna() & h.minutes.notna() & ~h.ambiguous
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


def apply(states, x, coefficients):
    """Update all three probabilities from the same, unadjusted inputs."""
    out = states.set_index("code").copy()
    for name, coef in coefficients.items():
        out.loc[x.index, name] = predict(x, coef)
    return out.reset_index()
