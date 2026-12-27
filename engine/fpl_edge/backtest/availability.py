"""Fit on older seasons and replay participation on later completed gameweeks."""
from __future__ import annotations

import pandas as pd
from sklearn.linear_model import LogisticRegression

from ..models import data, dixon_coles as dc, participation, players, simulate
from ..store import Store
from .pvi_audit import compare_loss


def weeks(d, *, since=None):
    fx = d.fixtures
    events = d.events.sort_values("deadline").dropna(subset=["deadline"])
    complete = {e["id"] for e in d.bootstrap["events"] if e["finished"]}
    for e in events.itertuples():
        season, gw, cutoff = e.season, e.event, e.deadline
        if season < (since or "2022-23") or (season == d.season and gw not in complete):
            continue
        games = fx.loc[fx.season.eq(season) & fx.event.eq(gw)]
        if games.empty or not games.finished.all() or not games.kickoff.ge(cutoff).all():
            continue
        prior = d.pm.loc[d.pm.kickoff.lt(cutoff) & d.pm.kickoff.ge(cutoff - pd.Timedelta(days=450))]
        # Reconstruct the roster and price exclusively from pre-deadline matches.
        roster = (prior.loc[prior.season.eq(season)].sort_values(["kickoff", "minutes", "team_code"])
                  .drop_duplicates("code", keep="last").sort_values("code")
                  [["code", "pos", "team_code", "value"]].copy())
        if roster.empty:
            continue
        roster["value"] = roster.value.fillna(4.5)
        states = players.build_states(prior, d.shots, cutoff, roster,
                                      params=players.PlayerParams(calibrate_participation=False))
        x = participation.features(prior, states)
        actual = d.pm.loc[d.pm.season.eq(season) & d.pm.event.eq(gw)]
        actual = actual.loc[~actual.code.duplicated(keep=False)].dropna(subset=["minutes", "starts", "points"])
        single = pd.concat([games.home_code, games.away_code]).value_counts()
        actual = actual.loc[actual.team_code.isin(single[single.eq(1)].index)]
        observed = actual.merge(roster[["code", "team_code"]], on=["code", "team_code"]).set_index("code")
        if not observed.empty:
            yield e, games, states, x, observed[["minutes", "starts", "points"]]


def fit(train, inputs):
    started = train.starts.gt(0)
    conditions = {"p_start": (train, started), "p_sub": (train[~started], train.minutes[~started].gt(0)),
                  "p60": (train[started], train.minutes[started].ge(60))}
    coefs = {}
    for name, (rows, y) in conditions.items():
        model = LogisticRegression(max_iter=500, tol=1e-8).fit(rows[inputs], y)
        coefs[name] = {k: round(float(v), 7) for k, v in zip(["const", *inputs],
                                                             [model.intercept_[0], *model.coef_[0]])}
        print("FIT", name, len(rows), coefs[name], flush=True)
    return coefs


def evaluate(d, e, games, states, x, observed):
    season, gw, cutoff = e.season, e.event, e.deadline
    teams = sorted(set(d.fixtures.loc[d.fixtures.season.eq(season), "home_code"]))
    promoted = dc.promoted_teams(d.team_matches, season, d.season_order(), teams)
    fitted = dc.fit(d.team_matches, cutoff, teams, promoted)
    lf = players.league_factors(d.pm, d.shots, d.team_matches, cutoff)
    fixtures = list(zip(games.home_code, games.away_code))
    results = observed.join(states.set_index("code")[["pos"]]).join(x[["unused"]]).dropna()
    results = results.assign(season=season, gw=gw)
    for prefix in ("base_", "new_"):
        squad = participation.apply(states, x, participation.COEFFICIENTS) if prefix == "new_" else states
        sim = simulate.simulate_gw(squad, fixtures, fitted, lf, simulate.Rules.historical(season),
                                   5000, simulate.MatchSeeds(season, int(gw)))["summary"].set_index("code")
        results = results.join(squad.set_index("code")[["p_start", "p_sub", "p60"]].add_prefix(prefix))
        results = results.join(sim[["p_play", "p_60", "exp_minutes", "xpts", "p_8plus"]].add_prefix(prefix))
    return results


def report(name, frame):
    start = frame.starts.gt(0)
    played = frame.minutes.gt(0)
    sixty = frame.minutes.ge(60)
    print("GROUP", name, len(frame), frame.groupby(["season", "gw"]).ngroups)
    for metric, outcome in (("p_start", start), ("p_sub", played), ("p60", sixty), ("p_play", played),
                            ("p_60", sixty), ("exp_minutes", frame.minutes), ("xpts", frame.points),
                            ("p_8plus", frame.points.ge(8))):
        df = frame[~start] if metric == "p_sub" else frame[start] if metric == "p60" else frame
        if df.empty:
            continue
        target = outcome.loc[df.index]
        base, trial, lo, hi = compare_loss(df, target, "base_" + metric, "new_" + metric,
                                           root=metric in ("exp_minutes", "xpts"))
        print("RESULT", name, metric, len(df), f"{base:.7f} {trial:.7f} [{lo:+.7f}, {hi:+.7f}]",
              "mean", *(round(v, 4) for v in (df["base_" + metric].mean(), df["new_" + metric].mean(), target.mean())))


def main():
    d = data.load(Store())
    train, scored = [], []
    coefs = None
    for event, games, states, x, observed in weeks(d):
        if event.season <= players.MINUTES_TRAINED_THROUGH:
            if coefs is not None:
                raise ValueError("Overlapping train and evaluation seasons")
            train.append(x.join(observed, how="inner").assign(end=games.kickoff.max()))
            continue
        if coefs is None:
            rows = pd.concat(train, ignore_index=True)
            coefs = fit(rows.loc[rows.end + pd.Timedelta(hours=3) < event.deadline], list(x.columns))
            print("Reproduced published coefficients:", coefs == participation.COEFFICIENTS)
        # Always evaluate the published version even if corrections to old matches change the fit.
        scored.append(evaluate(d, event, games, states, x, observed))
    scores = pd.concat(scored, ignore_index=True)
    report("all", scores)
    for label, group in scores.groupby("season"):
        report(label, group)
    for label, group in scores.groupby("pos"):
        report(label, group)
    report("active", scores[scores.unused.lt(5)])
    report("inactive", scores[scores.unused.eq(5)])


if __name__ == "__main__":
    main()
