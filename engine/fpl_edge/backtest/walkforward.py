"""Walk-forward backtest: for every past GW, rebuild every model from data before its deadline,
predict that GW, then compare with what happened. Nothing after the deadline is used.

Methods compared
* model           : full engine (minutes + Dixon-Coles blended with pre-deadline odds + rates + Monte Carlo).
                    The odds' weight is chosen by the caller from the seasons before (stages.backtest).
* model_matchup   : same with the matchup multipliers (does the matchup engine add value?)
* fpl_xp          : FPL's own expected points as it stood before the deadline. The archive's xP for GW n
                    was captured after GW n and its form window already contains GW n's points
                    (corr with the 4-GW form ending at n: 0.90-0.92, ending at n-1: 0.78-0.82), so we
                    use the last xP published before the GW (per fixture, x fixtures this GW).
                    The leaky archived value is kept as `fpl_xp_post`, reported apart, never ranked.
* form            : average points over the last 4 team matches
* xg_only         : recent xG/xA per 90 x recent minutes + appearance points (no opponent, no minutes model)
"""
from __future__ import annotations

import logging
import time

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

from ..models import dixon_coles as DC
from ..models import hidden_value as HV
from ..models import market as M
from ..models import players as P
from ..models import simulate as S
from ..models import vulnerability as V
from ..models.data import Data
from . import minutes

log = logging.getLogger(__name__)
METHODS = ["model", "model_matchup", "fpl_xp", "form", "xg_only"]
REFERENCE = ["fpl_xp_post"]  # contains post-deadline information: shown for transparency only


def _universe(d: Data, season: str, gw: int, cutoff: pd.Timestamp) -> pd.DataFrame:
    rows = d.pm[(d.pm["season"] == season) & (d.pm["event"] == gw)]
    first = rows.sort_values("kickoff").drop_duplicates("code")
    actual = rows.groupby("code").agg(actual=("points", "sum"), actual_min=("minutes", "sum"),
                                      n_rows=("fixture", "nunique"))
    xp = rows.groupby("code")["xp"].first()
    # last xP published before this GW (same season), per fixture of that GW
    # The archive is captured after the entire event. A postponed fixture can outlive its GW number.
    prior = d.fixtures[(d.fixtures["season"] == season) & (d.fixtures["event"] < gw)]
    complete = (prior["finished"] & (prior["kickoff"] < cutoff)).groupby(prior["event"]).all()
    before = d.pm[(d.pm["season"] == season) & d.pm["event"].isin(complete[complete].index)
                  & d.pm["code"].isin(actual.index)]
    per = before.groupby(["code", "event"]).agg(xp=("xp", "first"), k=("fixture", "nunique")).reset_index()
    per = per.dropna(subset=["xp"]).sort_values("event").groupby("code").tail(1).set_index("code")
    xp_lag = (per["xp"] / per["k"]).rename("xp_lag")
    u = first[["code", "pos", "team_code", "value", "selected"]].set_index("code").join(actual).join(xp).join(xp_lag)
    u["xp_lag"] = u["xp_lag"] * u["n_rows"]
    # players who played in at least one of their last 5 matches before the deadline
    prev = d.pm[(d.pm["kickoff"] < cutoff) & d.pm["code"].isin(u.index)].sort_values("kickoff", ascending=False)
    prev = prev[prev.groupby("code").cumcount() < 5]
    active = prev.groupby("code")["minutes"].sum() > 0
    u = u[u.index.isin(active[active].index)]
    # baselines from history
    last4 = prev[prev.groupby("code").cumcount() < 4].groupby("code")["points"].mean()
    u["form"] = last4.reindex(u.index).fillna(0) * u["n_rows"]
    return u.reset_index()


def _xg_only(d: Data, cutoff: pd.Timestamp, u: pd.DataFrame, lf: P.LeagueFactors, rules: S.Rules) -> pd.Series:
    prev = d.pm[(d.pm["kickoff"] < cutoff) & d.pm["code"].isin(u["code"])].sort_values("kickoff", ascending=False)
    last6 = prev[prev.groupby("code").cumcount() < 6]
    mins = last6.groupby("code")["minutes"].mean()
    apps = prev[prev["minutes"] > 0]
    apps = apps[apps.groupby("code").cumcount() < 10]
    g = apps.groupby("code")[["npxg", "xa", "minutes"]].sum()
    npxg90 = g["npxg"] / (g["minutes"] / 90).replace(0, np.nan)
    xa90 = g["xa"] / (g["minutes"] / 90).replace(0, np.nan)
    uu = u.set_index("code")
    gp = uu["pos"].map(rules.goal)
    m = mins.reindex(uu.index).fillna(0)
    att = (m / 90) * (npxg90.reindex(uu.index).fillna(0) * lf.goal_factor * gp
                      + xa90.reindex(uu.index).fillna(0) * lf.assist_factor * rules.assist)
    app = np.where(m >= 60, 2, np.where(m > 0, 1, 0))
    return (att + app) * uu["n_rows"]


def _metrics(pred: pd.Series, actual: pd.Series) -> dict:
    ok = pred.notna()
    p, a = pred[ok].astype(float), actual[ok].astype(float)
    if len(p) < 20 or p.nunique() < 2:  # a constant forecast has no ranking to evaluate
        return {}
    top_pred = set(p.nlargest(20).index)
    top_act = set(a.nlargest(20).index)
    return {
        "n": int(len(p)), "mae": float((p - a).abs().mean()), "rmse": float(np.sqrt(((p - a) ** 2).mean())),
        "spearman": float(spearmanr(p, a).statistic), "top20_overlap": len(top_pred & top_act) / 20,
        "top10_actual": float(a[p.nlargest(10).index].mean()), "bias": float((p - a).mean()),
    }


def run(d: Data, seasons: list[str], n_sims: int = 2500, seed: int = 7, max_gw: dict | None = None,
        ep_snapshots: dict[int, dict[int, float]] | None = None, market_weight: float = 0.0) -> dict:
    """ep_snapshots: {gw: {code: FPL ep_next}} saved by the live build before each deadline (current season).
    market_weight: weight of the pre-deadline odds in each match's expected goals (models/market.py)."""
    rng = np.random.default_rng(seed)
    order = d.season_order()
    gw_rows, calib, captains, flags, dc_rows, misses, preds = [], [], [], [], [], [], []
    t0 = time.time()
    for season in seasons:
        ev = d.events[d.events["season"] == season].sort_values("event")
        finished = d.fixtures[(d.fixtures["season"] == season) & d.fixtures["finished"]]
        last_done = int(finished.groupby("event").size().loc[lambda s: s > 0].index.max()) if len(finished) else 0
        if max_gw and season in max_gw:
            last_done = min(last_done, max_gw[season])
        start = 8 if order.index(season) == 0 else 2
        ev = ev[ev["event"].between(start, last_done)]
        if ev.empty:
            continue
        # The published minutes fit is out of sample only after its last training season.
        training = minutes.training_rows(d, ev["deadline"].max()) if season <= P.MINUTES_TRAINED_THROUGH else None
        teams_s = sorted(set(d.fixtures.loc[d.fixtures["season"] == season, "home_code"]))
        promoted = DC.promoted_teams(d.team_matches, season, order, teams_s)
        rules = S.Rules.historical(season)
        mc_lookup = {}
        if season == d.season:
            evs = {e["id"]: e for e in d.bootstrap["events"]}
            mc_lookup = {gid: e.get("most_captained") for gid, e in evs.items()}
            code_by_id = dict(zip(d.players["id"], d.players["code"]))
        for _, e in ev.iterrows():
            gw = int(e["event"])
            cutoff = e["deadline"]
            fx = d.fixtures[(d.fixtures["season"] == season) & (d.fixtures["event"] == gw)]
            fixtures = list(zip(fx["home_code"], fx["away_code"]))
            u = _universe(d, season, gw, cutoff)
            if len(u) < 50 or not fixtures:
                continue
            dc_fit = DC.fit(d.team_matches, cutoff, teams_s, promoted)
            odds = {(h, a): M.market_lambdas(dc_fit, h, a, M.market_row(d.market, h, a, season=season))
                    for h, a in fixtures}
            dc = M.with_market(dc_fit, odds, market_weight)
            lf = P.league_factors(d.pm, d.shots, d.team_matches, cutoff)
            params = minutes.fit(training, cutoff) if training is not None else None
            states = P.build_states(d.pm, d.shots, cutoff, u[["code", "pos", "team_code", "value"]], params=params)
            # matchups
            profiles = V.team_profiles(d.shots, d.pm, cutoff, teams_s)
            pprof = V.player_profiles(d.shots, cutoff, list(states["code"]))
            mu = {}
            opp_of = {}
            for h, a in fixtures:
                opp_of.setdefault(h, []).append(a)
                opp_of.setdefault(a, []).append(h)
            for c, t in zip(states["code"], states["team_code"]):
                for o in opp_of.get(t, []):
                    if c in pprof.index and o in profiles:
                        mu[(c, o)] = V.matchup(pprof.loc[c], profiles[o])[0]
            seed_gw = int(rng.integers(1 << 31))
            base = S.simulate_gw(states, fixtures, dc, lf, rules, n_sims, np.random.default_rng(seed_gw))["summary"]
            with_m = S.simulate_gw(states, fixtures, dc, lf, rules, n_sims, np.random.default_rng(seed_gw), matchup=mu)["summary"]
            res = u.set_index("code")
            res["model"] = base.set_index("code")["xpts"]
            res["model_matchup"] = with_m.set_index("code")["xpts"]
            res["p_8plus"] = base.set_index("code")["p_8plus"]
            res["xg_only"] = _xg_only(d, cutoff, u, lf, rules)
            if season == d.season and ep_snapshots and gw in ep_snapshots:
                res["xp_lag"] = pd.Series(ep_snapshots[gw]).reindex(res.index)
            xp_ok = (res["xp_lag"].fillna(0) != 0).mean() > 0.2
            res["fpl_xp"] = res["xp_lag"] if xp_ok else np.nan
            res["fpl_xp_post"] = res["xp"] if xp_ok else np.nan
            for m in METHODS + REFERENCE:
                met = _metrics(res[m], res["actual"])
                if met:
                    gw_rows.append({"season": season, "gw": gw, "method": m, **met})
                # same metrics restricted to players FPL rated available before the deadline (xP > 0):
                # isolates forecasting skill from injury news, which the archive does not keep for us
                if xp_ok:
                    avail = res[res["fpl_xp"].fillna(0) > 0]
                    met = _metrics(avail[m], avail["actual"])
                    if met:
                        gw_rows.append({"season": season, "gw": gw, "method": m, "subset": "fpl_available", **met})
            preds.append(res.reset_index()[["code", "pos", "value", "actual", "actual_min", "model", "model_matchup",
                                            "fpl_xp", "fpl_xp_post", "form", "xg_only", "p_8plus"]].assign(season=season, gw=gw))
            calib.append(pd.DataFrame({"p": res["p_8plus"], "hit": (res["actual"] >= 8).astype(int),
                                       "season": season, "gw": gw}))
            # biggest misses (both directions) for the honesty section
            err = (res["actual"] - res["model"]).sort_values()
            for c in list(err.index[:2]) + list(err.index[-3:]):
                misses.append({"season": season, "gw": gw, "code": int(c), "pred": float(res.loc[c, "model"]),
                               "actual": float(res.loc[c, "actual"]), "pos": res.loc[c, "pos"]})
            # captaincy
            ours = res["model"].idxmax()
            cap = {"season": season, "gw": gw, "ours": int(ours), "ours_pts": 2 * float(res.loc[ours, "actual"]),
                   "best_pts": 2 * float(res["actual"].max())}
            mc = mc_lookup.get(gw) if season == d.season else None
            if mc and code_by_id.get(mc) in res.index:
                cap.update({"bench_kind": "most_captained", "bench": int(code_by_id[mc]),
                            "bench_pts": 2 * float(res.loc[code_by_id[mc], "actual"])})
            else:
                att = res[res["pos"].isin(["MID", "FWD"])]
                if att["selected"].notna().any():
                    mo = att["selected"].astype(float).idxmax()
                    cap.update({"bench_kind": "most_owned", "bench": int(mo), "bench_pts": 2 * float(res.loc[mo, "actual"])})
            if xp_ok:
                fx_pick = res["fpl_xp"].idxmax()
                cap.update({"fplxp": int(fx_pick), "fplxp_pts": 2 * float(res.loc[fx_pick, "actual"])})
            captains.append(cap)
            # hidden value: flags now, outcome over the next 3 GWs. Unflagged regulars are kept as the
            # control group (regression to the mean happens to everyone; a flag must beat that).
            hv = HV.evaluate(d.pm, cutoff, u[["code", "pos"]], season, lf.goal_factor, lf.assist_factor, rules.goal)
            regs = hv[hv["last10_minutes"].fillna(0) >= 450]
            if len(regs):
                fut = d.pm[(d.pm["season"] == season) & d.pm["event"].between(gw, gw + 2)
                           & d.pm["code"].isin(regs["code"]) & (d.pm["minutes"] > 0)]
                fppa = fut.groupby("code")["points"].mean()
                prev = d.pm[(d.pm["kickoff"] < cutoff) & d.pm["code"].isin(regs["code"]) & (d.pm["minutes"] > 0)]
                prev = prev.sort_values("kickoff", ascending=False)
                tppa = prev[prev.groupby("code").cumcount() < 6].groupby("code")["points"].mean()
                for r in regs.itertuples():
                    if r.code in fppa.index:
                        flags.append({"season": season, "gw": gw, "code": int(r.code), "flag": r.flag or "none",
                                      "confidence": r.confidence, "future_ppa": float(fppa[r.code]),
                                      "trailing_ppa": float(tppa.get(r.code, np.nan)), "pos": r.pos})
            # team goals model vs market
            for _, f in fx.iterrows():
                if pd.isna(f["hg"]):
                    continue
                h, a = int(f["home_code"]), int(f["away_code"])
                pr, pf = dc.predict(h, a), dc_fit.predict(h, a)
                mk = odds.get((h, a)) or (np.nan, np.nan)
                res_idx = 0 if f["hg"] > f["ag"] else 1 if f["hg"] == f["ag"] else 2
                dc_rows.append({"season": season, "gw": gw, "home": h, "away": a,
                                "result": res_idx, "p_home": pr["p_home"], "p_draw": pr["p_draw"], "p_away": pr["p_away"],
                                "cs_home": pr["cs_home"], "cs_away": pr["cs_away"], "hg": int(f["hg"]), "ag": int(f["ag"]),
                                "lh": pr["lambda_h"], "la": pr["lambda_a"], "lh_dc": pf["lambda_h"], "la_dc": pf["lambda_a"],
                                "dc_home": pf["p_home"], "dc_draw": pf["p_draw"], "dc_away": pf["p_away"],
                                "mh": mk[0], "ma": mk[1], "rho": dc_fit.rho, "market_weight": market_weight})
            log.info("backtest %s GW%d: n=%d MAE model %.2f | form %.2f | %.0fs", season, gw, len(res),
                     (res["model"] - res["actual"]).abs().mean(), (res["form"] - res["actual"]).abs().mean(), time.time() - t0)
    return {
        "gw": pd.DataFrame(gw_rows), "calibration": pd.concat(calib, ignore_index=True) if calib else pd.DataFrame(),
        "captains": pd.DataFrame(captains), "flags": pd.DataFrame(flags), "dc": pd.DataFrame(dc_rows),
        "misses": pd.DataFrame(misses), "preds": pd.concat(preds, ignore_index=True) if preds else pd.DataFrame(),
    }


def xp_leak_check(d: Data, seasons: list[str]) -> list[dict]:
    """Which 4-GW points window does the archived FPL xP for GW n track best?
    A pre-deadline forecast can only know GWs up to n-1; a peak at the window ending at n means leakage."""
    out = []
    for s in seasons:
        g = d.pm[d.pm["season"] == s].groupby(["code", "event"]).agg(pts=("points", "sum"), xp=("xp", "first")).reset_index()
        if g["xp"].notna().mean() < 0.5:
            continue
        w = g.pivot(index="code", columns="event", values="pts")
        x = g.pivot(index="code", columns="event", values="xp")
        acc = {"ending_n_minus_1": [], "ending_n": [], "ending_n_plus_1": []}
        for n in range(6, int(w.columns.max())):
            need = [n - 4, n - 3, n - 2, n - 1, n, n + 1]
            if any(c not in w.columns for c in need) or n not in x.columns:
                continue
            df = pd.DataFrame({"xp": x[n], "a": w[need[:4]].mean(axis=1), "b": w[need[1:5]].mean(axis=1),
                               "c": w[need[2:]].mean(axis=1)}).dropna()
            df = df[df["xp"] > 0]
            acc["ending_n_minus_1"].append(df["xp"].corr(df["a"]))
            acc["ending_n"].append(df["xp"].corr(df["b"]))
            acc["ending_n_plus_1"].append(df["xp"].corr(df["c"]))
        if acc["ending_n"]:
            out.append({"season": s, **{k: float(np.nanmean(v)) for k, v in acc.items()}, "gws": len(acc["ending_n"])})
    return out
