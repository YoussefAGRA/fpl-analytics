"""One locked test of opponent-specific box access. No production dependencies on this module."""
import numpy as np
import pandas as pd
from scipy.optimize import minimize

from ..models import data, roles
from ..store import Store
from . import pvi, scout

GROUP = ["season", "gw", "team_code", "opp"]
PERSONAL = ["box_level", "box_change", "role_level", "role_change"]
MATCHUP = ["allowed_box", "allowed_threat", "box_interaction", "shot_fit"]
TRAIN, TEST = "2025-26", "2026-27"
BOX_PRIOR = {"DEF": 1.5, "MID": 3., "FWD": 5.}


def history(pm, lineups):
    """Normalise completed starting tens for the attackers faced and realised side totals."""
    h = pm.loc[pm.minutes.gt(0) & pm.pos.isin(BOX_PRIOR)].merge(
        roles.role_labels(lineups), on=roles.KEY, validate="m:1")
    h = h.loc[~h.duplicated(roles.KEY, keep=False)].dropna(
        subset=["role", "box_touches", "npxg", "xa"]).sort_values("kickoff").copy()
    h["time90"] = h.minutes / 90
    h["threat"] = h.npxg + h.xa
    h["complete"] = h.groupby(roles.MATCH).code.transform("size").eq(10)
    # Estimate each starter's normal involvement from strictly earlier appearances.
    cols = ["time90", "box_touches", "threat"]
    prior = h.groupby("code")[cols].cumsum() - h[cols]
    for name, initial in [("box_touches", BOX_PRIOR), ("threat", roles.PRIOR)]:
        w = h.time90 * (prior[name] + 6 * h.pos.map(initial)) / (prior.time90 + 6)
        sides = [h[k] for k in roles.MATCH]
        h["expected_" + name] = w * h.groupby(roles.MATCH)[name].transform("sum") / w.groupby(sides).transform("sum")
    return h


def features(chart, past, cutoff):
    # Give completed matches a three-hour buffer. Never use target lineups.
    h = past[past.kickoff + pd.Timedelta(hours=3) < cutoff].copy()
    h["recent"] = np.exp2(-(cutoff - h.kickoff).dt.total_seconds() / (86400 * 45))
    h["weight"] = h.recent ** (45 / 120)
    team = ["code", "team_code"]
    h["rank"] = h.groupby(team).cumcount(ascending=False)
    h = h[h.kickoff.ge(cutoff - pd.Timedelta(days=365))]
    # General role tendencies are also available to the non-opponent control.
    pool = h.groupby("role")[["box_touches", "time90"]].sum()
    h["role_box"] = h.role.map((pool.box_touches + 30) / (pool.time90 + 10)).astype(float) * h.time90
    totals = ["box_touches", "role_box", "time90"]
    long = h[h["rank"] < 20].groupby(team)[totals].sum()
    recent = h[h["rank"] < 5].copy()
    short = recent[totals].mul(recent.recent, axis=0).groupby([recent.code, recent.team_code]).sum()
    out = chart.copy()
    init = out.pos.map(BOX_PRIOR)
    for name, field in [("box", "box_touches"), ("role", "role_box")]:
        def rate(frame, prior):
            v = out[team].join(frame, on=team).fillna(0)
            return (v[field] + 4 * prior) / (v.time90 + 4)
        level = rate(long, init)
        out[name + "_level"] = np.log(level / init)
        out[name + "_change"] = np.log(rate(short, level) / level)

    valid = h[h.complete]
    columns = ["box_touches", "threat", "expected_box_touches", "expected_threat"]
    totals = valid[columns].mul(valid.weight, axis=0).groupby([valid.opp_code, valid.role]).sum()
    # Pool toward a neutral opponent for thin samples, including promoted teams.
    totals["allowed_box"] = np.log((totals.box_touches + 45) / (totals.expected_box_touches + 45))
    totals["allowed_threat"] = np.log((totals.threat + 6) / (totals.expected_threat + 6))
    slots = out[team + ["opp"]].merge(recent[team + ["role", "recent"]], on=team, how="left")
    names = ["allowed_box", "allowed_threat"]
    slots = slots.join(totals[names], on=["opp", "role"])
    effects = slots[names].fillna(0).clip(-.4, .4).mul(slots.recent, axis=0).groupby(slots.code).sum()
    effects = effects.div(1 + slots.groupby("code").recent.sum(), axis=0)
    out = out.join(effects, on="code")
    out["box_interaction"] = out.allowed_box * out.box_level
    out["shot_fit"] = (out.pvi - 50) / 100
    # Team-wide scoring strength cancels within a side.
    out["base"] = ((out.npxg90 + out.xa90) * out.exp_minutes / 90).clip(lower=.001)
    return out


def fit(rows, names, offset):
    """Ridge conditional logit for teammates' shares of non-penalty xG + xA."""
    x = rows[names].to_numpy(float)
    grp = rows.groupby(GROUP, sort=False).ngroup().to_numpy()
    y = rows.threat.to_numpy(float)
    mass = np.bincount(grp, weights=y)
    def objective(b):
        score = np.asarray(offset) * np.exp(x @ b)
        share = score / np.bincount(grp, weights=score)[grp]
        return -y @ np.log(share) + b @ b, x.T @ (mass[grp] * share - y) + 2 * b
    res = minimize(objective, np.zeros(len(names)), jac=True, method="L-BFGS-B")
    if not res.success:
        raise RuntimeError(res.message)
    return res.x


def predict(train, test):
    """Freeze both fits before scoring. The second stage can only learn residual matchup effects."""
    if not train.deadline.max() < test.deadline.min():
        raise ValueError("Training must precede test")
    def factor(frame, names, coef):
        return np.exp((frame[names] @ coef).clip(-.35, .35))
    b = fit(train, PERSONAL, train.base)
    m = fit(train, MATCHUP, train.base * factor(train, PERSONAL, b))
    print("BOX coefficients", dict(zip(PERSONAL + MATCHUP, np.r_[b, m].round(5).tolist())))
    out = test.copy()
    out["personal"] = out.base * factor(out, PERSONAL, b)
    mult = factor(out, MATCHUP, m)
    out["candidate"] = out.personal * mult
    # Allocate only the tactical tilt to attacking xP. Preserve each side's
    # attacking points budget. Do not credit personal-model changes to PVI.
    attack = out.x_goals + out.x_assists
    def total(values):
        return values.groupby([out[k] for k in GROUP]).transform("sum")
    adjusted = attack * mult * total(attack) / total(attack * mult).replace(0, 1)
    out["adjusted"] = out.xpts + adjusted - attack
    return out


def report(out):
    # Exclude singletons from share loss only. Keep benchings and all zeros.
    s = out[out.groupby(GROUP).code.transform("size").gt(1)].copy()
    for name in ["base", "personal", "candidate"]:
        share = s[name] / s.groupby(GROUP)[name].transform("sum")
        s["loss_" + name] = -s.threat * np.log(share)
    weekly = s.groupby("gw")[["loss_base", "loss_personal", "loss_candidate", "threat"]].sum()
    def gain(arr):
        return 100 * (1 - arr[..., 2] / arr[..., 1])
    w = weekly.to_numpy()
    ix = np.random.default_rng(73).integers(len(w), size=(10000, len(w)))
    low, high = np.quantile(gain(w[ix].sum(axis=1)), [.025, .975])
    delta = gain(w.sum(axis=0))
    print("BOX share rows", len(s), "weeks", len(w), "base/personal/candidate loss",
          (w.sum(axis=0)[:3] / w[:, 3].sum()).round(7).tolist())
    print("BOX gain %", round(delta, 5), "95% interval", round(low, 5), round(high, 5),
          "weeks improved", int((w[:, 1] > w[:, 2]).sum()))
    pool = out[out.exp_minutes.ge(45)]
    def picks(col):
        return pool.sort_values([col, "code"], ascending=[False, True]).groupby(["gw", "pos"]).head(3)
    control, adjusted = picks("xpts"), picks("adjusted")
    points = adjusted.points.mean() - control.points.mean()
    print("BOX picks", len(control), "changed", len(adjusted.index.difference(control.index)),
          "points", control.points.sum(), adjusted.points.sum(), "gain/pick", round(points, 4))
    passed = delta >= .5 and low > 0 and points >= .1 and w[:, 2].sum() < w[:, 0].sum()
    print("BOX decision", "PROSPECTIVE TRIAL" if passed else "STOP")


def main():
    store = Store()
    d = data.load(store)
    h = history(d.pm, pvi.lineups(store, d.fixtures))
    print("BOX starts", h.groupby("season").complete.sum().to_dict(), flush=True)
    frames = []
    for chart in scout.replay(d):
        if chart.season.iloc[0] not in (TRAIN, TEST):
            continue
        rows = features(chart, h, chart.deadline.iloc[0])
        rows["threat"] = rows.npxg + rows.xa
        if not np.isfinite(rows[PERSONAL + MATCHUP + ["base", "threat"]]).all().all():
            raise ValueError("Incomplete features or outcomes")
        frames.append(rows)
    df = pd.concat(frames, ignore_index=True)
    print("BOX coverage", df.groupby("season").gw.agg(["nunique", "size"]).to_dict())
    report(predict(df[df.season.eq(TRAIN)], df[df.season.eq(TEST)]))


if __name__ == "__main__":
    main()
