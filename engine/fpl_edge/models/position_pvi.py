"""Learn matchup weights from completed weeks, with optional pooling across FPL positions."""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import minimize

POSITIONS = ("DEF", "MID", "FWD")
# Model the incremental effect of each signal. Combined creation already blends two of these.
SIGNALS = {
    "style": ("style", "fixture"),
    "role": ("role_pvi", "fixture"),
    "phase": ("split_pvi", "role_pvi"),
    "creation": ("creation_pvi", "split_pvi"),
    "crossing": ("crossing_pvi", "split_pvi"),
}
# With no observations, retain the original tactical-role rating.
PRIOR = np.array([0., 1., 0., 0., 0.])
GROUP = ["season", "gw", "team_code", "opp_code"]


def features(rows: pd.DataFrame) -> np.ndarray:
    ratios = np.column_stack([rows[a] / rows[b] for a, b in SIGNALS.values()])
    if not np.isfinite(ratios).all() or (ratios <= 0).any():
        raise ValueError("Expected positive finite matchup ratios")
    return np.log(ratios)


def position_ids(rows: pd.DataFrame) -> np.ndarray:
    ids = pd.Index(POSITIONS).get_indexer(rows.pos)
    if (ids < 0).any():
        raise ValueError("Expected an outfield FPL position")
    return ids


def fit(history: pd.DataFrame, *, separate: bool) -> np.ndarray:
    """Penalized conditional logit. One row of weights per position, identical for the control."""
    if history.empty:
        return np.tile(PRIOR, (len(POSITIONS), 1))
    x = features(history)
    if separate:
        # Center offsets so a common change costs exactly as much as in the shared model.
        # Half-sized deviations have four times the ridge penalty of shared weights.
        contrasts = np.eye(len(POSITIONS))[position_ids(history)] - 1 / len(POSITIONS)
        deviations = (contrasts[:, :, None] * x[:, None, :]).reshape(len(x), -1)
        design = np.column_stack([x, 0.5 * deviations])
    else:
        design = x

    group = history.groupby(GROUP, sort=False).ngroup().to_numpy()
    target = history.threat.to_numpy(float)
    mass = np.bincount(group, weights=target)
    offset = np.log(history.base_pick.to_numpy(float)) + x @ PRIOR

    def objective(theta):
        logits = offset + design @ theta
        peak = np.full(len(mass), -np.inf)
        np.maximum.at(peak, group, logits)
        shifted = logits - peak[group]
        norm = np.bincount(group, weights=np.exp(shifted))
        log_share = shifted - np.log(norm[group])
        loss = -target @ log_share + 0.5 * (theta @ theta)
        gradient = design.T @ (mass[group] * np.exp(log_share) - target) + theta
        return loss, gradient

    result = minimize(objective, np.zeros(design.shape[1]), jac=True, method="L-BFGS-B")
    if not result.success:
        raise RuntimeError(f"PVI fit failed: {result.message}")
    weights = result.x.reshape(-1, len(PRIOR))
    common = np.tile(PRIOR + weights[0], (len(POSITIONS), 1))
    if separate:
        common += 0.5 * (weights[1:] - weights[1:].mean(axis=0))
    return common


def predict(rows: pd.DataFrame, completed: list[pd.DataFrame], cutoff: pd.Timestamp) -> pd.DataFrame:
    """Fit before revealing this week's target. A postponed fixture delays the entire training week."""
    past = [week for week in completed if not week.empty and week.ready_at.lt(cutoff).all()]
    history = pd.concat(past, ignore_index=True) if past else pd.DataFrame()
    x = features(rows)
    ids = position_ids(rows)
    out = rows.copy()
    out["training_weeks"] = len(past)
    for name, separate in (("shared", False), ("position", True)):
        weights = fit(history, separate=separate)[ids]
        multiplier = np.exp((x * weights).sum(axis=1))
        out[name + "_pvi"] = rows.fixture * multiplier
        out[name + "_pick"] = rows.base_pick * multiplier
    return out
