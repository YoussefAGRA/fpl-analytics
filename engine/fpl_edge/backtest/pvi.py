"""Offline positional coverage audit. Only reads the existing engine cache."""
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


METHODS = ["fixture", "style", "role_pvi", "base_pick", "style_pick", "role_pick"]


def forecast(d, history, cutoff, fixtures):
    """No target-week team selection, player minutes, availability or points enter this step."""
    season = d.season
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
    for model, pick in zip(METHODS[:3], METHODS[3:]):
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
    keys = ["gw", "team_code", "opp_code"]
    print("method picks points returns hauls share_cross_entropy")
    for model in METHODS:
        picks = (frame.sort_values([model, "code"], ascending=[False, True])
                 .groupby(["gw", "pos"]).head(3))
        ce = "-"
        if model.endswith("_pick"):
            share = frame[model] / frame.groupby(keys)[model].transform("sum")
            ce = round(float(-(frame.threat * np.log(share)).sum() / frame.threat.sum()), 6)
        print(model, len(picks), int(picks.points.sum()), int(picks.returned.sum()), int(picks.haul.sum()), ce)


def main():
    store = Store()
    d = data.load(store)
    lu = lineups(store, d.fixtures)
    pm = d.pm.loc[d.pm.season.isin(lu.season.unique())]
    history = roles.observations(pm, lu)
    print("Identified starts and usable starts per season")
    print(history.groupby("season")[["role", "expected"]].count())
    results = []
    calendar = d.events.loc[d.events.season.eq(d.season)].set_index("event")
    for event in d.bootstrap["events"]:
        gw = event["id"]
        if gw < 6 or not (event["finished"] or event["is_next"]):
            continue
        fx = d.fixtures.loc[d.fixtures.season.eq(d.season) & d.fixtures.event.eq(gw)]
        cutoff = calendar.at[gw, "deadline"]
        if fx.empty or pd.isna(cutoff) or not fx.kickoff.ge(cutoff).all():
            continue
        fixtures = list(zip(fx.home_code, fx.away_code))
        rows = forecast(d, history, cutoff, fixtures)
        if 12 <= gw <= 16 or event["is_next"]:
            for r in rows.itertuples():
                print("PVI", gw, r.code, r.role, *(round(getattr(r, k), 6) for k in METHODS))
        if event["finished"] and fx.finished.all():
            actual = history.loc[history.season.eq(d.season) & history.event.eq(gw)]
            results.append(outcomes(rows, actual).assign(gw=gw))
    summarize(pd.concat(results, ignore_index=True))


if __name__ == "__main__":
    main()
