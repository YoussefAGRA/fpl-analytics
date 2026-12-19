"""Pipeline orchestration. Each step is idempotent and can be re-run safely.

    fotmob    incremental FotMob crawl (finished matches only, lock-protected)
    fetch     FPL + vaastav + Understat archive + football-data + images + FotMob, then parse
    parse     rebuild normalized tables from stored raw FotMob pages
    build     models -> projections (stage 2)
    backtest  walk-forward evaluation (stage 2)
    export    JSON snapshots for the web app (stage 5); published backtest blocks are never nulled
    all       fetch + build + backtest + export
    reference sync the versioned pre-deadline FPL xP (engine/reference) with the store
    check     validate the snapshots in web/data (exit code 1 if invalid)
    publish   commit + pull --rebase + push of web/data and engine/reference (workflow only)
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


def backtest_due(max_age: float | None = None) -> int:
    """Is a backtest due? Yes when the published one is missing or older than BACKTEST_MAX_AGE_DAYS: the
    robot then reruns it, so the guard checks the model at least once a month (lot 1.5). Writes
    `backtest=true|false` to GITHUB_OUTPUT. Always exits 0."""
    from . import publish, snapshots

    max_age = snapshots.BACKTEST_MAX_AGE_DAYS if max_age is None else max_age
    age = snapshots.backtest_age_days(snapshots.read_json(config.WEB_DATA_DIR / "backtest.json"))
    due = age is None or age >= max_age
    log.info("backtest due: %s (published backtest %s)", "yes" if due else "no",
             "missing" if age is None else f"{age:.1f} days old, rerun after {max_age}")
    publish.github_output_lines({"backtest": "true" if due else "false"})
    return 0


def guard() -> int:
    """The backtest guard (lot 1.5), after export: fails (exit 1) when the store's backtest makes the model's
    MAE worse by more than GUARD_TOLERANCE than the backtest in web/data, on the gameweeks both cover. Export
    applies the same rule and keeps the published backtest as the reference, so a failed guard leaves the
    reference in place and the run red until someone looks (or reruns with accept_backtest)."""
    from . import snapshots

    new = Store().get_raw("backtest", "summary")
    if new is None:
        log.info("backtest guard: no backtest in the store, nothing to check")
        return 0
    g = snapshots.backtest_guard(new, snapshots.read_json(config.WEB_DATA_DIR / "backtest.json"))
    for season, s in (g.get("by_season") or {}).items():
        log.info("backtest guard: %s, %d gameweeks, %+.4f", season, s["gws"], s["delta"])
    if g["ok"]:
        log.info("backtest guard: ok, %s", g["reason"])
        return 0
    log.error("backtest guard: FAILED, %s. The published backtest stays the reference.", g["reason"])
    return 1


def run(command: str, limit: int | None = None, force_backtest: bool = False, dry_run: bool = False) -> int:
    if command == "check":
        from . import snapshots

        errors = snapshots.validate(config.WEB_DATA_DIR)
        for e in errors:
            log.error("snapshot check: %s", e)
        log.info("snapshot check: %s", "FAILED" if errors else "ok")
        return 1 if errors else 0
    if command == "backtest-due":
        return backtest_due()
    if command == "guard":
        return guard()
    if command == "publish":
        from . import publish

        try:
            res = publish.publish(dry_run=dry_run)
        except publish.PublishError as e:
            log.error("%s", e)
            return 1
        publish.github_output(res)
        log.info("publish: %s", res)
        return 0
    http, store = Http(), Store()
    if command == "fotmob":
        step_fotmob(http, store, limit)
    elif command == "parse":
        step_parse(store)
    elif command == "fetch":
        step_fetch(http, store, limit)
    elif command in ("build", "backtest", "export", "all", "reference"):
        from . import stages

        if command == "all":
            step_fetch(http, store, limit)
        stages.run(command, http, store, force_backtest=force_backtest)
    return 0
