"""Published snapshots are never degraded: no null over a valid backtest, no smaller backtest over a
bigger one, validation before publishing, and timestamp-only changes are recognised as no change."""
import json
from pathlib import Path

import pytest

from fpl_edge import config, stages
from fpl_edge import snapshots as SN

WEB_DATA = config.REPO_DIR / "web" / "data"


class FakeStore:
    def __init__(self, raw: dict):
        self.raw = raw

    def get_raw(self, kind, key):
        return self.raw.get((kind, str(key)))


def _summary(seasons=("2024-25", "2025-26"), n=1000, mae=1.7):
    return {"generated_at": "2026-12-07T10:00:00Z", "seasons": list(seasons),
            "overall": {"all": {"model": {"n": n, "mae": mae}}},
            "captains": {"gws": 10, "ours": 100 + n}, "flags": {"horizon_gws": 3, "by_flag": [{"n": n}]}}


def _live():
    return {"meta": {"generated_at": "2026-12-07T12:00:00Z", "season": "2026-27", "state": {"next": 15},
                     "horizon": [15, 16]},
            "players": [{"id": 1}, {"id": 2}], "profiles": {"1": {"id": 1}, "2": {"id": 2}},
            "teams": [{"code": 3}, {"code": 7}], "team_details": {"3": {"code": 3}, "7": {"code": 7}},
            "fixtures": [{"id": 1}], "captain": {"gw": 15, "candidates": [{"id": 1}]},
            "matchups": {"gw": 15, "rows": []}, "value": {"rows": []}}


def _store(summary=None, planner=True):
    raw = {("build", "live"): _live()}
    if summary is not None:
        raw[("backtest", "summary")] = summary
    if planner:
        raw[("build", "planner")] = {"gws": [15, 16], "wildcard": {"status": "optimal", "seconds": 1.25},
                                     "free_hit": {"15": {"status": "optimal", "seconds": 0.07}}}
    return FakeStore(raw)


def _read(out: Path, name: str):
    return json.loads((out / name).read_text(encoding="utf-8"))


@pytest.fixture
def small_limits(monkeypatch):
    monkeypatch.setattr(SN, "MIN_PLAYERS", 2)
    monkeypatch.setattr(SN, "N_TEAMS", 2)


# ---------------------------------------------------------------------------- export protection
def test_cold_cache_keeps_published_backtest_blocks(tmp_path):
    stages.export(_store(_summary()), tmp_path)  # first publication with a full backtest
    before = (tmp_path / "backtest.json").read_bytes()
    published_cap = _read(tmp_path, "captain.json")["backtest"]
    published_flags = _read(tmp_path, "value.json")["backtest"]

    res = stages.export(_store(summary=None), tmp_path)  # cold cache: no summary in the store

    assert res["backtest"] == "published"
    assert set(res["preserved"]) == {"backtest.json", "captain.json:backtest", "value.json:backtest"}
    assert (tmp_path / "backtest.json").read_bytes() == before
    assert _read(tmp_path, "captain.json")["backtest"] == published_cap is not None
    assert _read(tmp_path, "value.json")["backtest"] == published_flags is not None


def test_nothing_published_and_nothing_in_store_writes_no_backtest(tmp_path):
    res = stages.export(_store(summary=None), tmp_path)
    assert res["backtest"] == "none"
    assert not (tmp_path / "backtest.json").exists()
    assert _read(tmp_path, "captain.json")["backtest"] is None


def test_fresh_complete_summary_replaces_published(tmp_path):
    stages.export(_store(_summary(n=1000)), tmp_path)
    res = stages.export(_store(_summary(n=1200, mae=1.6)), tmp_path)
    assert res["backtest"] == "store" and res["preserved"] == []
    assert _read(tmp_path, "backtest.json")["overall"]["all"]["model"]["n"] == 1200
    assert _read(tmp_path, "captain.json")["backtest"]["ours"] == 1300


def test_smaller_backtest_never_replaces_bigger_one_unless_forced(tmp_path):
    stages.export(_store(_summary(seasons=("2023-24", "2024-25", "2025-26"), n=3000)), tmp_path)
    res = stages.export(_store(_summary(seasons=("2025-26",), n=900)), tmp_path)
    assert res["backtest"] == "published"
    assert _read(tmp_path, "backtest.json")["overall"]["all"]["model"]["n"] == 3000
    assert _read(tmp_path, "captain.json")["backtest"]["ours"] == 3100

    res = stages.export(_store(_summary(seasons=("2025-26",), n=900)), tmp_path, force_backtest=True)
    assert res["backtest"] == "store"
    assert _read(tmp_path, "backtest.json")["overall"]["all"]["model"]["n"] == 900


def test_incomplete_summary_keeps_published(tmp_path):
    stages.export(_store(_summary()), tmp_path)
    broken = _summary(n=5000)
    broken["captains"] = None
    res = stages.export(_store(broken), tmp_path)
    assert res["backtest"] == "published"
    assert _read(tmp_path, "captain.json")["backtest"] is not None


def test_missing_planner_in_store_leaves_published_planner(tmp_path):
    stages.export(_store(_summary()), tmp_path)
    before = (tmp_path / "planner.json").read_bytes()
    stages.export(_store(_summary(), planner=False), tmp_path)
    assert (tmp_path / "planner.json").read_bytes() == before


# ---------------------------------------------------------------------------- comparison
def test_timestamp_only_changes_are_not_changes():
    a = {"generated_at": "2026-12-07T10:00:00Z", "rows": [{"x": 1, "generated_at": "t1"}]}
    b = {"generated_at": "2026-12-08T06:17:00Z", "rows": [{"x": 1, "generated_at": "t2"}]}
    assert SN.same_content(a, b)
    assert not SN.same_content(a, {**b, "rows": [{"x": 2}]})


def test_solver_times_are_not_changes():
    """planner.json carries the wall time of every solve: it differs on every run, the plan does not."""
    a = {"wildcard": {"status": "optimal", "seconds": 12.33, "total_xp": 321.27},
         "free_hit": {"15": {"status": "optimal", "seconds": 0.07}}}
    b = {"wildcard": {"status": "optimal", "seconds": 6.49, "total_xp": 321.27},
         "free_hit": {"15": {"status": "optimal", "seconds": 0.12}}}
    assert "seconds" in SN.VOLATILE_KEYS and SN.same_content(a, b)
    assert not SN.same_content(a, {**b, "wildcard": {**b["wildcard"], "total_xp": 321.03}})
    assert not SN.same_content(a, {**b, "wildcard": {**b["wildcard"], "status": "time_limit"}})


# ---------------------------------------------------------------------------- validation
def test_validate_accepts_a_complete_export(tmp_path, small_limits):
    stages.export(_store(_summary()), tmp_path)
    assert SN.validate(tmp_path) == []


def test_validate_reports_null_backtest_and_missing_files(tmp_path, small_limits):
    stages.export(_store(summary=None), tmp_path)  # nothing to preserve: blocks are null
    (tmp_path / "players" / "2.json").unlink()
    errors = "\n".join(SN.validate(tmp_path))
    assert "backtest.json: missing" in errors
    assert "captain.json: backtest block is null" in errors
    assert "value.json: backtest block is null" in errors
    assert "profile files missing" in errors


def test_validate_rejects_non_finite_numbers(tmp_path, small_limits):
    stages.export(_store(_summary()), tmp_path)
    (tmp_path / "fixtures.json").write_text('[{"id": 1, "xg_home": NaN}]', encoding="utf-8")
    assert any("fixtures.json" in e for e in SN.validate(tmp_path))


def test_validate_rejects_a_truncated_player_list(tmp_path):
    stages.export(_store(_summary()), tmp_path)  # 2 players, real threshold is 400
    assert any("players.json: only 2 players" in e for e in SN.validate(tmp_path))


@pytest.mark.skipif(not (WEB_DATA / "meta.json").exists(), reason="no published snapshots")
def test_published_snapshots_are_valid():
    assert SN.validate(WEB_DATA) == []
