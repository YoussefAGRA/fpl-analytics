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
    cols.extend(c for c in ("points", "goals", "assists", "event") if c in h)
    h = h[cols].drop_duplicates()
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
    return table


def forecasts(history: pd.DataFrame, cutoff: pd.Timestamp, season: str, fixtures: list[tuple[int, int]]) -> pd.DataFrame:
    """One row per player-fixture. Only the schedule is required for the upcoming week."""
    h = history.loc[history.kickoff.lt(cutoff)]
    current = h.loc[h.season.eq(season)]
    recent = current.groupby("code").tail(5)
    players = recent.groupby("code").agg(team_code=("team_code", "last"), pos=("pos", "last"),
                                         minutes=("minutes", "sum"))
    volume = h.groupby("code").tail(20).groupby("code")[["threat", "exposure"]].sum()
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
    match["effect"] = match.w * (match.factor.fillna(1) - 1)
    keys = ["code", "opp_code", "home"]
    effect = match.groupby(keys)[["effect", "w"]].sum()
    effect["role_factor"] = 1 + effect.effect / (effect.w + 1)
    likely = mix.sort_values(["w", "role"]).drop_duplicates(["code", "team_code"], keep="last")
    rows = rows.merge(likely[["code", "team_code", "role"]], on=["code", "team_code"], how="left")
    rows = rows.join(effect.role_factor, on=keys)
    rows["role_factor"] = rows.role_factor.fillna(1.0)
    return rows
