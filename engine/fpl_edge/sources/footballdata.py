"""football-data.co.uk: results and bookmaker odds (used to validate team-goal models vs the market)."""
from __future__ import annotations

import io
import logging

import numpy as np
import pandas as pd

from ..http import Http
from ..store import Store
from ..teams import code_for

log = logging.getLogger(__name__)
BASE = "https://www.football-data.co.uk/mmz4281"
FIXTURES = "https://www.football-data.co.uk/fixtures.csv"


def season_code(season: str) -> str:  # "2025-26" -> "2526"
    a, b = season.split("-")
    return a[-2:] + b[-2:]


def _pick(df: pd.DataFrame, groups: list[tuple[str, str, str]]) -> pd.DataFrame:
    """First available odds triple per row (closing Pinnacle > closing average > average > Bet365)."""
    out = pd.DataFrame(np.nan, index=df.index, columns=["o1", "ox", "o2"])
    for h, d, a in groups:
        if {h, d, a} <= set(df.columns):
            m = out["o1"].isna()
            out.loc[m, "o1"] = pd.to_numeric(df.loc[m, h], errors="coerce")
            out.loc[m, "ox"] = pd.to_numeric(df.loc[m, d], errors="coerce")
            out.loc[m, "o2"] = pd.to_numeric(df.loc[m, a], errors="coerce")
    return out


ODDS_1X2 = [("PSCH", "PSCD", "PSCA"), ("AvgCH", "AvgCD", "AvgCA"), ("AvgH", "AvgD", "AvgA"), ("B365H", "B365D", "B365A")]
ODDS_OU = [("AvgC>2.5", "AvgC<2.5"), ("Avg>2.5", "Avg<2.5"), ("B365>2.5", "B365<2.5")]


def normalise(df: pd.DataFrame, season: str | None) -> pd.DataFrame:
    df = df[df["HomeTeam"].notna()].copy()
    odds = _pick(df, ODDS_1X2)
    inv = 1 / odds
    probs = inv.div(inv.sum(axis=1), axis=0)  # remove the bookmaker margin
    over = pd.Series(np.nan, index=df.index)
    for o, u in ODDS_OU:
        if {o, u} <= set(df.columns):
            io_, iu = 1 / pd.to_numeric(df[o], errors="coerce"), 1 / pd.to_numeric(df[u], errors="coerce")
            over = over.fillna(io_ / (io_ + iu))
    out = pd.DataFrame({
        "season": season,
        "date": pd.to_datetime(df["Date"], dayfirst=True, errors="coerce"),
        "home_code": df["HomeTeam"].map(code_for), "away_code": df["AwayTeam"].map(code_for),
        "home_team": df["HomeTeam"], "away_team": df["AwayTeam"],
        "fthg": pd.to_numeric(df.get("FTHG"), errors="coerce"), "ftag": pd.to_numeric(df.get("FTAG"), errors="coerce"),
        "p_home": probs["o1"], "p_draw": probs["ox"], "p_away": probs["o2"], "p_over25": over,
    })
    unknown = set(out.loc[out["home_code"].isna(), "home_team"]) | set(out.loc[out["away_code"].isna(), "away_team"])
    if unknown:
        log.warning("football-data: unknown team names %s", sorted(unknown))
    return out


def season_results(http: Http, season: str, current: bool) -> pd.DataFrame:
    data = http.get_bytes(f"{BASE}/{season_code(season)}/E0.csv", ttl=12 * 3600 if current else None)
    return normalise(pd.read_csv(io.BytesIO(data), encoding="utf-8-sig"), season)


def upcoming(http: Http) -> pd.DataFrame:
    data = http.get_bytes(FIXTURES, ttl=6 * 3600)
    df = pd.read_csv(io.BytesIO(data), encoding="utf-8-sig")
    df = df[df["Div"] == "E0"]
    return normalise(df, None) if len(df) else pd.DataFrame()


def sync(http: Http, store: Store, seasons: list[str], current: str) -> pd.DataFrame:
    frames = [season_results(http, s, s == current) for s in seasons]
    res = pd.concat(frames, ignore_index=True)
    store.write("fd_results", res)
    up = upcoming(http)
    store.write("fd_upcoming", up)
    log.info("football-data: %d results, %d upcoming with odds", len(res), len(up))
    return res
