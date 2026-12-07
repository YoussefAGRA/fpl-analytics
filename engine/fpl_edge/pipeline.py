"""Pipeline orchestration. Each step is idempotent and can be re-run safely.

    fotmob    incremental FotMob crawl (finished matches only, lock-protected)
    fetch     FPL + vaastav + Understat archive + football-data + images + FotMob, then parse
    parse     rebuild normalized tables from stored raw FotMob pages
    build     models -> projections (stage 2)
    backtest  walk-forward evaluation (stage 2)
    export    JSON snapshots for the web app (stage 5)
    all       fetch + build + backtest + export
"""
from __future__ import annotations

import logging

from . import config
from .http import Http
from .store import Store

log = logging.getLogger(__name__)
UNDERSTAT_SEASONS = ["2022-23", "2023-24", "2024-25"]


def _current_start_year(http: Http) -> int:
    from .sources import fpl

    return fpl.season_start_year(fpl.bootstrap(http))


def step_fotmob(http: Http, store: Store, limit: int | None = None) -> None:
    from .sources import fotmob

    cur = _current_start_year(http)
    new = fotmob.sync(http, store, [cur, cur - 1], cur, limit=limit)
    log.info("FotMob: %d new matches (%d HTTP requests)", new, http.requests_made)


def step_parse(store: Store) -> None:
    from .sources import fotmob

    tables = fotmob.parse(store)
    log.info("FotMob parsed: %s", {k: len(v) for k, v in tables.items()})


def step_fetch(http: Http, store: Store, limit: int | None = None) -> None:
    from .sources import footballdata, fpl, images, understat_cache, vaastav

    info = fpl.sync(http, store)
    current = info["season"]
    vaastav.sync(http, store, config.BACKTEST_SEASONS)
    understat_cache.sync(http, store, UNDERSTAT_SEASONS)
    footballdata.sync(http, store, config.BACKTEST_SEASONS + [current], current)
    images.sync(http, store)
    step_fotmob(http, store, limit)
    step_parse(store)


def run(command: str, limit: int | None = None) -> int:
    http, store = Http(), Store()
    if command == "fotmob":
        step_fotmob(http, store, limit)
    elif command == "parse":
        step_parse(store)
    elif command == "fetch":
        step_fetch(http, store, limit)
    elif command in ("build", "backtest", "export", "all"):
        from . import stages

        if command == "all":
            step_fetch(http, store, limit)
        stages.run(command, http, store)
    return 0
