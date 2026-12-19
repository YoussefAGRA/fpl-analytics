"""Unified analysis tables across seasons and sources.

Conventions
* team / player identity: FPL ``code`` (stable across seasons)
* shot coordinates: x toward the attacked goal (0..1), y across the pitch (0..1) where
  y < 0.5 is the attacker's right (checked empirically: Salah/Saka shoot from y < 0.5)
* xG per player-match: FPL/Opta ``xg`` when the season-GW has it, else shot-based xG
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from ..store import Store
from ..teams import code_for

log = logging.getLogger(__name__)
PEN_XG = 0.79  # Opta penalty xG

BOX_X = 1 - 16.5 / 105
SIX_X = 1 - 5.5 / 105
BOX_HALF_W = 20.16 / 68
SIX_HALF_W = 9.16 / 68
CENTRAL_HALF_W = 0.11

ZONES = ["six", "box_c", "box_r", "box_l", "edge", "outside"]
ZONE_LABEL = {"six": "Six-yard box", "box_c": "Central box", "box_r": "Box, right side", "box_l": "Box, left side",
              "edge": "Edge of the box", "outside": "Long range"}
SET_PIECE = {"corner", "set_piece", "direct_fk"}

# Order of the unified shots: chronological, then every column that can tell two shots apart. The columns left
# out follow from these: opp_code and is_home from fixture and team_code, on_target from outcome, zone and
# in_box from x and y. The sources arrive in no guaranteed order (FotMob matches as SQLite iterates them, the
# rows of the Understat file), yet the order reaches the published shot lists and the floating-point sums.
SHOT_ORDER = ["season", "kickoff", "fixture", "source", "minute", "team_code", "code", "x", "y", "xg", "xgot",
              "body", "situation", "outcome", "player_name", "last_action"]


def sort_shots(shots: pd.DataFrame) -> pd.DataFrame:
    """The same shots always in the same order (SHOT_ORDER, missing values last), whatever order they were read
    in. Nothing is dropped or changed. Rows that tie on every key are identical, so their order cannot matter."""
    return shots.sort_values(SHOT_ORDER, na_position="last", kind="stable").reset_index(drop=True)


def zone_of(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    dy = np.abs(y - 0.5)
    z = np.full(len(x), "outside", dtype=object)
    edge = (x >= 0.72) & (x < BOX_X) & (dy <= 0.2)
    box = (x >= BOX_X) & (dy <= BOX_HALF_W)
    z[edge] = "edge"
    z[box & (y < 0.5)] = "box_r"
    z[box & (y >= 0.5)] = "box_l"
    z[box & (dy <= CENTRAL_HALF_W)] = "box_c"
    z[(x >= SIX_X) & (dy <= SIX_HALF_W)] = "six"
    return z


@dataclass
class Data:
    season: str                 # current season label, e.g. "2026-27"
    fixtures: pd.DataFrame      # all seasons, incl. future current-season fixtures
    pm: pd.DataFrame            # player-match rows (all seasons)
    shots: pd.DataFrame         # unified shots
    team_matches: pd.DataFrame  # finished fixtures with goals and xG per side
    events: pd.DataFrame        # season, event, first_kickoff, deadline
    players: pd.DataFrame       # current FPL players
    teams: pd.DataFrame         # current FPL teams
    bootstrap: dict
    # football-data results with pre-deadline odds (q_*), all seasons; empty when not fetched
    market: pd.DataFrame = field(default_factory=pd.DataFrame)

    def season_order(self) -> list[str]:
        return sorted(self.fixtures["season"].unique())


def _utc(s: pd.Series) -> pd.Series:
    return pd.to_datetime(s, utc=True, errors="coerce")


def unrecorded_starts_as_missing(pm: pd.DataFrame) -> pd.Series:
    """FPL added `starts` during 2022-23: the first 14 gameweeks of that season say 0 for every player, so
    every starter looked like a substitute. A gameweek where players got minutes but nobody has a start did not
    record starts; its `starts` become missing, and the models fall back on 60+ minutes as a start."""
    played = pm.groupby(["season", "event"])["minutes"].transform(lambda m: (m > 0).any())
    recorded = pm.groupby(["season", "event"])["starts"].transform(lambda s: (s.fillna(0) > 0).any())
    return pm["starts"].where(recorded | ~played)


def unused_player_rows(bs: dict, fixtures: pd.DataFrame, have: set[int], season: str) -> pd.DataFrame:
    """Zero-minute rows for the current-season players who have none.

    The FPL fetch reads element-summary only for players with minutes, while the archived seasons hold a row
    for every squad player in every match. Without these rows an unused player (a third goalkeeper, a youth
    player) would look like a newcomer with no history to the minutes model, instead of a player left out of
    every match. One row per finished match of the player's current team since he joined it
    (``team_join_date``; a signing who has not played yet is not missing the matches before he arrived), in the
    shape of ``fpl_player_gw``."""
    from ..sources.fpl import GW_COLUMNS, POS

    fin = fixtures[(fixtures["season"] == season) & fixtures["finished"] & fixtures["hg"].notna()]
    rows = []
    for e in bs.get("elements", []):
        if e["code"] in have:
            continue
        mine = fin[(fin["home_code"] == e["team_code"]) | (fin["away_code"] == e["team_code"])]
        joined = pd.to_datetime(e.get("team_join_date"), utc=True, errors="coerce")
        if pd.notna(joined):
            mine = mine[pd.to_datetime(mine["kickoff"], utc=True) >= joined]
        for f in mine.itertuples(index=False):
            home = f.home_code == e["team_code"]
            rows.append({
                "season": season, "element": e["id"], "code": e["code"], "pos": POS[e["element_type"]],
                "team_code": e["team_code"], "gw": f.event, "fixture": f.fixture,
                "opponent_team": f.team_a if home else f.team_h, "was_home": bool(home), "kickoff": f.kickoff,
                "minutes": 0, "total_points": 0, "goals_scored": 0, "assists": 0, "clean_sheets": 0,
                "goals_conceded": 0, "saves": 0, "bonus": 0, "bps": 0, "yellow_cards": 0, "red_cards": 0,
                "own_goals": 0, "penalties_missed": 0, "penalties_saved": 0, "starts": 0, "xg": 0.0, "xa": 0.0,
                "xgc": 0.0, "defcon": 0, "value": e["now_cost"] / 10, "selected": None, "transfers_balance": None,
                "team_h_score": f.hg, "team_a_score": f.ag, "xp": None,
            })
    return pd.DataFrame(rows, columns=GW_COLUMNS)


def load(store: Store) -> Data:
    season = max(store.raw_keys("fpl_bootstrap"))
    bs = store.get_raw("fpl_bootstrap", season)
    teams = store.read("fpl_teams")
    players = store.read("fpl_players")
    id2code = dict(zip(teams["id"], teams["code"]))

    # ---------------------------------------------------------------- fixtures
    hf = store.read("hist_fixtures").rename(columns={
        "id": "fixture", "kickoff_time": "kickoff", "team_h_score": "hg", "team_a_score": "ag"})
    cf = store.read("fpl_fixtures").rename(columns={"id": "fixture", "team_h_score": "hg", "team_a_score": "ag"})
    cf = cf.assign(season=season, home_code=cf["team_h"].map(id2code), away_code=cf["team_a"].map(id2code))
    cols = ["season", "fixture", "event", "kickoff", "home_code", "away_code", "hg", "ag", "finished"]
    fixtures = pd.concat([hf[hf["season"] != season][cols], cf[cols]], ignore_index=True)
    fixtures["kickoff"] = _utc(fixtures["kickoff"])
    fixtures["finished"] = fixtures["finished"].astype(str).str.lower().isin(["true", "1"])
    for c in ("home_code", "away_code", "fixture"):
        fixtures[c] = fixtures[c].astype(int)

    # ---------------------------------------------------------------- events / deadlines
    ev = (fixtures.dropna(subset=["event"]).groupby(["season", "event"])["kickoff"].min()
          .rename("first_kickoff").reset_index())
    ev["event"] = ev["event"].astype(int)
    live_dead = {e["id"]: pd.Timestamp(e["deadline_time"]) for e in bs["events"]}
    ev["deadline"] = ev["first_kickoff"] - pd.Timedelta(minutes=90)
    cur = ev["season"] == season
    ev.loc[cur, "deadline"] = ev.loc[cur, "event"].map(live_dead).fillna(ev.loc[cur, "deadline"])

    # ---------------------------------------------------------------- player-match rows
    hist = store.read("hist_player_gw")
    curp = store.read("fpl_player_gw") if store.has("fpl_player_gw") else hist.iloc[:0]
    cfx = cf.assign(finished=cf["finished"].astype(str).str.lower().isin(["true", "1"]))
    unused = unused_player_rows(bs, cfx, set(curp["code"].astype(int)), season)
    pm = pd.concat([hist[hist["season"] != season], curp, unused], ignore_index=True)
    pm = pm.rename(columns={"gw": "event", "goals_scored": "goals", "total_points": "points",
                            "clean_sheets": "cs", "goals_conceded": "gc", "yellow_cards": "yc", "red_cards": "rc",
                            "own_goals": "og", "penalties_missed": "pen_missed", "penalties_saved": "pen_saved"})
    pm = pm.drop(columns=[c for c in ("team_code", "opp_code", "kickoff") if c in pm.columns])
    pm = pm.merge(fixtures[["season", "fixture", "kickoff", "home_code", "away_code"]], on=["season", "fixture"], how="inner")
    home = pm["was_home"].astype(bool)
    pm["team_code"] = np.where(home, pm["home_code"], pm["away_code"]).astype(int)
    pm["opp_code"] = np.where(home, pm["away_code"], pm["home_code"]).astype(int)
    pm = pm.drop(columns=["home_code", "away_code", "opponent_team"], errors="ignore")
    for c in ("minutes", "points", "goals", "assists", "cs", "gc", "saves", "bonus", "bps", "yc", "rc", "og",
              "pen_missed", "pen_saved", "starts", "xg", "xa", "xgc", "defcon", "value", "selected", "xp"):
        pm[c] = pd.to_numeric(pm[c], errors="coerce")
    pm["code"] = pm["code"].astype(int)
    pm["event"] = pm["event"].astype(int)
    pm["starts"] = unrecorded_starts_as_missing(pm)

    # ---------------------------------------------------------------- shots
    shots = _unified_shots(store, fixtures)
    agg = _shot_aggregates(shots)
    pm = pm.merge(agg, on=["season", "fixture", "code"], how="left")
    for c in agg.columns:
        if c not in ("season", "fixture", "code"):
            pm[c] = pm[c].fillna(0.0)

    # FPL/Opta xG available for this season-GW? (2022-23 only from mid-season)
    gw_xg = pm.groupby(["season", "event"])["xg"].transform("sum")
    pm["opta_ok"] = gw_xg > 3
    pm["npxg"] = np.where(pm["opta_ok"], np.maximum(pm["xg"] - PEN_XG * pm["pen_shots"], 0), pm["npxg_shot"])
    pm.loc[~pm["opta_ok"], "xa"] = np.nan

    # FotMob per-player extras (2025-26 onwards)
    pm = pm.merge(_fotmob_extras(store, fixtures), on=["season", "fixture", "code"], how="left")

    # ---------------------------------------------------------------- team matches (for Dixon-Coles)
    txg = pm.groupby(["season", "fixture", "team_code"])["xg"].sum().rename("xg_opta")
    sxg = (shots[shots["outcome"] != "own_goal"].groupby(["season", "fixture", "team_code"])["xg"].sum()
           .rename("xg_shot"))
    tx = pd.concat([txg, sxg], axis=1).reset_index()
    tx["team_xg"] = np.where(tx["xg_opta"] > 0.05, tx["xg_opta"], tx["xg_shot"])
    fin = fixtures[fixtures["finished"] & fixtures["hg"].notna()].copy()
    m = fin.merge(tx.rename(columns={"team_code": "home_code", "team_xg": "hxg"})[["season", "fixture", "home_code", "hxg"]],
                  on=["season", "fixture", "home_code"], how="left")
    m = m.merge(tx.rename(columns={"team_code": "away_code", "team_xg": "axg"})[["season", "fixture", "away_code", "axg"]],
                on=["season", "fixture", "away_code"], how="left")
    m["hxg"] = m["hxg"].fillna(m["hg"])
    m["axg"] = m["axg"].fillna(m["ag"])
    team_matches = m.sort_values("kickoff").reset_index(drop=True)

    log.info("data: %d fixtures, %d player-match rows, %d shots, %d finished team matches",
             len(fixtures), len(pm), len(shots), len(team_matches))
    market = store.read("fd_results") if store.has("fd_results") else pd.DataFrame()
    return Data(season, fixtures, pm, shots, team_matches, ev, players, teams, bs, market)


def _unified_shots(store: Store, fixtures: pd.DataFrame) -> pd.DataFrame:
    key = fixtures.set_index(["season", "home_code", "away_code"])[["fixture", "kickoff"]]
    frames = []
    if store.has("us_shots"):
        us = store.read("us_shots")
        us = us[us["team_code"].notna() & us["opp_code"].notna()].copy()
        us["code"] = pd.to_numeric(us["code"], errors="coerce")
        frames.append(us.assign(source="understat"))
    if store.has("fm_shots"):
        fm = store.read("fm_shots")
        mt = store.read("fm_matches")
        name = {**dict(zip(mt["home_id"], mt["home_name"])), **dict(zip(mt["away_id"], mt["away_name"]))}
        fm = fm.assign(team_code=fm["team_id"].map(name).map(code_for), opp_code=fm["opp_id"].map(name).map(code_for),
                       code=pd.to_numeric(fm["opta"], errors="coerce"), source="fotmob", last_action=None)
        frames.append(fm)
    cols = ["source", "season", "team_code", "opp_code", "is_home", "code", "player_name", "minute", "x", "y", "xg",
            "xgot", "body", "situation", "outcome", "on_target", "last_action"]
    shots = pd.concat([f[cols] for f in frames], ignore_index=True)
    shots = shots[shots["team_code"].notna() & shots["opp_code"].notna()].copy()
    shots["team_code"] = shots["team_code"].astype(int)
    shots["opp_code"] = shots["opp_code"].astype(int)
    shots["is_home"] = shots["is_home"].astype(bool)
    hc = np.where(shots["is_home"], shots["team_code"], shots["opp_code"])
    ac = np.where(shots["is_home"], shots["opp_code"], shots["team_code"])
    idx = pd.MultiIndex.from_arrays([shots["season"], hc, ac])
    shots["fixture"] = key["fixture"].reindex(idx).to_numpy()
    shots["kickoff"] = key["kickoff"].reindex(idx).to_numpy()
    shots = shots[shots["fixture"].notna()].copy()
    shots["fixture"] = shots["fixture"].astype(int)
    shots["xg"] = pd.to_numeric(shots["xg"], errors="coerce").fillna(0.0)
    shots["xgot"] = pd.to_numeric(shots["xgot"], errors="coerce")
    shots["on_target"] = shots["outcome"].isin(["goal", "saved"])
    shots["zone"] = zone_of(shots["x"].to_numpy(float), shots["y"].to_numpy(float))
    shots["in_box"] = shots["zone"].isin(["six", "box_c", "box_r", "box_l"])
    return sort_shots(shots)


def _shot_aggregates(shots: pd.DataFrame) -> pd.DataFrame:
    s = shots[(shots["outcome"] != "own_goal") & shots["code"].notna()].copy()
    s["code"] = s["code"].astype(int)
    pen = s["situation"] == "penalty"
    g = s.assign(
        n_shots=1, pen_shots=pen.astype(int), pen_goals=(pen & (s["outcome"] == "goal")).astype(int),
        npxg_shot=np.where(pen, 0.0, s["xg"]), np_shots=(~pen).astype(int),
        np_goals=((~pen) & (s["outcome"] == "goal")).astype(int),
        box_shots=((~pen) & s["in_box"]).astype(int), head_shots=(s["body"] == "head").astype(int),
        head_xg=np.where(s["body"] == "head", s["xg"], 0.0),
        sp_xg=np.where(s["situation"].isin(SET_PIECE), s["xg"], 0.0),
        sot=((~pen) & s["on_target"]).astype(int), blocked=(s["outcome"] == "blocked").astype(int),
        woodwork=(s["outcome"] == "post").astype(int), xgot_sum=np.where(pen, 0.0, s["xgot"].fillna(0.0)),
    )
    cols = ["n_shots", "pen_shots", "pen_goals", "npxg_shot", "np_shots", "np_goals", "box_shots", "head_shots",
            "head_xg", "sp_xg", "sot", "blocked", "woodwork", "xgot_sum"]
    return g.groupby(["season", "fixture", "code"])[cols].sum().reset_index()


def _fotmob_extras(store: Store, fixtures: pd.DataFrame) -> pd.DataFrame:
    cols = ["season", "fixture", "code", "box_touches", "chances_created", "crosses_att", "crosses_acc",
            "aerials_won", "aerials_att", "touches", "recoveries", "xgot_faced", "goals_prevented", "rating"]
    if not store.has("fm_player_match"):
        return pd.DataFrame(columns=cols)
    pmf = store.read("fm_player_match")
    mt = store.read("fm_matches")
    mt = mt.assign(home_code=mt["home_name"].map(code_for), away_code=mt["away_name"].map(code_for))
    key = fixtures.set_index(["season", "home_code", "away_code"])["fixture"]
    mt["fixture"] = key.reindex(pd.MultiIndex.from_arrays([mt["season"], mt["home_code"], mt["away_code"]])).to_numpy()
    pmf = pmf.merge(mt[["match_id", "fixture"]], on="match_id", how="inner")
    pmf["code"] = pd.to_numeric(pmf["opta"], errors="coerce")
    pmf = pmf[pmf["code"].notna() & pmf["fixture"].notna()]
    pmf = pmf.assign(code=pmf["code"].astype(int), fixture=pmf["fixture"].astype(int))
    for c in cols[3:]:
        pmf[c] = pd.to_numeric(pmf[c], errors="coerce")
    # FotMob leaves a count out when it is zero (no cross attempted, no aerial duel...): the row exists, so 0
    counts = ["box_touches", "chances_created", "crosses_att", "crosses_acc", "aerials_won", "aerials_att", "touches",
              "recoveries"]
    pmf[counts] = pmf[counts].fillna(0)
    return pmf[cols].drop_duplicates(["season", "fixture", "code"])
