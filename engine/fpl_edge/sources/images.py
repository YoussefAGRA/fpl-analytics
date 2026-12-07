"""Verify official player photos and club badges (HEAD requests, cached 14 days)."""
from __future__ import annotations

import logging

import pandas as pd

from ..http import Http
from ..store import Store

log = logging.getLogger(__name__)
CDN = "https://resources.premierleague.com"


def photo_candidates(code: int) -> list[str]:
    return [
        f"{CDN}/premierleague25/photos/players/110x140/{code}.png",
        f"{CDN}/premierleague/photos/players/250x250/p{code}.png",
    ]


def badge_candidates(team_code: int) -> list[str]:
    return [
        f"{CDN}/premierleague25/badges/{team_code}.svg",
        f"{CDN}/premierleague/badges/t{team_code}.svg",
        f"{CDN}/premierleague/badges/100/t{team_code}.png",
    ]


def first_ok(http: Http, urls: list[str]) -> str | None:
    for u in urls:
        if http.url_ok(u):
            return u
    return None


def sync(http: Http, store: Store) -> pd.DataFrame:
    players = store.read("fpl_players")
    teams = store.read("fpl_teams")
    rows = [{"kind": "photo", "code": int(c), "url": first_ok(http, photo_candidates(int(c)))} for c in players["code"]]
    rows += [{"kind": "badge", "code": int(c), "url": first_ok(http, badge_candidates(int(c)))} for c in teams["code"]]
    df = pd.DataFrame(rows)
    store.write("images", df)
    ph = df[df["kind"] == "photo"]
    log.info("images: %d/%d photos, %d/%d badges", ph["url"].notna().sum(), len(ph),
             df[df["kind"] == "badge"]["url"].notna().sum(), len(teams))
    return df
