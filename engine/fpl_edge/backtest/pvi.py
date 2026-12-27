"""Offline PVI replay. Reads the existing engine cache and optionally writes research scores."""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from ..models import data, dixon_coles as dc, roles, vulnerability as v
from ..store import Store
from ..teams import code_for


def lineups(store, fixtures):
    """Resolve each starter's recorded position using match and player IDs, never names."""
    lu = store.read("fm_lineups")
    pm = store.read("fm_player_match")
    mt = store.read("fm_matches")
    mt = mt.assign(home_code=mt.home_name.map(code_for), away_code=mt.away_name.map(code_for))
    keys = ["season", "home_code", "away_code"]
    mt = mt.merge(fixtures[keys + ["fixture"]], on=keys, validate="1:1")
    keys = ["season", "match_id", "player_fm"]
    starters = lu.loc[lu.started].merge(pm[keys + ["opta"]], on=keys, validate="1:1")
    starters = starters.merge(mt[["match_id", "season", "fixture"]], on=["match_id", "season"], validate="m:1")
    starters["code"] = pd.to_numeric(starters.opta, errors="coerce")
    return starters.dropna(subset=["code"])


PICKS = {"fixture": "base_pick", "style": "style_pick", "role_pvi": "role_pick", "split_pvi": "split_pick"}
METHODS = [*PICKS, *PICKS.values()]


def forecast(d, history, season, cutoff, fixtures):
    """No target-week team selection, player minutes, availability or points enter this step."""
    teams = sorted(set(d.fixtures.loc[d.fixtures.season.eq(season), "home_code"]))
    promoted = dc.promoted_teams(d.team_matches, season, d.season_order(), teams)
    fitted = dc.fit(d.team_matches, cutoff, teams, promoted)
    rate = v.conceded_rates(fitted, teams)
    rows = roles.forecasts(history, cutoff, season, fixtures)
    teams_v = v.team_profiles(d.shots, d.pm, cutoff, teams)
    pp = v.player_profiles(d.shots, cutoff, sorted(rows.code.unique()))
    rows["fixture"] = [rate[(p.opp_code, not p.home)] for p in rows.itertuples()]
    rows["style"] = rows.fixture * [v.matchup(pp.loc[p.code], teams_v[p.opp_code])[0]
                                    for p in rows.itertuples()]
    rows["role_pvi"] = rows.fixture * rows.role_factor
    rows["split_pvi"] = rows.fixture * rows.split_factor
    for model, pick in PICKS.items():
        rows[pick] = rows[model] * rows.rate90 * rows.minutes / 450
    return rows


def outcomes(rows, actual):
    # Exclude double fixtures from single-fixture comparisons, not players who sat out.
    single = rows.loc[~rows.code.duplicated(keep=False) & rows.minutes.ge(270)].copy()
    keys = ["code", "team_code", "opp_code"]
    obs = actual[keys + ["points", "goals", "assists", "threat"]]
    single = single.merge(obs, how="left", on=keys, validate="1:1")
    single["returned"] = (single.goals + single.assists).gt(0)
    single["haul"] = single.points.ge(8)
    single["missing"] = single.points.isna()
    single[["points", "threat"]] = single[["points", "threat"]].fillna(0)
    return single


def summarize(frame):
    print("Eligible player-weeks", len(frame), "unmatched", int(frame.missing.sum()))
    keys = ["season", "gw", "team_code", "opp_code"]
    losses, points = {}, {}
    print("method picks points returns hauls share_cross_entropy")
    for model in METHODS:
        picks = (frame.sort_values([model, "code"], ascending=[False, True])
                 .groupby(["season", "gw", "pos"]).head(3))
        points[model] = picks.groupby(["season", "gw"]).points.sum()
        ce = "-"
        if model.endswith("_pick"):
            share = frame[model] / frame.groupby(keys)[model].transform("sum")
            losses[model] = -frame.threat * np.log(share)
            ce = round(float(losses[model].sum() / frame.threat.sum()), 6)
        print(model, len(picks), int(picks.points.sum()), int(picks.returned.sum()), int(picks.haul.sum()), ce)

    for control, candidate in (("role_pvi", "split_pvi"), ("role_pick", "split_pick")):
        delta = points[candidate] - points[control]
        print(candidate, "weeks ahead / tied / behind", (delta > 0).sum(), (delta == 0).sum(), (delta < 0).sum())
    # Resample whole weeks so each fixture and its teammates stay together.
    for control, candidate in (("base_pick", "role_pick"), ("role_pick", "split_pick")):
        improvement = losses[control] - losses[candidate]
        weekly = frame.assign(gain=improvement).groupby(["season", "gw"])[["gain", "threat"]].sum()
        sample = np.random.default_rng(7).integers(len(weekly), size=(2000, len(weekly)))
        gains, mass = weekly.to_numpy()[sample].sum(axis=1).T
        low, high = np.quantile(gains / mass, [0.025, 0.975])
        print(f"{candidate} gain over {control}, week bootstrap 95% interval [{low:.6f}, {high:.6f}]")


def replay(d, history, season):
    """Completed single-fixture evaluations plus a separate prospective snapshot."""
    calendar = d.events.loc[d.events.season.eq(season)]
    official = {e["id"]: e for e in d.bootstrap["events"]}
    for event in calendar.itertuples():
        gw = int(event.event)
        cutoff = event.deadline
        fx = d.fixtures.loc[d.fixtures.season.eq(season) & d.fixtures.event.eq(gw)]
        if gw < 6 or fx.empty or pd.isna(cutoff) or not fx.kickoff.ge(cutoff).all():
            continue
        upcoming = season == d.season and official[gw]["is_next"]
        if not upcoming and (not fx.finished.all() or (season == d.season and not official[gw]["finished"])):
            continue
        fixtures = list(zip(fx.home_code, fx.away_code))
        rows = forecast(d, history, season, cutoff, fixtures)
        rows = rows.assign(season=season, gw=gw, deadline=cutoff, upcoming=upcoming)
        actual = history.loc[history.season.eq(season) & history.event.eq(gw)]
        yield rows, None if upcoming else outcomes(rows, actual)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scores", type=Path, help="Save model rankings by player code, separately from web data")
    args = parser.parse_args()
    store = Store()
    d = data.load(store)
    lu = lineups(store, d.fixtures)
    pm = d.pm.loc[d.pm.season.isin(lu.season.unique())]
    history = roles.observations(pm, lu)
    print("Identified starts and usable starts per season")
    print(history.groupby("season")[["role", "expected"]].count())
    forecasts, scored = [], []
    for season in sorted(lu.season.unique()):
        results = []
        for scores, actual in replay(d, history, season):
            forecasts.append(scores)
            if actual is not None:
                results.append(actual)
        if results:
            print(season, len(results), "finished weeks")
            scored.extend(results)
            summarize(pd.concat(results, ignore_index=True))
    if scored:
        print("All seasons")
        summarize(pd.concat(scored, ignore_index=True))
    if not forecasts:
        raise ValueError("No eligible gameweeks in cache")
    if args.scores:
        columns = ["season", "gw", "deadline", "upcoming", "code", "team_code", "opp_code", "home",
                   "pos", "role", "role_factor", "open_play", "set_piece", "shot_share", "set_share",
                   "split_factor", "eligible", *METHODS]
        df = pd.concat(forecasts, ignore_index=True)
        df["eligible"] = df.minutes.ge(270) & ~df.duplicated(["season", "gw", "code"], keep=False)
        df[columns].to_csv(args.scores, index=False, float_format="%.9g")


if __name__ == "__main__":
    main()
