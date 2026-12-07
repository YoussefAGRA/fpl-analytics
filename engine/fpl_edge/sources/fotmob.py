"""FotMob: shot maps, player match stats, lineups (public match pages only).

robots.txt (checked 2026-12-06) allows ``/`` and disallows ``/api/*``; we therefore read the
server-rendered page JSON (``__NEXT_DATA__``) of league and match pages and never call ``/api``.
Match pages are addressed as ``/match/{id}`` because slug URLs are shared by both legs of a
fixture pair. Finished matches are stored once and never fetched again.
"""
from __future__ import annotations

import json
import logging
import re

import pandas as pd

from ..http import Http
from ..store import Store

log = logging.getLogger(__name__)

BASE = "https://www.fotmob.com"
LEAGUE_ID = 47  # Premier League
NEXT_RE = re.compile(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)

# FotMob situation / outcome vocabularies -> our unified vocabulary
SITUATION = {
    "RegularPlay": "open_play",
    "FastBreak": "fast_break",
    "FromCorner": "corner",
    "SetPiece": "set_piece",
    "FreeKick": "direct_fk",
    "ThrowInSetPiece": "set_piece",
    "Penalty": "penalty",
    "IndividualPlay": "open_play",
}
BODY = {"RightFoot": "right_foot", "LeftFoot": "left_foot", "Header": "head"}

PITCH_LENGTH = 105.0
PITCH_WIDTH = 68.0


def season_slug(start_year: int) -> str:
    return f"{start_year}-{start_year + 1}"


def season_label(start_year: int) -> str:
    return f"{start_year}-{str(start_year + 1)[-2:]}"


def next_data(html: str) -> dict:
    m = NEXT_RE.search(html)
    if not m:
        raise ValueError("no __NEXT_DATA__ in page")
    return json.loads(m.group(1))["props"]["pageProps"]


# --------------------------------------------------------------------------- fetch
def league_matches(http: Http, start_year: int, current: bool) -> list[dict]:
    url = f"{BASE}/leagues/{LEAGUE_ID}/fixtures/premier-league?season={season_slug(start_year)}"
    # current season: refresh every 2h; past seasons: cache forever
    pp = next_data(http.get_text(url, ttl=2 * 3600 if current else None))
    return pp["fixtures"]["allMatches"]


def _subset(pp: dict) -> dict:
    c = pp.get("content", {}) or {}
    lineup = c.get("lineup") or {}

    def slim_team(t: dict) -> dict:
        keep = ("id", "name", "formation", "rating")
        out = {k: t.get(k) for k in keep}
        for grp in ("starters", "subs", "unavailable"):
            out[grp] = [
                {
                    k: p.get(k)
                    for k in (
                        "id", "name", "positionId", "usualPlayingPositionId", "shirtNumber",
                        "performance", "unavailability", "injury", "verticalLayout",
                    )
                    if k in p
                }
                for p in (t.get(grp) or [])
            ]
        return out

    stats = (c.get("stats") or {}).get("Periods", {}).get("All", {}).get("stats", [])
    return {
        "general": {k: pp.get("general", {}).get(k) for k in (
            "matchId", "matchRound", "leagueId", "matchTimeUTCDate", "homeTeam", "awayTeam", "finished", "started"
        )},
        "header": {"teams": (pp.get("header") or {}).get("teams"), "status": (pp.get("header") or {}).get("status")},
        "shots": (c.get("shotmap") or {}).get("shots", []),
        "playerStats": c.get("playerStats") or {},
        "lineup": {
            "lineupType": lineup.get("lineupType"),
            "homeTeam": slim_team(lineup.get("homeTeam") or {}),
            "awayTeam": slim_team(lineup.get("awayTeam") or {}),
        },
        "stats": stats,
        "attackingZones": c.get("attackingZones"),
    }


def fetch_match(http: Http, match_id: int | str) -> dict:
    html = http.get_text(f"{BASE}/match/{match_id}", cache=False)
    pp = next_data(html)
    got = str(pp.get("general", {}).get("matchId"))
    if got != str(match_id):
        raise ValueError(f"FotMob served match {got} for /match/{match_id}")
    return _subset(pp)


PROVISIONAL_HOURS = 12  # stats fetched this soon after kick-off may still be revised


def _kickoff_ts(m: dict) -> float:
    from datetime import datetime

    return datetime.fromisoformat(m["status"]["utcTime"].replace("Z", "+00:00")).timestamp()


def _provisional_keys(store: Store, season: str, matches: list[dict]) -> set[str]:
    """Stored matches whose copy was taken < PROVISIONAL_HOURS after kick-off."""
    ko = {str(m["id"]): _kickoff_ts(m) for m in matches if m.get("status", {}).get("utcTime")}
    rows = store.con.execute(
        "select key, fetched_at from raw where kind='fm_match' and season=?", (season,)
    ).fetchall()
    return {k for k, ts in rows if k in ko and ts - ko[k] < PROVISIONAL_HOURS * 3600}


def sync(http: Http, store: Store, start_years: list[int], current_start: int, limit: int | None = None) -> int:
    """Fetch every finished league match not yet stored (idempotent, resumable).

    * one row per match id (primary key) written with INSERT OR REPLACE: never duplicates
    * a lock row prevents two concurrent crawls; a crawl that stopped without releasing it
      is considered dead once its heartbeat is older than 10 minutes
    * matches stored too soon after kick-off are fetched again once
    """
    import time

    if not store.acquire_lock("fotmob_sync", stale_after=600):
        log.warning("FotMob sync already running (lock held); nothing to do")
        return 0
    new = 0
    try:
        for sy in start_years:
            label = season_label(sy)
            matches = league_matches(http, sy, current=(sy == current_start))
            store.put_raw("fm_fixtures", label, matches, season=label)
            have = store.raw_keys("fm_match", label) - _provisional_keys(store, label, matches)
            now = time.time()
            todo = [
                m for m in matches
                if m.get("status", {}).get("finished") and not m.get("status", {}).get("cancelled")
                and str(m["id"]) not in have and now - _kickoff_ts(m) > 2.5 * 3600
            ]
            n_fin = sum(m["status"].get("finished", False) for m in matches)
            log.info("FotMob %s: %d finished, %d to fetch", label, n_fin, len(todo))
            for i, m in enumerate(todo):
                if limit is not None and new >= limit:
                    return new
                try:
                    data = fetch_match(http, m["id"])
                except Exception as exc:  # keep going, retried next run
                    log.warning("FotMob match %s failed: %s", m["id"], exc)
                    continue
                data["round"] = m.get("round")
                store.put_raw("fm_match", m["id"], data, season=label)
                store.heartbeat("fotmob_sync")
                new += 1
                if (i + 1) % 25 == 0:
                    log.info("  %s: %d/%d", label, i + 1, len(todo))
    finally:
        store.release_lock("fotmob_sync")
    return new


# --------------------------------------------------------------------------- parse
def _stat_map(player: dict) -> dict:
    out: dict[str, float | None] = {}
    for blk in player.get("stats") or []:
        for _title, item in (blk.get("stats") or {}).items():
            key = item.get("key")
            if not key:
                continue
            st = item.get("stat") or {}
            out[key] = st.get("value")
            if st.get("total") is not None:
                out[key + "__total"] = st.get("total")
    return out


def _outcome(s: dict) -> str:
    if s.get("isOwnGoal"):
        return "own_goal"
    et = s.get("eventType")
    if et == "Goal":
        return "goal"
    if s.get("isBlocked"):
        return "blocked"
    if et == "Post":
        return "post"
    if et == "AttemptSaved":
        return "saved"
    return "missed"


def parse(store: Store) -> dict[str, pd.DataFrame]:
    matches, shots, players, lineups, unavailable = [], [], [], [], []
    for key, season, d in store.iter_raw("fm_match"):
        g = d["general"]
        mid = int(g["matchId"])
        home, away = g["homeTeam"], g["awayTeam"]
        teams = d["header"].get("teams") or [{}, {}]
        stats = {}
        for grp in d.get("stats") or []:
            for st in grp.get("stats", []):
                if st.get("key") and isinstance(st.get("stats"), list) and len(st["stats"]) == 2:
                    stats[st["key"]] = st["stats"]
        def sv(k, i):
            try:
                v = stats[k][i]
                return float(str(v).split(" ")[0].replace("%", "")) if v is not None else None
            except (KeyError, ValueError, TypeError):
                return None
        az = d.get("attackingZones") or {}
        matches.append({
            "match_id": mid, "season": season, "round": int(d.get("round") or g.get("matchRound") or 0),
            "kickoff": g["matchTimeUTCDate"], "home_id": home["id"], "away_id": away["id"],
            "home_name": home["name"], "away_name": away["name"],
            "home_goals": teams[0].get("score"), "away_goals": teams[1].get("score"),
            "home_xg": sv("expected_goals", 0), "away_xg": sv("expected_goals", 1),
            "home_xgot": sv("expected_goals_on_target", 0), "away_xgot": sv("expected_goals_on_target", 1),
            "home_box_touches": sv("touches_opp_box", 0), "away_box_touches": sv("touches_opp_box", 1),
            "home_corners": sv("corners", 0), "away_corners": sv("corners", 1),
            "home_aerials_won": sv("aerials_won", 0), "away_aerials_won": sv("aerials_won", 1),
            "home_left": (az.get("home") or {}).get("total", {}).get("left"),
            "home_center": (az.get("home") or {}).get("total", {}).get("center"),
            "home_right": (az.get("home") or {}).get("total", {}).get("right"),
            "away_left": (az.get("away") or {}).get("total", {}).get("left"),
            "away_center": (az.get("away") or {}).get("total", {}).get("center"),
            "away_right": (az.get("away") or {}).get("total", {}).get("right"),
        })
        ps = d.get("playerStats") or {}
        opta_by_fm = {int(k): v.get("optaId") for k, v in ps.items()}
        for s in d.get("shots") or []:
            is_home = s["teamId"] == home["id"]
            shots.append({
                "match_id": mid, "season": season, "shot_id": s["id"], "team_id": s["teamId"],
                "opp_id": away["id"] if is_home else home["id"], "is_home": is_home,
                "player_fm": s.get("playerId"), "opta": opta_by_fm.get(s.get("playerId")),
                "player_name": s.get("playerName"), "minute": s.get("min"),
                # normalise: x toward goal 0..1, y 0..1 across the pitch (FotMob y as served)
                "x": (s.get("x") or 0) / PITCH_LENGTH, "y": (s.get("y") or 0) / PITCH_WIDTH,
                "xg": s.get("expectedGoals") or 0.0, "xgot": s.get("expectedGoalsOnTarget"),
                "body": BODY.get(s.get("shotType"), "other"),
                "situation": SITUATION.get(s.get("situation"), "open_play"),
                "outcome": _outcome(s), "on_target": bool(s.get("isOnTarget")),
                "keeper_fm": s.get("keeperId"), "inside_box": bool(s.get("isFromInsideBox")),
                "goal_y": s.get("goalCrossedY"), "goal_z": s.get("goalCrossedZ"),
            })
        for fm_id, p in ps.items():
            st = _stat_map(p)
            if not st.get("minutes_played"):
                continue
            players.append({
                "match_id": mid, "season": season, "player_fm": int(fm_id), "opta": p.get("optaId"),
                "name": p.get("name"), "team_id": p.get("teamId"), "is_gk": bool(p.get("isGoalkeeper")),
                "minutes": st.get("minutes_played"), "rating": st.get("rating_title"),
                "goals": st.get("goals"), "assists": st.get("assists"), "xa": st.get("expected_assists"),
                "chances_created": st.get("chances_created"), "touches": st.get("touches"),
                "box_touches": st.get("touches_opp_box"),
                "crosses_acc": st.get("accurate_crosses"), "crosses_att": st.get("accurate_crosses__total"),
                "aerials_won": st.get("aerials_won"), "aerials_att": st.get("aerials_won__total"),
                "ground_duels_won": st.get("ground_duels_won"),
                "tackles": st.get("matchstats.headers.tackles"), "interceptions": st.get("interceptions"),
                "clearances": st.get("clearances"), "blocks": st.get("shot_blocks"),
                "recoveries": st.get("recoveries"), "def_actions": st.get("defensive_actions"),
                "saves": st.get("saves"), "xgot_faced": st.get("expected_goals_on_target_faced"),
                "goals_prevented": st.get("goals_prevented"), "goals_conceded": st.get("goals_conceded"),
                "fantasy_points": st.get("fantasy_points"),
            })
        for side in ("homeTeam", "awayTeam"):
            t = (d.get("lineup") or {}).get(side) or {}
            for grp, started in (("starters", True), ("subs", False)):
                for p in t.get(grp) or []:
                    lineups.append({
                        "match_id": mid, "season": season, "team_id": t.get("id"), "player_fm": p.get("id"),
                        "name": p.get("name"), "started": started, "position_id": p.get("positionId"),
                        "usual_position_id": p.get("usualPlayingPositionId"), "formation": t.get("formation"),
                        "lineup_y": (p.get("verticalLayout") or {}).get("y"),
                        "lineup_x": (p.get("verticalLayout") or {}).get("x"),
                    })
            for p in t.get("unavailable") or []:
                un = p.get("unavailability") or {}
                unavailable.append({
                    "match_id": mid, "season": season, "team_id": t.get("id"), "player_fm": p.get("id"),
                    "name": p.get("name"), "type": un.get("type"), "reason": un.get("injuryId") or un.get("type"),
                })
    out = {
        "fm_matches": pd.DataFrame(matches),
        "fm_shots": pd.DataFrame(shots),
        "fm_player_match": pd.DataFrame(players),
        "fm_lineups": pd.DataFrame(lineups),
        "fm_unavailable": pd.DataFrame(unavailable),
    }
    for name, df in out.items():
        if len(df):
            store.write(name, df)
    return out
