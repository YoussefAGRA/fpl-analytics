"""Lot 1.5: the backtest guard. A backtest that makes the model worse on the gameweeks both backtests cover
never replaces the published one, and the robot reruns the backtest once the published one is 28 days old."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest

from fpl_edge import config, pipeline, stages
from fpl_edge import snapshots as SN

from test_snapshots import _read, _store


def summary(maes: dict[tuple[str, int], float], n: int = 1000, when: str = "2026-12-19T00:16:28Z") -> dict:
    """A complete backtest summary whose per-gameweek MAE of the model is `maes`."""
    seasons = sorted({s for s, _ in maes})
    return {"generated_at": when, "seasons": seasons,
            "overall": {"all": {"model": {"n": n, "mae": sum(maes.values()) / len(maes)}}},
            "series": [{"season": s, "gw": g, "mae_model": m, "mae_form": m + 0.2} for (s, g), m in sorted(maes.items())],
            "captains": {"gws": 10, "ours": 100 + n}, "flags": {"horizon_gws": 3, "by_flag": [{"n": n}]}}


BASE = {("2025-26", g): 1.7 + 0.01 * (g % 5) for g in range(2, 39)} | {("2026-27", g): 1.75 for g in range(2, 16)}


def shifted(by: float, gws=BASE) -> dict:
    return {k: v + by for k, v in gws.items()}


def test_same_model_passes_with_no_change():
    g = SN.backtest_guard(summary(BASE), summary(BASE))
    assert g["ok"] and g["gws"] == 51 and g["delta"] == 0 and g["worse_gws"] == 0 and g["spearman_delta"] is None
    assert set(g["by_season"]) == {"2025-26", "2026-27"}


def test_a_model_worse_by_more_than_the_tolerance_fails():
    g = SN.backtest_guard(summary(shifted(0.025)), summary(BASE))
    assert not g["ok"] and g["delta"] == pytest.approx(0.025) and g["worse_gws"] == 51
    assert "+0.0250" in g["reason"]
    assert SN.backtest_guard(summary(shifted(0.015)), summary(BASE))["ok"]   # within the tolerance
    assert SN.backtest_guard(summary(shifted(-0.05)), summary(BASE))["ok"]   # better is fine


def test_only_the_gameweeks_both_cover_are_compared():
    harder = BASE | {("2026-27", g): 3.0 for g in range(16, 20)}  # four new, much harder gameweeks
    g = SN.backtest_guard(summary(harder, n=1200), summary(BASE))
    assert g["ok"] and g["gws"] == 51 and g["delta"] == 0


def test_too_few_gameweeks_in_common_is_not_a_failure():
    few = {("2026-27", g): 1.7 for g in range(2, 12)}
    g = SN.backtest_guard(summary(shifted(0.5, few)), summary(few))
    assert g["ok"] and g["gws"] == 10 and "nothing to compare" in g["reason"]
    assert SN.backtest_guard(summary(BASE), None)["ok"]
    assert SN.backtest_guard(summary(BASE), {"overall": {}})["ok"]   # an old summary without series


def test_export_keeps_the_published_backtest_when_the_guard_fails_unless_accepted(tmp_path):
    stages.export(_store(summary(BASE)), tmp_path)
    worse = summary(shifted(0.03), n=1200, when="2027-01-16T07:00:00Z")
    res = stages.export(_store(worse), tmp_path)
    assert res["backtest"] == "published" and "backtest.json" in res["preserved"]
    assert _read(tmp_path, "backtest.json")["overall"]["all"]["model"]["n"] == 1000
    assert _read(tmp_path, "captain.json")["backtest"]["ours"] == 1100
    res = stages.export(_store(worse), tmp_path, force_backtest=True)  # accept_backtest in the workflow
    assert res["backtest"] == "store"
    assert _read(tmp_path, "backtest.json")["overall"]["all"]["model"]["n"] == 1200


def test_export_publishes_a_backtest_that_passes(tmp_path):
    stages.export(_store(summary(BASE)), tmp_path)
    res = stages.export(_store(summary(shifted(0.01), n=1200)), tmp_path)
    assert res["backtest"] == "store"


class _GuardStore:
    def __init__(self, summary):
        self.summary = summary

    def get_raw(self, kind, key):
        return self.summary if (kind, key) == ("backtest", "summary") else None


def test_guard_command_fails_the_run_only_when_the_model_got_worse(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "WEB_DATA_DIR", tmp_path)
    (tmp_path / "backtest.json").write_text(json.dumps(summary(BASE)), encoding="utf-8")
    for store, code in ((summary(BASE), 0), (summary(shifted(0.03)), 1), (None, 0)):
        monkeypatch.setattr(pipeline, "Store", lambda s=store: _GuardStore(s))
        assert pipeline.run("guard") == code


def test_a_backtest_is_due_once_the_published_one_is_28_days_old(tmp_path, monkeypatch):
    out = tmp_path / "github_output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(out))
    monkeypatch.setattr(config, "WEB_DATA_DIR", tmp_path)
    now = datetime.now(timezone.utc)

    def due(age_days: float | None) -> str:
        f = tmp_path / "backtest.json"
        if age_days is None:
            f.unlink(missing_ok=True)
        else:
            when = (now - timedelta(days=age_days)).isoformat().replace("+00:00", "Z")
            f.write_text(json.dumps({"generated_at": when}), encoding="utf-8")
        out.write_text("", encoding="utf-8")
        assert pipeline.run("backtest-due") == 0
        return out.read_text(encoding="utf-8")

    assert due(3) == "backtest=false\n"
    assert due(27.9) == "backtest=false\n"
    assert due(28.1) == "backtest=true\n"
    assert due(None) == "backtest=true\n"
    assert SN.backtest_age_days({"generated_at": "2026-12-19T00:16:28.133871+00:00"},
                                datetime(2027, 1, 16, 0, 16, 28, tzinfo=timezone.utc)) == pytest.approx(28, abs=1e-5)
    assert SN.backtest_age_days({"generated_at": "not a date"}) is None
