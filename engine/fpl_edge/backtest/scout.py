"""Compare the Scout chart and model on one ownership-filtered pool per deadline."""
import numpy as np
import pandas as pd

from .. import stages
from ..models import data, dixon_coles as dc, participation, players, simulate, tactical, vulnerability
from ..store import Store
from .availability import weeks


def prior_ownership(history, fixtures, cutoff):
    """Proxy from the latest completed round covering every club once.

    FPL archives selection counts, not a full series of pre-deadline percentages.
    Estimate the manager count using 15 selections per squad. Never use the target
    round's selections or today's popularity to filter past charts.
    """
    rounds = fixtures.groupby("event").kickoff.max().sort_values(ascending=False)
    for gw in rounds[rounds + pd.Timedelta(hours=3) < cutoff].index:
        f = fixtures[fixtures.event.eq(gw)]
        teams = pd.concat([f.home_code, f.away_code])
        if len(teams) != 20 or teams.duplicated().any() or not f.finished.all():
            continue
        counts = history[history.event.eq(gw)].groupby("code").selected.max().dropna()
        if counts.sum() > 0:
            return (1500 * counts / counts.sum()).round(1)
    return pd.Series(dtype=float)


def replay(d):
    since = next(s for s in d.season_order() if s > players.MINUTES_TRAINED_THROUGH)
    for e, games, baseline, x, observed in weeks(d, since=since):
        season, gw, cutoff = e.season, e.event, e.deadline
        if gw < 6:
            continue
        fx = d.fixtures[d.fixtures.season.eq(season)]
        past = d.pm[d.pm.season.eq(season) & d.pm.kickoff.lt(cutoff)]
        own = prior_ownership(past, fx, cutoff)
        if own.empty:
            continue
        teams = sorted(set(fx.home_code))
        promoted = dc.promoted_teams(d.team_matches, season, d.season_order(), teams)
        model = dc.fit(d.team_matches, cutoff, teams, promoted)
        states = participation.apply(baseline, x, participation.COEFFICIENTS)
        pl = states[["code", "team_code", "pos"]].copy()
        pl["id"] = pl.code
        pl["minutes"] = pl.code.map(past.groupby("code").minutes.sum())
        pl["selected_by"] = pl.code.map(own)
        team_fx = {}
        for f in games.itertuples():
            team_fx.setdefault(f.home_code, []).append((f.away_code, True, f.fixture))
            team_fx.setdefault(f.away_code, []).append((f.home_code, False, f.fixture))
        profiles = vulnerability.team_profiles(d.shots, d.pm, cutoff, teams)
        style = vulnerability.player_profiles(d.shots, cutoff, list(pl.code))
        rows = stages.vulnerability_rows(states.set_index("code"), pl, style, profiles, model, teams, team_fx,
                                         shots=d.shots, cutoff=cutoff)
        if not rows:
            continue
        chart = pd.DataFrame(rows).rename(columns={"index": "pvi", "id": "code"})
        chart = chart[~chart.code.duplicated(keep=False)].set_index("code")
        chart = chart.join(pl.set_index("code")[["pos", "minutes", "team_code"]])
        minimum = max(m for m in (0, 180, 450) if m <= chart.minutes.max() / 2)
        chart = chart[chart.minutes.ge(minimum)]
        lf = players.league_factors(d.pm, d.shots, d.team_matches, cutoff)
        pairs = list(zip(games.home_code, games.away_code))
        pred = simulate.simulate_gw(states, pairs, model, lf, simulate.Rules.historical(season),
                                    5000, simulate.MatchSeeds(season, int(gw)), track_returns=True)["summary"]
        chart = chart.join(pred.set_index("code")[["xpts", "p_8plus", "p_return", "exp_minutes", "x_goals", "x_assists"]])
        chart = chart.join(states.set_index("code")[["npxg90", "xa90"]])
        actual = d.pm[d.pm.season.eq(season) & d.pm.event.eq(gw)]
        returns = (actual.goals + actual.assists).gt(0).groupby(actual.code).any()
        chart = chart.join(observed[["points"]], how="inner").join(returns.rename("returned"))
        chart = chart.join(actual.groupby("code").npxg.sum()).fillna({"npxg": 0.0})
        chart = chart.join(actual.groupby("code").xa.sum(min_count=1))
        # Attach outcomes *after* freezing scores. A shotless appearance counts.
        target = d.shots[d.shots.season.eq(season) & d.shots.fixture.isin(games.fixture)]
        target = target[tactical.eligible(target)]
        by_area = target.assign(channel=tactical.channels(target)).groupby(["code", "channel"])
        chart["played"] = observed.minutes
        for metric, values in (("attempts", by_area.size()), ("danger", by_area.xg.sum())):
            chart = chart.join(values.unstack(fill_value=0).reindex(
                index=chart.index, columns=tactical.CHANNELS, fill_value=0).add_prefix(metric + "_"))
        yield chart.assign(season=season, gw=gw, deadline=cutoff, haul=chart.points.ge(8)).reset_index()


def pattern_check(df):
    """Descriptive outcome control. Compare the same shot type for each player
    against their other non-flagged fixtures at that club in the same season.
    The control can include later games and never enters a rating.
    """
    keys = ["season", "team_code", "code"]
    pool = df[df.played.ge(45)]
    flagged = pool[pool.pvi.ge(60)].copy()
    control = pool[pool.pvi.lt(60)].groupby(keys)
    flagged = flagged.join(control.played.sum().rename("minutes_other"), on=keys)
    flagged = flagged[flagged.minutes_other.ge(270)]
    if flagged.empty:
        return
    channel = flagged.tactical.map(lambda row: row["channel"])
    for metric in ["attempts", "danger"]:
        columns = [metric + "_" + area for area in tactical.CHANNELS]
        totals = control[columns].sum()
        matches = flagged[columns]
        reference = flagged[keys].join(totals, on=keys)[columns]
        chosen = matches.columns.get_indexer(metric + "_" + channel)
        idx = np.arange(len(flagged)), chosen
        observed = matches.to_numpy()[idx]
        expected = reference.to_numpy()[idx] * flagged.played / flagged.minutes_other
        rate = 90 / flagged.played.sum()
        print("SCOUT pattern", metric, len(flagged), "observed/control per90",
              round(observed.sum() * rate, 4), round(expected.sum() * rate, 4))


def report(df):
    keys = ["season", "gw", "pos"]
    def summary(label, frame):
        print("SCOUT", label, len(frame), frame.groupby(keys).ngroups, "points/xP, return/prob, haul/prob",
              frame[["points", "xpts", "returned", "p_return", "haul", "p_8plus", "npxg"]].mean().round(4).to_dict())

    summary("all", df)
    pattern_check(df)
    for band, part in df.groupby(pd.cut(df.pvi, [-1, 39, 59, 79, 100]), observed=True):
        summary(str(band), part)
    # Match the number of picks per position, including weeks with fewer than three favourable fixtures.
    for metric in ["fixture_index", "pvi"]:
        counts = df[df[metric].ge(60)].groupby(["season", "gw", "team_code"]).size()
        print("SCOUT", metric, "teams with 5+ flagged", int(counts.ge(5).sum()), "players flagged", counts.sum())
    df = df[df.exp_minutes.ge(45)]
    soft = df[df.pvi.ge(60)]
    quota = soft.groupby(keys).size().clip(upper=3).rename("quota")
    for label, pool, metric in (("legacy", df, "fixture_index"), ("index", df, "pvi"), ("model", df, "xpts"), ("shortlist", soft, "xpts")):
        ranked = pool.sort_values([metric, "code"], ascending=[False, True]).join(quota, on=keys)
        summary(label, ranked[ranked.groupby(keys).cumcount().lt(ranked.quota)])


if __name__ == "__main__":
    scores = pd.concat(replay(data.load(Store())), ignore_index=True)
    print("SCOUT weeks", scores.groupby(["season", "gw"]).ngroups)
    report(scores)
