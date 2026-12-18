"""Tests for the data loaders (offline, using real-data fixtures)."""
from __future__ import annotations

import io
import time
from datetime import datetime, timezone

import pandas as pd
import pytest

from fpl_edge.http import Http
from fpl_edge.link import match_understat, name_score
from fpl_edge.sources import fotmob, fpl, footballdata
from fpl_edge.teams import CODES, code_for


# ------------------------------------------------------------------ store / idempotency
def test_raw_put_is_idempotent(tmp_store):
    tmp_store.put_raw("fm_match", 1, {"a": 1}, season="2026-27")
    tmp_store.put_raw("fm_match", 1, {"a": 2}, season="2026-27")
    rows = tmp_store.con.execute("select count(*) from raw where kind='fm_match'").fetchone()[0]
    assert rows == 1
    assert tmp_store.get_raw("fm_match", 1) == {"a": 2}


def test_lock_blocks_second_crawl_and_expires(tmp_store):
    assert tmp_store.acquire_lock("crawl", stale_after=600)
    assert not tmp_store.acquire_lock("crawl", stale_after=600)
    # a crawl that died without releasing: heartbeat older than stale_after
    tmp_store.con.execute("update locks set heartbeat=? where name='crawl'", (time.time() - 3600,))
    tmp_store.con.commit()
    assert tmp_store.acquire_lock("crawl", stale_after=600)
    tmp_store.release_lock("crawl")
    assert tmp_store.acquire_lock("crawl", stale_after=600)


def test_parquet_tables_roundtrip(tmp_store):
    df = pd.DataFrame({"a": [1, 2], "b": ["x", None], "mixed": [1, "1"]})
    tmp_store.write("t", df)
    back = tmp_store.read("t")
    assert list(back["a"]) == [1, 2] and back["mixed"].tolist() == ["1", "1"]


# ------------------------------------------------------------------ http cache
class _Resp:
    def __init__(self, status, content=b"{}", headers=None):
        self.status_code, self.content, self.headers = status, content, headers or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


def test_http_cache_and_retry(tmp_path, monkeypatch):
    http = Http(tmp_path / "cache.sqlite")
    calls = []
    seq = [_Resp(429, headers={"Retry-After": "0"}), _Resp(200, b'{"ok": true}')]

    def fake_get(url, timeout):
        calls.append(url)
        return seq.pop(0)

    monkeypatch.setattr(http.session, "get", fake_get)
    monkeypatch.setattr("fpl_edge.http.time.sleep", lambda s: None)
    url = "https://example.test/x"
    assert http.get_json(url) == {"ok": True}
    assert len(calls) == 2  # one retry after 429
    assert http.get_json(url) == {"ok": True}  # served from cache
    assert len(calls) == 2


# ------------------------------------------------------------------ FotMob
def test_fotmob_parse_real_match(tmp_store, fotmob_match):
    tmp_store.put_raw("fm_match", fotmob_match["key"], fotmob_match["data"], season=fotmob_match["season"])
    t = fotmob.parse(tmp_store)
    shots, players = t["fm_shots"], t["fm_player_match"]
    assert len(shots) == len(fotmob_match["data"]["shots"])
    assert shots["x"].between(0, 1).all() and shots["y"].between(0, 1).all()
    assert set(shots["outcome"]) <= {"goal", "saved", "missed", "blocked", "post", "own_goal"}
    assert set(shots["situation"]) <= set(fotmob.SITUATION.values())
    goals = (shots["outcome"] == "goal").sum()
    m = t["fm_matches"].iloc[0]
    assert goals == m["home_goals"] + m["away_goals"] - (shots["outcome"] == "own_goal").sum()
    assert shots["opta"].notna().all()  # every shooter joins to an FPL code
    assert (players["minutes"] > 0).all()
    gk = players[players["is_gk"]]
    assert len(gk) >= 2 and gk["xgot_faced"].notna().all()


def test_fotmob_next_data_extraction():
    html = '<html><script id="__NEXT_DATA__" type="application/json" crossorigin="anonymous">' \
           '{"props": {"pageProps": {"general": {"matchId": "1"}}}}</script></html>'
    assert fotmob.next_data(html)["general"]["matchId"] == "1"
    with pytest.raises(ValueError):
        fotmob.next_data("<html></html>")


# ------------------------------------------------------------------ FPL
def test_fpl_frames_and_rules(bootstrap_small):
    players = fpl.players_frame(bootstrap_small)
    assert set(players["pos"]) <= {"GKP", "DEF", "MID", "FWD"}
    assert (players["price"] > 3).all()
    rules = fpl.squad_rules(bootstrap_small)
    assert rules["squad_size"] == 15 and rules["club_limit"] == 3
    assert sum(p["squad"] for p in rules["positions"].values()) == 15
    sc = fpl.scoring_rules(bootstrap_small)
    assert sc["goal"]["FWD"] == 4 and sc["defcon_threshold"]["DEF"] == 10


def test_gameweek_state_reads_api_flags(bootstrap_small):
    st = fpl.gameweek_state(bootstrap_small)
    flags = {e["id"]: e for e in bootstrap_small["events"]}
    if st["next"] is not None and flags[st["next"]]["is_next"]:
        assert st["current"] == st["next"] - 1
    assert st["season"].count("-") == 1


def test_gameweek_state_without_flags():
    events = [{"id": i, "deadline_time": f"2030-0{i}-01T10:00:00Z", "is_current": False, "is_next": False,
               "finished": False} for i in range(1, 4)]
    st = fpl.gameweek_state({"events": events}, now=datetime(2030, 2, 15, tzinfo=timezone.utc))
    assert st["next"] == 3 and st["current"] == 0


@pytest.mark.parametrize("bought, now, expected", [(5.0, 5.3, 5.1), (5.0, 5.1, 5.0), (5.0, 4.8, 4.8),
                                                   (10.0, 10.4, 10.2), (None, 6.0, 6.0)])
def test_selling_price(bought, now, expected):
    assert fpl.selling_price(bought, now) == pytest.approx(expected)


# ------------------------------------------------------------------ teams / linking
@pytest.mark.parametrize("name, code", [
    ("Man United", 1), ("Manchester United", 1), ("Nott'm Forest", 17), ("Nottingham Forest", 17),
    ("Tottenham", 6), ("Brighton & Hove Albion", 36), ("Wolverhampton Wanderers", 39), ("AFC Bournemouth", 91),
    ("Coventry City", 9), ("Hull City", 88), ("Sheffield United", 49), ("Newcastle United", 4),
])
def test_team_aliases(name, code):
    assert code_for(name) == code


def test_current_fpl_teams_all_have_codes(bootstrap_small):
    for t in bootstrap_small["teams"]:
        assert CODES.get(t["name"]) == t["code"] or code_for(t["name"]) == t["code"], t["name"]


def test_name_score():
    assert name_score("Mohamed Salah", "Mohamed Salah Hamed Ghaly", "M.Salah") > 0.8
    assert name_score("Gabriel Magalhães", "Gabriel dos Santos Magalhães", "Gabriel") > 0.7
    assert name_score("Bukayo Saka", "Declan Rice", "Rice") < 0.5


def test_match_understat_is_one_to_one():
    us = pd.DataFrame([{"id": 1, "player_name": "Bukayo Saka", "team_title": "Arsenal", "time": 2500},
                       {"id": 2, "player_name": "Declan Rice", "team_title": "Arsenal", "time": 2900}])
    fpl_df = pd.DataFrame([
        {"code": 10, "first_name": "Bukayo", "second_name": "Saka", "web_name": "Saka", "team_code": 3, "minutes": 2500},
        {"code": 11, "first_name": "Declan", "second_name": "Rice", "web_name": "Rice", "team_code": 3, "minutes": 2900},
    ])
    m = match_understat(us, fpl_df).set_index("us_id")["code"].to_dict()
    assert m == {1: 10, 2: 11}


def _understat_rows(h_a, home_away):
    base = {"home_team": "Manchester United", "away_team": "Fulham", "match_id": 26602, "date": "2024-08-16 19:00:00",
            "player_id": 1228, "player": "Bruno Fernandes", "minute": 19.0, "X": 0.97, "Y": 0.67, "xG": 0.05,
            "shotType": "LeftFoot", "situation": "OpenPlay", "result": "MissedShots", "lastAction": "Pass"}
    return pd.DataFrame([{**base, "season": s, "h_a": h, "home_away": ha} for s, h, ha in zip((2021, 2024, 2024), h_a, home_away)])


def test_understat_side_is_read_from_both_archive_formats():
    """The archive moved the shooter's side from `h_a` to `home_away` in 2022-23: a home shot must stay home."""
    from fpl_edge.sources import understat_cache

    out = understat_cache.unify(_understat_rows(["h", None, None], [None, "h", "a"]))
    mu, ful = code_for("Manchester United"), code_for("Fulham")
    assert out["is_home"].tolist() == [True, True, False]
    assert out["team_code"].tolist() == [mu, mu, ful]
    assert out["opp_code"].tolist() == [ful, ful, mu]
    with pytest.raises(ValueError, match="without a side"):
        understat_cache.unify(_understat_rows(["h", None, None], [None, "h", None]))


# ------------------------------------------------------------------ football-data
def test_footballdata_probabilities_sum_to_one():
    csv = ("Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5\n"
           "E0,05/12/2026,Chelsea,Liverpool,1,2,3.4,3.8,2.0,1.6,2.3\n")
    df = footballdata.normalise(pd.read_csv(io.StringIO(csv)), "2026-27")
    row = df.iloc[0]
    assert row["home_code"] == 8 and row["away_code"] == 14
    assert row[["p_home", "p_draw", "p_away"]].sum() == pytest.approx(1.0)
    assert 0.5 < row["p_over25"] < 0.65


def test_footballdata_season_code():
    assert footballdata.season_code("2025-26") == "2526"


# ------------------------------------------------------------------ network-backed integration
@pytest.mark.network
def test_understat_linking_accuracy_vs_exact_id_dict(real_http):
    """Fuzzy Understat->FPL links must agree with vaastav's exact 2022-23 id_dict."""
    from fpl_edge.sources import understat_cache, vaastav

    try:
        exact = vaastav.id_dict(real_http, "2022-23")
        links = understat_cache.player_links(real_http, ["2022-23"])
        pr = vaastav.players_raw(real_http, "2022-23")
    except Exception as exc:  # offline
        pytest.skip(f"network unavailable: {exc}")
    code_by_id = dict(zip(pr["id"], pr["code"]))
    truth = {int(r["Understat_ID"]): code_by_id.get(int(r["FPL_ID"])) for _, r in exact.iterrows()}
    got = dict(zip(links["us_id"], links["code"]))
    common = [k for k in got if k in truth and truth[k] is not None]
    assert len(common) > 300
    acc = sum(got[k] == truth[k] for k in common) / len(common)
    assert acc >= 0.97, acc
