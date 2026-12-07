"""Polite HTTP client with a SQLite response cache.

* one request per host at a time, with a minimum interval (see config.HOST_INTERVAL)
* retries with exponential backoff, honours Retry-After on 429/5xx
* responses are cached (zlib) with an optional TTL; ``ttl=None`` means "forever"
"""
from __future__ import annotations

import json
import logging
import random
import sqlite3
import time
import zlib
from pathlib import Path
from urllib.parse import urlparse

import requests

from . import config

log = logging.getLogger(__name__)


class Http:
    def __init__(self, cache_path: Path | str = config.CACHE_DB, user_agent: str = config.USER_AGENT):
        Path(cache_path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(cache_path))
        self.db.execute(
            "create table if not exists cache(url text primary key, fetched_at real, status int, body blob)"
        )
        self.db.execute("create table if not exists head(url text primary key, checked_at real, status int)")
        self.db.commit()
        self.session = requests.Session()
        self.session.headers["User-Agent"] = user_agent
        self.session.headers["Accept-Language"] = "en-GB,en;q=0.8"
        self._last: dict[str, float] = {}
        self.requests_made = 0

    # ------------------------------------------------------------------ helpers
    def _wait(self, host: str) -> None:
        interval = config.HOST_INTERVAL.get(host, 1.0)
        jitter = random.uniform(0, interval * 0.35) if interval >= 1 else 0.0
        due = self._last.get(host, 0.0) + interval + jitter
        delay = due - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        self._last[host] = time.monotonic()

    def cached(self, url: str, ttl: float | None = None) -> bytes | None:
        row = self.db.execute("select fetched_at, body from cache where url=?", (url,)).fetchone()
        if row and (ttl is None or time.time() - row[0] < ttl):
            return zlib.decompress(row[1])
        return None

    # ------------------------------------------------------------------ public
    def get_bytes(self, url: str, ttl: float | None = None, cache: bool = True, retries: int = 5) -> bytes:
        if cache:
            hit = self.cached(url, ttl)
            if hit is not None:
                return hit
        host = urlparse(url).netloc
        last_err: Exception | None = None
        for attempt in range(retries):
            self._wait(host)
            try:
                resp = self.session.get(url, timeout=45)
                self.requests_made += 1
            except requests.RequestException as exc:  # network hiccup
                last_err = exc
                time.sleep(2 ** attempt * 2)
                continue
            if resp.status_code in (429, 500, 502, 503, 504):
                retry_after = resp.headers.get("Retry-After", "")
                wait = float(retry_after) if retry_after.isdigit() else 2 ** attempt * 5
                log.warning("HTTP %s for %s, waiting %.0fs", resp.status_code, url, wait)
                time.sleep(min(wait, 120))
                last_err = RuntimeError(f"HTTP {resp.status_code}")
                continue
            resp.raise_for_status()
            if cache:
                self.db.execute(
                    "insert or replace into cache values(?,?,?,?)",
                    (url, time.time(), resp.status_code, zlib.compress(resp.content, 6)),
                )
                self.db.commit()
            return resp.content
        raise RuntimeError(f"GET {url} failed after {retries} attempts: {last_err}")

    def get_text(self, url: str, ttl: float | None = None, cache: bool = True) -> str:
        return self.get_bytes(url, ttl=ttl, cache=cache).decode("utf-8", errors="replace")

    def get_json(self, url: str, ttl: float | None = None, cache: bool = True):
        return json.loads(self.get_bytes(url, ttl=ttl, cache=cache))

    def url_ok(self, url: str, ttl: float = 14 * 86400) -> bool:
        """HEAD check with caching (used to verify image URLs)."""
        row = self.db.execute("select checked_at, status from head where url=?", (url,)).fetchone()
        if row and time.time() - row[0] < ttl:
            return row[1] == 200
        host = urlparse(url).netloc
        self._wait(host)
        try:
            status = self.session.head(url, timeout=20, allow_redirects=True).status_code
        except requests.RequestException:
            status = 0
        self.db.execute("insert or replace into head values(?,?,?)", (url, time.time(), status))
        self.db.commit()
        return status == 200
