"""Diagnostics for the PVI replay. No rating changes or publication of player records."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..models import dixon_coles as dc, players, simulate

WEEK = ["season", "gw"]
SIDE = WEEK + ["team_code", "opp_code"]
TOP = WEEK + ["pos"]


def recent_blend(states, past):
    """Equal mixture of engine and last five joint start/early/sub/DNP frequencies.

    Convert back to conditional probabilities for the existing simulator. Retain
    the engine alone when fewer than five unambiguous records are available.
    """
    last = (past.sort_values(["kickoff", "fixture"]).groupby("code").tail(5).copy())
    known = last.starts.notna() & last.minutes.notna() & ~last.duplicated(["code", "fixture"], keep=False)
    start = last.starts.gt(0)
    freq = last.assign(start=start, long_start=start & last.minutes.ge(60),
                       sub=~start & last.minutes.gt(0), known=known).groupby("code")[
                           ["start", "long_start", "sub", "known"]].sum()
    freq = (freq.loc[freq.known.eq(5)] / 5).reindex(states.code)
    freq.index = states.index
    ps = states.p_start
    mixed = (ps + freq.start) / 2
    long_start = (ps * states.p60 + freq.long_start) / 2
    sub = ((1 - ps) * states.p_sub + freq["sub"]) / 2
    return states.assign(p_start=mixed.fillna(ps),
                         p60=(long_start / mixed.where(mixed.gt(0))).fillna(states.p60),
                         p_sub=(sub / (1 - mixed).where(mixed.lt(1))).fillna(states.p_sub))


def engine_predictions(d, season, gw, cutoff, matchup=None):
    """Reconstruct the existing points engine using only rows available before the week."""
    if season <= players.MINUTES_TRAINED_THROUGH:
        raise ValueError("Audit requires weeks after minutes training")
    past = d.pm.loc[d.pm.kickoff.lt(cutoff) & d.pm.season.eq(season)]
    # The archive does not provide historical flags. Reconstruct the roster and prices
    # from earlier team matches. Use no live news, current penalty order or odds.
    roster = (past.sort_values(["kickoff", "minutes", "team_code"])
              .drop_duplicates("code", keep="last").sort_values("code")
              [["code", "pos", "team_code", "value"]].copy())
    roster["value"] = roster.value.fillna(4.5)
    fx = d.fixtures[d.fixtures.season.eq(season)]
    teams = sorted(set(fx.home_code))
    games = fx.loc[fx.event.eq(gw)]
    fixtures = list(zip(games.home_code, games.away_code))
    promoted = dc.promoted_teams(d.team_matches, season, d.season_order(), teams)
    fitted = dc.fit(d.team_matches, cutoff, teams, promoted)
    rules = simulate.Rules.historical(season)
    factors = players.league_factors(d.pm, d.shots, d.team_matches, cutoff)
    states = players.build_states(d.pm, d.shots, cutoff, roster)

    def run(squad, effect=None):
        return simulate.simulate_gw(squad, fixtures, fitted, factors, rules, 5000,
                                    simulate.MatchSeeds(season, gw), matchup=effect,
                                    track_returns=True)["summary"].set_index("code")

    result = run(states)
    result["attack"] = result.x_goals + result.x_assists
    result["no_defence"] = result.xpts - result.x_clean_sheet - result.x_conceded - result.x_defcon
    targets = ["xpts", "p_return", "p_8plus"]
    metrics = targets + ["exp_minutes", "p_60", "p_play"]
    tactical = run(states, matchup)[targets].add_prefix("role_")
    minutes = run(recent_blend(states, past))[metrics].add_prefix("recent_")
    return result[metrics + ["attack", "no_defence"]].join(tactical).join(minutes).reset_index()


def attach_results(weeks, history):
    """Only attach realised minutes and roles after all week forecasts have been made."""
    keys = SIDE + ["code"]
    actual = history.rename(columns={"event": "gw", "role": "actual_role", "minutes": "played"})
    # A transfer between two clubs could produce more than one fixture in a week.
    actual = actual[keys + ["actual_role", "played"]]
    result = weeks.merge(actual, how="left", on=keys, validate="1:1")
    result["played"] = result.played.fillna(0)
    result["last_five"] = result.minutes / 5
    result["player_only"] = result.base_pick / result.fixture
    result["role_only"] = result.role_pvi / result.fixture
    result["engine_minutes"] = result.rate90 * result.fixture * result.exp_minutes / 90
    result["attack_points"] = result.goals.fillna(0) * result.pos.map({"DEF": 6, "MID": 5, "FWD": 4}) + 3 * result.assists.fillna(0)
    return result


def top(rows, metric):
    return rows.sort_values([metric, "code"], ascending=[False, True]).groupby(TOP).head(3)


def paired(a, b, outcome="points"):
    """Paired resampling unit is a whole gameweek, including all positions."""
    delta = a.groupby(WEEK)[outcome].sum() - b.groupby(WEEK)[outcome].sum()
    samples = np.random.default_rng(7).choice(delta.to_numpy(), (5000, len(delta)))
    lo, hi = np.quantile(samples.mean(axis=1), [0.025, 0.975])
    return f"{delta.mean():+.2f}/week [{lo:+.2f}, {hi:+.2f}] {sum(delta>0)}/{sum(delta==0)}/{sum(delta<0)}"


def compare_loss(df, actual, baseline, challenger, *, root=False):
    """Paired player-weighted loss difference with whole weeks resampled together."""
    errors = df[WEEK].assign(base=(df[baseline] - actual)**2, trial=(df[challenger] - actual)**2, n=1)
    if not np.isfinite(errors[["base", "trial"]].to_numpy()).all():
        raise ValueError("Missing forecast or outcome in paired comparison")
    weeks = errors.groupby(WEEK).sum().to_numpy()

    def loss(totals):
        mse = totals[..., :2] / totals[..., 2:]
        return np.sqrt(mse) if root else mse

    idx = np.random.default_rng(7).integers(len(weeks), size=(5000, len(weeks)))
    sample = loss(weeks[idx].sum(axis=1))
    lo, hi = np.quantile(sample[:, 1] - sample[:, 0], [.025, .975])
    base, trial = loss(weeks.sum(axis=0))
    return base, trial, lo, hi


def validation(df):
    for metric, target in (("exp_minutes", df.played), ("p_play", df.played.gt(0)),
                           ("p_60", df.played.ge(60)), ("xpts", df.points),
                           ("p_return", df.returned), ("p_8plus", df.haul)):
        root = metric in {"exp_minutes", "xpts"}
        for prefix in ("recent_", "role_"):
            candidate = prefix + metric
            if candidate not in df:
                continue
            base, trial, lo, hi = compare_loss(df, target, metric, candidate, root=root)
            print("LOSS", candidate, "RMSE" if root else "Brier",
                  f"{base:.7f} -> {trial:.7f} change {trial-base:+.7f} [{lo:+.7f}, {hi:+.7f}]")
    for metric, target in (("p_play", df.played.gt(0)), ("p_60", df.played.ge(60)),
                           ("p_return", df.returned), ("p_8plus", df.haul)):
        print("CAL", metric, "base / recent / observed", df[metric].mean(),
              df["recent_" + metric].mean(), target.mean())
    # The observed labels here only diagnose losses after forecasting.
    bucket = np.select([df.played.eq(0), df.played.lt(60), df.actual_role.isna(),
                        df.actual_role.ne(df.role).fillna(False).to_numpy(dtype=bool)],
                       ["missed", "short", "unknown slot", "role changed"], default="role matched")
    for label, part in df.groupby(bucket):
        print("ERROR", label, len(part), "projected / actual minutes, points, total squared points error",
              part.exp_minutes.mean(), part.played.mean(), part.xpts.mean(), part.points.mean(),
              ((part.xpts - part.points)**2).sum())


def diagnostics(df):
    validation(df)
    print("AUDIT top three per position. Total, goal+assist points, returns, hauls, DNP, under60, by position")
    picks = {}
    for metric in ("fixture", "role_only", "crossing_pvi", "rate90", "player_only", "base_pick", "crossing_pick",
                   "engine_minutes", "attack", "no_defence", "xpts", "p_8plus", "recent_xpts", "role_xpts",
                   "recent_p_8plus", "role_p_8plus"):
        p = picks[metric] = top(df, metric)
        print(metric, int(p.points.sum()), int(p.attack_points.sum()), int(p.returned.sum()), int(p.haul.sum()),
              p.played.eq(0).sum(), p.played.lt(60).sum(), p.groupby("pos").points.sum().to_dict())
    for a, b in (("base_pick", "player_only"), ("base_pick", "crossing_pvi"), ("crossing_pick", "base_pick"),
                 ("engine_minutes", "base_pick"), ("xpts", "attack"), ("xpts", "no_defence"),
                 ("xpts", "base_pick"), ("xpts", "crossing_pvi"), ("p_8plus", "xpts"),
                 ("role_xpts", "xpts"), ("recent_xpts", "xpts")):
        print("Paired", a, "vs", b, paired(picks[a], picks[b]))
    for metric, control in (("p_8plus", "xpts"), ("role_p_8plus", "p_8plus"), ("recent_p_8plus", "p_8plus")):
        print("Paired hauls", metric, "vs", control, paired(picks[metric], picks[control], "haul"))
    print("AUDIT minutes", len(df), "zero", df.played.eq(0).sum(), "below60", df.played.lt(60).sum(),
          "MAE last five / engine", round((df.played - df.last_five).abs().mean(), 2),
          round((df.played - df.exp_minutes).abs().mean(), 2))
    print("AUDIT role accuracy among starters with slot",
          df.loc[df.actual_role.notna(), "role"].eq(df.actual_role.dropna()).mean())
    print("AUDIT position, n, actual mins, p60 predicted / observed, missed games predicted / observed, role accuracy")
    for pos, group in df.groupby("pos"):
        starters = group.dropna(subset=["actual_role"])
        print(pos, len(group), group.played.mean(), group.p_60.mean(), group.played.ge(60).mean(),
              1-group.p_play.mean(), group.played.eq(0).mean(), starters.role.eq(starters.actual_role).mean())
    # Per-player forecast variation and realised returns in games with the strongest vs weakest signals.
    # Use players with four or more eligible weeks in one season. Each player contributes one pair.
    by = ["season", "code"]
    regular = df[df.groupby(by).code.transform("size") >= 4]
    for column in ("fixture", "crossing_pvi", "role_only"):
        ordered = regular.sort_values([column, "gw"])
        low = ordered.groupby(by).head(1).set_index(by)
        high = ordered.groupby(by).tail(1).set_index(by)
        mask = high[column].gt(low[column])
        cols = ["points", "returned", "threat", "played"]
        print("Same player", column, mask.sum(), "high", high.loc[mask, cols].mean().round(4).to_dict(),
              "low", low.loc[mask, cols].mean().round(4).to_dict())
    # Scale-free check: the raw base_pick is not calibrated in FPL points.
    print("AUDIT within-gameweek ranking correlations with points / returns / threat")
    for col in ("fixture", "role_only", "crossing_pvi", "player_only", "base_pick", "crossing_pick", "xpts"):
        rank = df.groupby(TOP)[[col, "points", "returned", "threat"]].rank(pct=True)
        print(col, rank.corr()[col].iloc[1:].round(4).to_list())
    print("AUDIT forecast MAE", (df.xpts - df.points).abs().mean(), "errors due to DNP",
          df.loc[df.played.eq(0), "xpts"].sum() / (df.xpts - df.points).abs().sum())
    print("AUDIT xP vs actual by projected bucket")
    print(df.groupby(pd.cut(df.xpts, [0,2,3,4,5,6,20]), observed=True).agg(
        n=("code", "size"), predicted=("xpts", "mean"), actual=("points", "mean"),
        expected8=("p_8plus", "mean"), hit8=("haul", "mean")).round(3).to_string())


def audit(d, history, scores, effects):
    by_week = effects.groupby(WEEK)
    weeks = []
    for (season, gw), rows in scores.groupby(WEEK):
        # The simulator already models fixture strength. Apply only the residual role signal.
        week = by_week.get_group((season, gw))
        matchup = {(r.code, r.opp_code): r.role_factor for r in week.itertuples()}
        pred = engine_predictions(d, season, int(gw), rows.deadline.iloc[0], matchup)
        combined = rows.merge(pred, how="left", on="code", validate="1:1")
        if combined.xpts.isna().any():
            raise ValueError("Incomplete engine coverage")
        weeks.append(combined)
    df = attach_results(pd.concat(weeks, ignore_index=True), history)
    for season, rows in df.groupby("season"):
        print("AUDIT", season)
        diagnostics(rows)
    print("AUDIT all seasons")
    diagnostics(df)
