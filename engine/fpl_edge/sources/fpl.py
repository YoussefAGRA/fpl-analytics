"""Official FPL API (current season). Never hardcodes gameweeks or fixtures: all read live."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import pandas as pd

from ..http import Http
from ..store import Store

log = logging.getLogger(__name__)
API = "https://fantasy.premierleague.com/api"
POS = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}

# Schema shared with vaastav merged_gw rows (see sources/vaastav.py)
GW_COLUMNS = [
    "season", "element", "code", "pos", "team_code", "gw", "fixture", "opponent_team", "was_home", "kickoff",
    "minutes", "total_points", "goals_scored", "assists", "clean_sheets", "goals_conceded", "saves", "bonus",
    "bps", "yellow_cards", "red_cards", "own_goals", "penalties_missed", "penalties_saved", "starts", "xg", "xa",
    "xgc", "defcon", "value", "selected", "transfers_balance", "team_h_score", "team_a_score", "xp",
]


# ------------------------------------------------------------------ raw endpoints
def bootstrap(http: Http, ttl: float = 1800) -> dict:
    return http.get_json(f"{API}/bootstrap-static/", ttl=ttl)


def fixtures(http: Http, ttl: float = 1800) -> list[dict]:
    return http.get_json(f"{API}/fixtures/", ttl=ttl)


def element_summary(http: Http, element_id: int, ttl: float = 10 * 3600) -> dict:
    return http.get_json(f"{API}/element-summary/{element_id}/", ttl=ttl)


# ------------------------------------------------------------------ season / GW state
def season_start_year(bs: dict) -> int:
    return int(min(e["deadline_time"] for e in bs["events"])[:4])


def season_label_from_bootstrap(bs: dict) -> str:
    y = season_start_year(bs)
    return f"{y}-{str(y + 1)[-2:]}"


def _ts(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def gameweek_state(bs: dict, now: datetime | None = None) -> dict:
    """Current / next GW from the API flags (falls back to deadlines if flags are missing)."""
    now = now or datetime.now(timezone.utc)
    events = bs["events"]
    cur = next((e for e in events if e["is_current"]), None)
    nxt = next((e for e in events if e["is_next"]), None)
    if nxt is None:
        upcoming = [e for e in events if _ts(e["deadline_time"]) > now]
        nxt = upcoming[0] if upcoming else None
    return {
        "season": season_label_from_bootstrap(bs),
        "current": cur["id"] if cur else 0,
        "current_finished": bool(cur and cur["finished"]),
        "next": nxt["id"] if nxt else None,
        "next_deadline": nxt["deadline_time"] if nxt else None,
        "last_finished": max((e["id"] for e in events if e["finished"]), default=0),
        "n_events": len(events),
    }


def scoring_rules(bs: dict) -> dict:
    """Scoring from the API plus the defensive-contribution thresholds (not exposed by the API)."""
    sc = bs["game_config"]["scoring"]
    return {
        "minutes_long": sc["long_play"], "minutes_short": sc["short_play"],
        "goal": sc["goals_scored"], "assist": sc["assists"], "cs": sc["clean_sheets"],
        "gc": sc["goals_conceded"], "saves": sc["saves"], "pen_save": sc["penalties_saved"],
        "pen_miss": sc["penalties_missed"], "yellow": sc["yellow_cards"], "red": sc["red_cards"],
        "own_goal": sc["own_goals"], "defcon": sc.get("defensive_contribution", {}),
        # FPL rules since 2025/26: DEF 10 CBIT, MID/FWD 12 CBIRT for 2 points
        "defcon_threshold": {"DEF": 10, "MID": 12, "FWD": 12, "GKP": 999},
    }


def squad_rules(bs: dict) -> dict:
    s = bs.get("game_config", {}).get("rules") or bs.get("game_settings") or {}
    return {
        "squad_size": s["squad_squadsize"], "xi": s["squad_squadplay"], "club_limit": s["squad_team_limit"],
        "budget": s["squad_total_spend"] / 10, "max_extra_ft": s.get("max_extra_free_transfers", 4),
        "positions": {POS[t["id"]]: {"squad": t["squad_select"], "min": t["squad_min_play"], "max": t["squad_max_play"]}
                      for t in bs["element_types"]},
        "chips": [{"name": c["name"], "start": c["start_event"], "stop": c["stop_event"]} for c in bs["chips"]],
    }


# ------------------------------------------------------------------ frames
def players_frame(bs: dict) -> pd.DataFrame:
    rows = []
    for e in bs["elements"]:
        rows.append({
            "id": e["id"], "code": e["code"], "opta_code": e.get("opta_code"), "web_name": e["web_name"],
            "first_name": e["first_name"], "second_name": e["second_name"], "team": e["team"],
            "team_code": e["team_code"], "pos": POS[e["element_type"]], "price": e["now_cost"] / 10,
            "selected_by": float(e["selected_by_percent"] or 0), "status": e["status"],
            "chance_next": e.get("chance_of_playing_next_round"), "chance_this": e.get("chance_of_playing_this_round"),
            "news": e.get("news") or "", "news_added": e.get("news_added"),
            "pen_order": e.get("penalties_order"), "corner_order": e.get("corners_and_indirect_freekicks_order"),
            "fk_order": e.get("direct_freekicks_order"), "form": float(e.get("form") or 0),
            "total_points": e["total_points"], "minutes": e["minutes"], "starts": e.get("starts", 0),
            "ep_next": float(e.get("ep_next") or 0), "ep_this": float(e.get("ep_this") or 0),
            "transfers_in_event": e.get("transfers_in_event", 0), "transfers_out_event": e.get("transfers_out_event", 0),
            "cost_change_event": e.get("cost_change_event", 0), "cost_change_start": e.get("cost_change_start", 0),
            "goals": e["goals_scored"], "assists": e["assists"], "xg": float(e.get("expected_goals") or 0),
            "xa": float(e.get("expected_assists") or 0), "birth_date": e.get("birth_date"),
            "squad_number": e.get("squad_number"), "removed": bool(e.get("removed", False)),
            "can_select": bool(e.get("can_select", True)),
        })
    return pd.DataFrame(rows)


def teams_frame(bs: dict) -> pd.DataFrame:
    return pd.DataFrame([
        {"id": t["id"], "code": t["code"], "name": t["name"], "short": t["short_name"],
         "strength": t.get("strength"), "pulse_id": t.get("pulse_id")}
        for t in bs["teams"]
    ])


def fixtures_frame(fx: list[dict]) -> pd.DataFrame:
    return pd.DataFrame([
        {"id": f["id"], "event": f["event"], "kickoff": f["kickoff_time"], "team_h": f["team_h"],
         "team_a": f["team_a"], "team_h_score": f["team_h_score"], "team_a_score": f["team_a_score"],
         "finished": bool(f["finished"]), "started": bool(f["started"]), "fdr_h": f["team_h_difficulty"],
         "fdr_a": f["team_a_difficulty"], "code": f["code"]}
        for f in fx
    ])


def events_frame(bs: dict) -> pd.DataFrame:
    return pd.DataFrame([
        {"id": e["id"], "deadline": e["deadline_time"], "finished": e["finished"], "is_current": e["is_current"],
         "is_next": e["is_next"], "most_captained": e.get("most_captained"), "most_selected": e.get("most_selected"),
         "average_score": e.get("average_entry_score"), "highest_score": e.get("highest_score")}
        for e in bs["events"]
    ])


def history_rows(e: dict, history: list[dict], season: str) -> list[dict]:
    rows = []
    for h in history:
        rows.append({
            "season": season, "element": e["id"], "code": e["code"], "pos": POS[e["element_type"]],
            "team_code": e["team_code"], "gw": h["round"], "fixture": h["fixture"],
            "opponent_team": h["opponent_team"], "was_home": bool(h["was_home"]), "kickoff": h["kickoff_time"],
            "minutes": h["minutes"], "total_points": h["total_points"], "goals_scored": h["goals_scored"],
            "assists": h["assists"], "clean_sheets": h["clean_sheets"], "goals_conceded": h["goals_conceded"],
            "saves": h["saves"], "bonus": h["bonus"], "bps": h["bps"], "yellow_cards": h["yellow_cards"],
            "red_cards": h["red_cards"], "own_goals": h["own_goals"], "penalties_missed": h["penalties_missed"],
            "penalties_saved": h["penalties_saved"], "starts": h.get("starts", 0),
            "xg": float(h.get("expected_goals") or 0), "xa": float(h.get("expected_assists") or 0),
            "xgc": float(h.get("expected_goals_conceded") or 0), "defcon": h.get("defensive_contribution") or 0,
            "value": h["value"] / 10, "selected": h.get("selected", 0),
            "transfers_balance": h.get("transfers_balance", 0), "team_h_score": h.get("team_h_score"),
            "team_a_score": h.get("team_a_score"), "xp": None,
        })
    return rows


def player_gw_frame(http: Http, bs: dict, season: str) -> pd.DataFrame:
    """Per player-fixture rows for the current season, from element-summary (players with minutes)."""
    active = [e for e in bs["elements"] if e["minutes"] > 0]
    log.info("FPL element-summary for %d players", len(active))
    rows: list[dict] = []
    for e in active:
        rows.extend(history_rows(e, element_summary(http, e["id"])["history"], season))
    return pd.DataFrame(rows, columns=GW_COLUMNS)


# ------------------------------------------------------------------ sync
def sync(http: Http, store: Store) -> dict:
    bs = bootstrap(http)
    season = season_label_from_bootstrap(bs)
    store.put_raw("fpl_bootstrap", season, bs, season=season)
    store.write("fpl_players", players_frame(bs))
    store.write("fpl_teams", teams_frame(bs))
    store.write("fpl_fixtures", fixtures_frame(fixtures(http)))
    store.write("fpl_events", events_frame(bs))
    gw = player_gw_frame(http, bs, season)
    store.write("fpl_player_gw", gw)
    state = gameweek_state(bs)
    log.info("FPL %s: GW%s current, GW%s next, %d player-fixture rows", season, state["current"], state["next"], len(gw))
    return {"season": season, "state": state, "n_gw_rows": len(gw)}


# ------------------------------------------------------------------ manager import
def entry_bundle(http: Http, entry_id: int, gw: int, ttl: float = 600) -> dict:
    """Public data for one manager: profile, season history (chips), transfers and latest picks."""
    entry = http.get_json(f"{API}/entry/{entry_id}/", ttl=ttl)
    history = http.get_json(f"{API}/entry/{entry_id}/history/", ttl=ttl)
    transfers = http.get_json(f"{API}/entry/{entry_id}/transfers/", ttl=ttl)
    picks = None
    for g in range(gw, 0, -1):
        try:
            picks = http.get_json(f"{API}/entry/{entry_id}/event/{g}/picks/", ttl=ttl)
            picks["gw"] = g
            break
        except Exception:  # manager joined later: walk back to their first GW
            continue
    return {"entry": entry, "history": history, "transfers": transfers, "picks": picks}


def purchase_prices(http: Http, bundle: dict) -> dict[int, float]:
    """Purchase price per owned element: latest transfer-in cost, else price in the manager's first GW."""
    owned = [p["element"] for p in (bundle["picks"] or {}).get("picks", [])]
    bought: dict[int, float] = {}
    for t in sorted(bundle["transfers"], key=lambda t: t["time"]):
        bought[t["element_in"]] = t["element_in_cost"] / 10
    start = bundle["entry"].get("started_event") or 1
    out = {}
    for el in owned:
        if el in bought:
            out[el] = bought[el]
            continue
        hist = element_summary(http, el)["history"]
        first = next((h for h in hist if h["round"] >= start), None)
        out[el] = first["value"] / 10 if first else None
    return out


def selling_price(purchase: float | None, now: float) -> float:
    """FPL rule: you keep half of any rise (rounded down to 0.1m); falls are taken in full."""
    if purchase is None or now <= purchase:
        return now
    return round(purchase + int(round((now - purchase) * 10)) // 2 / 10, 1)
