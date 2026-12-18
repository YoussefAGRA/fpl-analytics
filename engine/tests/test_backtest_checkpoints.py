"""Backtest checkpoints: a finished season is reused only by the engine code that computed it."""
from __future__ import annotations

import pandas as pd

from fpl_edge import stages


class FakeStore:
    def __init__(self):
        self.raw: dict = {}
        self.tables: dict = {}

    def get_raw(self, kind, key):
        return self.raw.get((kind, str(key)))

    def put_raw(self, kind, key, obj, season="", fetched_at=None):
        self.raw[(kind, str(key))] = obj

    def iter_raw(self, kind):
        return iter(())

    def write(self, name, df):
        self.tables[name] = df


class FakeData:
    season = "2026-27"

    def season_order(self):
        return ["2025-26", "2026-27"]


def test_checkpoints_are_reused_only_by_the_engine_code_that_wrote_them(monkeypatch):
    calls: list[str] = []

    def run(d, seasons, **kw):
        calls.append(seasons[0])
        return {"gw": pd.DataFrame({"season": seasons, "mae": [1.0]})}

    monkeypatch.setattr(stages.REF, "load_fpl_ep", lambda store: None)
    monkeypatch.setattr(stages.D, "load", lambda store: FakeData())
    monkeypatch.setattr(stages.W, "run", run)
    monkeypatch.setattr(stages, "summarize", lambda d, store, r: {})
    store = FakeStore()
    # a checkpoint written before checkpoints carried the engine fingerprint (an older model)
    store.put_raw("backtest", "part:2025-26:2500", {"gw": [{"season": "2025-26", "mae": 9.9}]})

    stages.backtest(store)
    assert calls == ["2025-26", "2026-27"]          # the old checkpoint is not trusted
    assert store.tables["bt_gw"]["mae"].tolist() == [1.0, 1.0]

    stages.backtest(store)
    assert calls[2:] == ["2026-27"]                 # same code: the finished season comes from its checkpoint

    monkeypatch.setattr(stages, "engine_fingerprint", lambda: "another engine")
    stages.backtest(store)
    assert calls[3:] == ["2025-26", "2026-27"]      # other code: every season is recomputed


def test_engine_fingerprint_is_stable():
    a = stages.engine_fingerprint()
    assert a == stages.engine_fingerprint() and len(a) == 16
