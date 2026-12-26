"""Expanding-window minutes fits for deadlines inside the live model's training period."""
from __future__ import annotations

import pandas as pd
from sklearn.linear_model import LogisticRegression

from ..models import players as P
from ..models.data import Data


def training_rows(d: Data, through: pd.Timestamp) -> pd.DataFrame:
    """Build each example at its own deadline. Wait for the full GW to identify single-match targets."""
    columns = ["season", "event", "fixture", "code", "kickoff", "minutes", "starts", "pos", "value"]
    fx = d.fixtures
    finished = fx.loc[fx["finished"], ["season", "fixture"]]
    complete = (fx["finished"] & (fx["kickoff"] < through)).groupby([fx["season"], fx["event"]]).all()
    end = fx.groupby(["season", "event"])["kickoff"].max()
    pm = d.pm.loc[d.pm["kickoff"] < through, columns].merge(finished, on=["season", "fixture"])
    window = pd.Timedelta(days=P.PlayerParams().rate_window)
    examples = []
    deadlines = d.events.set_index(["season", "event"])["deadline"]
    for key, week in pm.groupby(["season", "event"]):
        deadline = deadlines.get(key)
        if pd.isna(deadline) or deadline >= through or not complete.get(key, False):
            continue
        # One target per player, with an observed start flag. Early 2022-23 has no start labels.
        u = week[~week["code"].duplicated(keep=False)].dropna(subset=["starts", "minutes", "value"])
        u = u[u["kickoff"] >= deadline].set_index("code")
        if u.empty:
            continue
        hist = pm[(pm["kickoff"] < deadline) & (pm["kickoff"] >= deadline - window)]
        recent = hist.sort_values("kickoff").groupby("code").tail(5)
        active = recent.groupby("code")["minutes"].sum() > 0
        u = u[u.index.isin(active[active].index)].sort_index()
        if u.empty:
            continue
        x = pd.DataFrame(P.start_features(hist, u), index=u.index)
        examples.append(x.join(u[["starts", "minutes"]]).assign(last_kickoff=end[key]))
    if not examples:
        return pd.DataFrame(columns=["last_kickoff", "starts", "minutes"])
    return pd.concat(examples, ignore_index=True)


def fit(rows: pd.DataFrame, cutoff: pd.Timestamp) -> P.PlayerParams:
    """Never use the published coefficients or either of the fitted live priors in a training season."""
    past = rows[rows["last_kickoff"] < cutoff]
    started = past["starts"] > 0
    x = past.drop(columns=["starts", "minutes", "last_kickoff"])
    if started.nunique() == 2:
        model = LogisticRegression(max_iter=300).fit(x, started)
        coef = {"const": float(model.intercept_[0]), **dict(zip(x.columns, model.coef_[0].tolist()))}
    else:
        # Before start flags were recorded, the slow logit uses 60+ minutes as a proxy.
        coef = dict.fromkeys(P.START_COEF, 0.0)
        coef["slow"] = 1.0

    def prior(success: pd.Series) -> tuple[float, float]:
        # One match at the historical league rate with Jeffreys smoothing for sparse samples.
        return (1.0, float((success.sum() + 0.5) / (len(success) + 1)))

    return P.PlayerParams(start_coef=coef, p60_prior=prior(past.loc[started, "minutes"] >= 60),
                          sub_prior=prior(past.loc[~started, "minutes"] > 0))
