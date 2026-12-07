"""SQLite data store: raw blobs + normalized pandas tables."""
from __future__ import annotations

import json
import sqlite3
import time
import zlib
from pathlib import Path

import pandas as pd

from . import config


class Store:
    def __init__(self, path: Path | str = config.STORE_DB):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.path = str(path)
        self.con = sqlite3.connect(self.path, timeout=120)
        self.con.execute(
            "create table if not exists raw(kind text, key text, season text, fetched_at real, data blob,"
            " primary key(kind, key))"
        )
        self.con.commit()

    # ---------------------------------------------------------------- raw blobs
    def put_raw(self, kind: str, key: str | int, obj, season: str = "", fetched_at: float | None = None) -> None:
        """Store a blob. `fetched_at` (epoch seconds) defaults to now; pass it to keep the original capture
        time when re-importing versioned reference data."""
        blob = zlib.compress(json.dumps(obj, separators=(",", ":")).encode(), 6)
        self.con.execute(
            "insert or replace into raw values(?,?,?,?,?)",
            (kind, str(key), season, time.time() if fetched_at is None else float(fetched_at), blob),
        )
        self.con.commit()

    def get_raw(self, kind: str, key: str | int):
        row = self.con.execute("select data from raw where kind=? and key=?", (kind, str(key))).fetchone()
        return json.loads(zlib.decompress(row[0])) if row else None

    def raw_keys(self, kind: str, season: str | None = None) -> set[str]:
        if season is None:
            rows = self.con.execute("select key from raw where kind=?", (kind,)).fetchall()
        else:
            rows = self.con.execute("select key from raw where kind=? and season=?", (kind, season)).fetchall()
        return {r[0] for r in rows}

    def iter_raw(self, kind: str):
        for key, season, blob in self.con.execute("select key, season, data from raw where kind=?", (kind,)):
            yield key, season, json.loads(zlib.decompress(blob))

    def iter_raw_meta(self, kind: str):
        """Like iter_raw, with the capture time: (key, season, fetched_at, obj)."""
        rows = self.con.execute("select key, season, fetched_at, data from raw where kind=?", (kind,)).fetchall()
        for key, season, fetched_at, blob in rows:
            yield key, season, fetched_at, json.loads(zlib.decompress(blob))

    # ---------------------------------------------------------------- locks
    def acquire_lock(self, name: str, stale_after: float = 600) -> bool:
        """Cross-platform crawl lock stored in SQLite (no PID probing, which is unsafe on Windows)."""
        import os

        self.con.execute("create table if not exists locks(name text primary key, pid int, heartbeat real)")
        now = time.time()
        with self.con:  # one transaction: check + take
            row = self.con.execute("select heartbeat from locks where name=?", (name,)).fetchone()
            if row and now - row[0] < stale_after:
                return False
            self.con.execute("insert or replace into locks values(?,?,?)", (name, os.getpid(), now))
        return True

    def heartbeat(self, name: str) -> None:
        self.con.execute("update locks set heartbeat=? where name=?", (time.time(), name))
        self.con.commit()

    def release_lock(self, name: str) -> None:
        self.con.execute("delete from locks where name=?", (name,))
        self.con.commit()

    # ---------------------------------------------------------------- tables
    # Normalized/derived tables live in Parquet next to the SQLite file: fast, columnar and
    # free of writer locks while a long crawl is appending raw blobs.
    @property
    def table_dir(self) -> Path:
        d = Path(self.path).parent / "tables"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def write(self, name: str, df: pd.DataFrame) -> None:
        df = df.copy()
        for col in df.columns:  # mixed object columns -> string so Parquet accepts them
            if df[col].dtype == object:
                kinds = {type(v) for v in df[col].dropna().head(500)}
                if len(kinds) > 1 or (kinds and not kinds <= {str}):
                    df[col] = df[col].map(lambda v: None if v is None or (isinstance(v, float) and pd.isna(v)) else str(v))
        df.to_parquet(self.table_dir / f"{name}.parquet", index=False)

    def read(self, name: str) -> pd.DataFrame:
        return pd.read_parquet(self.table_dir / f"{name}.parquet")

    def has(self, name: str) -> bool:
        return (self.table_dir / f"{name}.parquet").exists()
