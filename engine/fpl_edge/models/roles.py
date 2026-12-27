"""Research only. Estimate how a defence redistributes chances among starting roles."""
from __future__ import annotations

import logging

import numpy as np
import pandas as pd

# Tactical slots, not FPL positions. Keep the two wide lanes separate without
# assuming a camera orientation. Narrow forwards in a pair share the striker role.
SLOTS = {
    "CB": (33, 34, 35, 36, 37), "FB1": (32,), "FB2": (38,),
    "WB1": (51, 71), "WB2": (59, 79),
    "CM": (63, 64, 65, 66, 67, 73, 74, 75, 76, 77),
    "AM": (84, 85, 86, 95), "ST": (104, 105, 106, 115),
    "W1": (72, 82, 83, 103), "W2": (78, 87, 88, 107),
}
SLOT = {i: role for role, ids in SLOTS.items() for i in ids}
KEY = ["season", "fixture", "code"]
MATCH = ["season", "fixture", "team_code"]
# Fixed weak priors in expected goal involvements per 90, excluding penalty shots.
PRIOR = {"DEF": 0.12, "MID": 0.30, "FWD": 0.45}
DELIVERY = ["chances_created", "crosses_att", "crosses_acc"]


def role_labels(lineups: pd.DataFrame) -> pd.DataFrame:
    """Wide midfielders outside a three-man defence are treated as wingbacks."""
    p = pd.to_numeric(lineups.position_id, errors="coerce")
    role = p.map(SLOT)
    three = lineups.formation.str.startswith("3-", na=False)
    for lane, slot in enumerate((62, 68), 1):
        role.loc[p.eq(slot)] = np.where(three, f"WB{lane}", f"W{lane}")[p.eq(slot)]
    return lineups[KEY].assign(role=role)


def observations(pm: pd.DataFrame, lineups: pd.DataFrame) -> pd.DataFrame:
    """Chronological history. No shot is a zero, no known role is missing.

    The prior threat of each historical attacker only uses his earlier matches.
    Compare historical starters' shares within the same side and fixture, so
    a stronger attack, home advantage or a 5-0 doesn't inflate every role.
    """
    # Archived transfers can have both a zero-minute squad row and an appearance.
    # Never choose between conflicting appearances or infer a club from two unused rows.
    h = pm.loc[pm.pos.isin(PRIOR)]
    cols = KEY + ["team_code", "opp_code", "kickoff", "pos", "minutes", "npxg", "xa"]
    cols.extend(c for c in ("npxg_shot", "sp_xg", "points", "goals", "assists", "event") if c in h)
    h = h.reindex(columns=cols + DELIVERY).drop_duplicates()
    played = h.groupby(KEY).minutes.transform("max").gt(0)
    h = h.loc[~played | h.minutes.gt(0)]
    ambiguous = h.duplicated(KEY, keep=False)
    if ambiguous.any():
        logging.warning("Excluded %d ambiguous player-match rows", ambiguous.sum())
    h = h.loc[~ambiguous].merge(role_labels(lineups), how="left", on=KEY, validate="1:1")
    h = h.sort_values(["kickoff", "code", "fixture"]).reset_index(drop=True)
    h["threat"] = h.npxg + h.xa
    h["exposure"] = h.minutes / 90
    # Current-season and previous-season Opta coverage is required for this experiment.
    if h.loc[h.minutes.gt(0), "threat"].isna().any():
        raise ValueError("Missing chance data for a player with minutes")
    h["threat"] = h.threat.fillna(0)
    past = h.groupby("code")[["threat", "exposure"]].cumsum() - h[["threat", "exposure"]]
    rate = (past.threat + 6 * h.pos.map(PRIOR)) / (past.exposure + 6)
    h["weight"] = rate * h.exposure
    # Only compare full outfield lineups. Unknown slots do not become zero chance games.
    known = h.role.notna() & h.minutes.gt(0)
    complete = h.assign(known=known).groupby(MATCH).known.transform("sum").eq(10)
    starters = h.loc[known & complete]
    totals = starters.groupby(MATCH)[["threat", "weight"]].transform("sum")
    h["expected"] = starters.weight * totals.threat / totals.weight
    return _creation_history(_shot_phases(h, past.exposure))


def _creation_history(h: pd.DataFrame) -> pd.DataFrame:
    """Compute expected opportunities before each game, using the historical minutes faced."""
    if (h[DELIVERY] < 0).any().any() or h.crosses_acc.gt(h.crosses_att).any():
        raise ValueError("Invalid chance or cross counts")
    # A missing provider row is not evidence that a player made zero crosses.
    covered = h[DELIVERY].notna().all(axis=1)
    cols = ["xa", "exposure", *DELIVERY]
    stats = h[cols].where(covered, 0)
    past = stats.groupby(h.code).cumsum() - stats
    h["delivery_exposure"] = stats.exposure
    # Include true zeroes. Compare shares only for complete outfield starting tens.
    ok = h.expected.notna() & covered
    starters = ok & ok.groupby([h[k] for k in MATCH]).transform("sum").eq(10)
    minutes = h.exposure.where(starters) / (past.exposure + 6)
    # Scale each player's prior rate to the actual opportunity volume on his side.
    for col, prior in (("xa", 0.1), ("chances_created", 1), ("crosses_att", 2)):
        weights = minutes * (past[col] + 6 * prior)
        grouping = [h[k] for k in MATCH]
        total = h[col].where(starters).groupby(grouping).transform("sum")
        h["expected_" + col] = weights * total / weights.groupby(grouping).transform("sum")
    # Compare completions with expected attempts times the crosser's prior success rate.
    h["expected_crosses_acc"] = h.expected_crosses_att * (past.crosses_acc + 4) / (past.crosses_att + 20)
    return h


def _delivery_factors(hist, w, pooled):
    """Same opponent and starting slot as the shooting model. Fall back to the pooled
    role factor when the auxiliary feed provides no evidence for this role."""
    valid = hist.expected_xa.notna()
    group = [hist.opp_code, hist.role]

    def ratio(metric, prior):
        expected = hist["expected_" + metric]
        baseline = (w * expected).groupby(group).sum()
        actual = (w * hist[metric].where(valid)).groupby(group).sum()
        raw = ((actual + prior) / (baseline + prior)).clip(0.75, 1.25)
        return raw.where(baseline.gt(0), pooled)

    creation = 0.5 * (ratio("xa", 3) + ratio("chances_created", 30))
    return creation, ratio("crosses_acc", 12)


def _shot_phases(h: pd.DataFrame, past_exposure: pd.Series) -> pd.DataFrame:
    """Use shot-feed proportions, preserving the existing non-penalty xG scale."""
    # The two feeds have different xG estimates. Unlinked shots and xA stay pooled.
    shot = h.npxg_shot.fillna(0)
    sp = h.sp_xg.fillna(0)
    if ((sp < 0) | (shot < 0) | (sp > shot + 1e-8)).any():
        raise ValueError("Invalid set-piece xG within non-penalty shots")
    h["tagged"] = h.npxg.where(shot.gt(0), 0).fillna(0)
    h["dead"] = h.tagged * (sp / shot.where(shot.gt(0))).fillna(0).clip(0, 1)
    # What mix of shooters did the defence face? Estimate volume and style from
    # earlier games only. One xG of prior mass, 25% from dead balls.
    cols = ["tagged", "dead"]
    prior = h.groupby("code")[cols].cumsum() - h[cols]
    exposure = h.exposure / (past_exposure + 6)
    h["shot_weight"] = exposure * (prior.tagged + 1)
    h["dead_weight"] = exposure * (prior.dead + 0.25)
    return h


def defence(history: pd.DataFrame, cutoff: pd.Timestamp) -> pd.DataFrame:
    """Opponent-by-role observed vs expected chance volume. Shrink low exposure toward 1."""
    hist = history.loc[history.expected.notna() & history.kickoff.lt(cutoff)].copy()
    w = 0.5 ** ((cutoff - hist.kickoff).dt.total_seconds() / (120 * 86400))
    hist["actual"] = w * hist.threat
    hist["baseline"] = w * hist.expected
    table = hist.groupby(["opp_code", "role"]).agg(
        actual=("actual", "sum"), baseline=("baseline", "sum"), starts=("code", "size"))
    table["factor"] = ((table.actual + 6) / (table.baseline + 6)).clip(0.75, 1.25)
    # Split the *mix* of non-penalty shots within each opponent and role.
    # Preserve the pooled rating for a player with the expected shot mix.
    cols = ["tagged", "dead", "shot_weight", "dead_weight"]
    phases = hist[cols].mul(w, axis=0).groupby([hist.opp_code, hist.role]).sum()
    ref = phases.dead_weight / phases.shot_weight
    shift = (phases.dead - ref * phases.tagged) / (phases.tagged + 6)
    # Cap both relative changes together so they still cancel at the reference mix.
    bound = 0.25 * np.minimum(ref, 1 - ref)
    shift = shift.clip(-bound, bound)
    table["set_piece"] = 1 + shift / ref
    table["open_play"] = 1 - shift / (1 - ref)
    table["creation"], table["crossing"] = _delivery_factors(hist, w, table.factor)
    return table


def forecasts(history: pd.DataFrame, cutoff: pd.Timestamp, season: str, fixtures: list[tuple[int, int]]) -> pd.DataFrame:
    """One row per player-fixture. Only the schedule is required for the upcoming week."""
    h = history.loc[history.kickoff.lt(cutoff)]
    current = h.loc[h.season.eq(season)]
    recent = current.groupby("code").tail(5)
    players = recent.groupby("code").agg(team_code=("team_code", "last"), pos=("pos", "last"),
                                         minutes=("minutes", "sum"))
    cols = ["threat", "exposure", "tagged", "dead", "xa", "crosses_att", "delivery_exposure"]
    volume = h.groupby("code").tail(20).groupby("code")[cols].sum()
    players["xa_share"] = (volume.xa / volume.threat.where(volume.threat.gt(0))).fillna(0)
    players["xa90"] = (volume.xa + 0.6) / (volume.exposure + 6)
    # Crossing reliance proxy, not a measured fraction of xA from crosses.
    players["cross_weight"] = volume.crosses_att / (volume.crosses_att + 3 * (volume.delivery_exposure + 2))
    players["set_share"] = (volume.dead + 0.25) / (volume.tagged + 1)
    players["shot_share"] = (volume.tagged / volume.threat.where(volume.threat.gt(0))).fillna(0)
    players["rate90"] = (volume.threat + 6 * players.pos.map(PRIOR)) / (volume.exposure + 6)
    # Each side of a double gets a separate forecast.
    schedule = [(team, opp, team == home) for home, away in fixtures for team, opp in ((home, away), (away, home))]
    games = pd.DataFrame(schedule, columns=["team_code", "opp_code", "home"])
    rows = players.reset_index().merge(games, on="team_code")
    table = defence(h, cutoff)
    # Prefer recent starts at the current club. A new or uncertain role has a smaller effect.
    starts = h.loc[h.role.notna()].groupby(["code", "team_code"]).tail(5).copy()
    starts["w"] = 0.5 ** ((cutoff - starts.kickoff).dt.total_seconds() / (45 * 86400))
    mix = starts.groupby(["code", "team_code", "role"]).w.sum().reset_index()
    match = rows.merge(mix, on=["code", "team_code"]).join(table, on=["opp_code", "role"])
    signals = ["factor", "open_play", "set_piece", "creation", "crossing"]
    for col in signals:
        match[col] = match.w * (match[col].fillna(1) - 1)
    keys = ["code", "opp_code", "home"]
    effect = match.groupby(keys)[[*signals, "w"]].sum()
    for col in signals:
        effect[col] = 1 + effect[col] / (effect.w + 1)
    likely = mix.sort_values(["w", "role"]).drop_duplicates(["code", "team_code"], keep="last")
    rows = rows.merge(likely[["code", "team_code", "role"]], on=["code", "team_code"], how="left")
    factors = effect.drop(columns="w").rename(columns={"factor": "role_factor"})
    rows = rows.join(factors, on=keys).fillna(dict.fromkeys(factors.columns, 1.0))
    # Only the tagged shooting share is adjusted. Match-level xA has no phase label.
    tilt = rows.set_share * (rows.set_piece - 1) + (1 - rows.set_share) * (rows.open_play - 1)
    rows["split_factor"] = rows.role_factor * (1 + rows.shot_share * tilt)
    # Replace only the expected-assist component. The combined model partitions
    # it between the two signals rather than applying both to the same chances.
    rows["creation_delta"] = rows.xa_share * (rows.creation - rows.role_factor)
    rows["crossing_delta"] = rows.xa_share * rows.cross_weight * (rows.crossing - rows.role_factor)
    rows["combined_delta"] = (1 - rows.cross_weight) * rows.creation_delta + rows.crossing_delta
    return rows
