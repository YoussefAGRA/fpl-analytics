"""Understat shot history from the public worldfootballR_data GitHub release (frozen copy).

understat.com itself has been offline since 2 Nov 2026; this archive covers 2014/15-2024/25 in full.
Shots are converted to the unified shot schema shared with FotMob (see ``sources.fotmob``).
"""
from __future__ import annotations

import logging

import pandas as pd

from .. import config
from ..http import Http
from ..link import match_understat
from ..store import Store
from ..teams import code_for
from . import vaastav

log = logging.getLogger(__name__)
URL = "https://github.com/JaseZiv/worldfootballR_data/releases/download/understat_shots/epl_shot_data.rds"

SITUATION = {"OpenPlay": "open_play", "FromCorner": "corner", "SetPiece": "set_piece",
             "DirectFreekick": "direct_fk", "Penalty": "penalty"}
BODY = {"RightFoot": "right_foot", "LeftFoot": "left_foot", "Head": "head", "OtherBodyPart": "other"}
OUTCOME = {"Goal": "goal", "SavedShot": "saved", "MissedShots": "missed", "BlockedShot": "blocked",
           "ShotOnPost": "post", "OwnGoal": "own_goal"}


def season_label(year: int) -> str:
    return f"{year}-{str(year + 1)[-2:]}"


def load_raw(http: Http) -> pd.DataFrame:
    import pyreadr

    path = config.DATA_DIR / "understat_epl_shots.rds"
    if not path.exists():
        path.write_bytes(http.get_bytes(URL, cache=False))
    return list(pyreadr.read_r(str(path)).values())[0]


def unify(df: pd.DataFrame) -> pd.DataFrame:
    df = df[df["season"].notna()].copy()
    # side of the shooter: `h_a` up to 2021-22, `home_away` from 2022-23 (the other column is then empty).
    # Reading `h_a` alone credited every shot of 2022-23 to 2024-25 to the away team.
    side = df["h_a"].fillna(df["home_away"]) if "home_away" in df else df["h_a"]
    if side.isna().any():
        raise ValueError(f"Understat: {int(side.isna().sum())} shots without a side (h_a / home_away)")
    home = side == "h"
    home_code = df["home_team"].map(code_for)
    away_code = df["away_team"].map(code_for)
    out = pd.DataFrame({
        "source": "understat",
        "season": df["season"].astype(int).map(season_label),
        "match_id": df["match_id"].astype(int),
        "date": pd.to_datetime(df["date"]),
        "team_code": home_code.where(home, away_code),
        "opp_code": away_code.where(home, home_code),
        "is_home": home,
        "player_us": df["player_id"].astype("Int64"),
        "player_name": df["player"],
        "minute": df["minute"],
        "x": df["X"].astype(float),
        "y": df["Y"].astype(float),
        "xg": df["xG"].astype(float),
        "xgot": None,
        "body": df["shotType"].map(BODY).fillna("other"),
        "situation": df["situation"].map(SITUATION).fillna("open_play"),
        "outcome": df["result"].map(OUTCOME).fillna("missed"),
        "last_action": df["lastAction"],
    })
    out["on_target"] = out["outcome"].isin(["goal", "saved"])
    return out


def player_links(http: Http, seasons: list[str]) -> pd.DataFrame:
    """Understat id -> FPL code per season (fuzzy, one-to-one)."""
    links = []
    for s in seasons:
        us = vaastav.understat_players(http, s)
        if us is None:
            continue
        pr = vaastav.players_raw(http, s)
        tm = vaastav.teams(http, s)
        pr = pr.assign(team_code=pr["team"].map(dict(zip(tm["id"], tm["code"]))))
        m = match_understat(us, pr[["code", "first_name", "second_name", "web_name", "team_code", "minutes"]])
        links.append(m.assign(season=s))
        log.info("Understat->FPL %s: linked %d/%d players", s, len(m), len(us))
    return pd.concat(links, ignore_index=True) if links else pd.DataFrame(columns=["us_id", "code", "score", "season"])


def sync(http: Http, store: Store, seasons: list[str]) -> pd.DataFrame:
    shots = unify(load_raw(http))
    shots = shots[shots["season"].isin(seasons)].copy()
    links = player_links(http, seasons)
    key = links.set_index(["season", "us_id"])["code"]
    idx = pd.MultiIndex.from_arrays([shots["season"], shots["player_us"].astype("float").astype("Int64")])
    shots["code"] = key.reindex(idx).to_numpy()
    store.write("us_shots", shots)
    store.write("us_links", links)
    log.info("Understat shots %s: %d shots, %.1f%% linked to FPL", seasons, len(shots), 100 * shots["code"].notna().mean())
    return shots
