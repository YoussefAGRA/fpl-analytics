"""Past-season FPL data from github.com/vaastav/Fantasy-Premier-League (public CSVs).

Rows are converted to the same per player-fixture schema as ``sources.fpl.GW_COLUMNS`` so that
models and backtests treat past and current seasons identically.
"""
from __future__ import annotations

import io
import logging

import pandas as pd

from ..http import Http
from ..store import Store
from .fpl import GW_COLUMNS, POS

log = logging.getLogger(__name__)
RAW = "https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data"


def _csv(http: Http, season: str, path: str, ttl: float | None) -> pd.DataFrame:
    data = http.get_bytes(f"{RAW}/{season}/{path}", ttl=ttl)
    for enc in ("utf-8", "latin-1"):
        try:
            return pd.read_csv(io.BytesIO(data), encoding=enc)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"cannot decode {season}/{path}")


def teams(http: Http, season: str, ttl: float | None = None) -> pd.DataFrame:
    return _csv(http, season, "teams.csv", ttl)


def players_raw(http: Http, season: str, ttl: float | None = None) -> pd.DataFrame:
    return _csv(http, season, "players_raw.csv", ttl)


def fixtures(http: Http, season: str, ttl: float | None = None) -> pd.DataFrame:
    return _csv(http, season, "fixtures.csv", ttl)


def understat_players(http: Http, season: str) -> pd.DataFrame | None:
    try:
        return _csv(http, season, "understat/understat_player.csv", None)
    except Exception:
        return None


def id_dict(http: Http, season: str) -> pd.DataFrame | None:
    try:
        df = _csv(http, season, "id_dict.csv", None)
        df.columns = [c.strip() for c in df.columns]
        return df
    except Exception:
        return None


def merged_gw(http: Http, season: str, ttl: float | None = None) -> pd.DataFrame:
    """Per player-fixture rows for one past season, in GW_COLUMNS schema."""
    gw = _csv(http, season, "gws/merged_gw.csv", ttl)
    pr = players_raw(http, season, ttl)
    tm = teams(http, season, ttl)
    team_code = dict(zip(tm["id"], tm["code"]))
    by_id = pr.set_index("id")
    gw = gw.rename(columns={
        "round": "gw", "expected_goals": "xg", "expected_assists": "xa", "expected_goals_conceded": "xgc",
        "defensive_contribution": "defcon", "kickoff_time": "kickoff", "xP": "xp",
    })
    if "GW" in gw.columns:
        gw["gw"] = gw["GW"]
    out = pd.DataFrame({
        "season": season,
        "element": gw["element"],
        "code": gw["element"].map(by_id["code"]),
        "pos": gw["element"].map(by_id["element_type"]).map(POS),
        "team_code": gw["element"].map(by_id["team"]).map(team_code),
    })
    for col in GW_COLUMNS:
        if col in out.columns:
            continue
        out[col] = gw[col] if col in gw.columns else None
    out["value"] = pd.to_numeric(out["value"], errors="coerce") / 10
    out["was_home"] = out["was_home"].astype(str).str.lower().isin(["true", "1"])
    for col in ("xg", "xa", "xgc", "defcon", "starts", "xp"):
        out[col] = pd.to_numeric(out[col], errors="coerce")
    out["opp_code"] = out["opponent_team"].map(team_code)
    return out


def sync(http: Http, store: Store, seasons: list[str]) -> pd.DataFrame:
    frames, fx, pr_all = [], [], []
    for s in seasons:
        df = merged_gw(http, s)
        frames.append(df)
        f = fixtures(http, s)
        tm = teams(http, s)
        code = dict(zip(tm["id"], tm["code"]))
        f = f.assign(season=s, home_code=f["team_h"].map(code), away_code=f["team_a"].map(code))
        fx.append(f[["season", "id", "event", "kickoff_time", "team_h", "team_a", "home_code", "away_code",
                     "team_h_score", "team_a_score", "finished", "team_h_difficulty", "team_a_difficulty"]])
        pr = players_raw(http, s)
        pr_all.append(pr.assign(season=s)[["season", "id", "code", "first_name", "second_name", "web_name",
                                            "team", "element_type", "now_cost", "penalties_order"]]
                      .assign(team_code=lambda d: d["team"].map(code), pos=lambda d: d["element_type"].map(POS)))
        log.info("vaastav %s: %d player-fixture rows (xP non-zero in %.0f%% of rows)", s, len(df),
                 100 * (df["xp"].fillna(0) != 0).mean())
    gw = pd.concat(frames, ignore_index=True)
    store.write("hist_player_gw", gw)
    store.write("hist_fixtures", pd.concat(fx, ignore_index=True))
    store.write("hist_players", pd.concat(pr_all, ignore_index=True))
    return gw
