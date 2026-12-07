"""The versioned pre-deadline FPL xP survives a cold cache and is never degraded."""
import json
from datetime import datetime, timezone

import pytest

from fpl_edge import reference as REF
from fpl_edge.store import Store

DEADLINE = "2026-12-12T13:30:00Z"


def ts(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def capture(store, key, ep, at):
    store.put_raw("fpl_ep", key, ep, key.split(":")[0], fetched_at=ts(at))


def test_save_writes_sorted_file_and_is_stable(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:15", {"200": 3.1, "15": 5.0, "1001": 0.0}, "2026-12-07T13:40:00Z")
    res = REF.save_fpl_ep(tmp_store, tmp_path, deadlines={"2026-27:15": DEADLINE})
    assert res["written"] == ["2026-27:15"]
    path = REF.path_for("2026-27", 15, tmp_path)
    obj = json.loads(path.read_text(encoding="utf-8"))
    assert list(obj["ep"]) == ["15", "200", "1001"]
    assert obj["captured_at"] == "2026-12-07T13:40:00Z" and obj["deadline"] == DEADLINE and obj["n"] == 3
    before = path.read_bytes()
    assert b"\r" not in before and before.endswith(b"}\n")  # identical bytes on every OS
    assert REF.save_fpl_ep(tmp_store, tmp_path)["unchanged"] == ["2026-27:15"]
    assert path.read_bytes() == before


def test_capture_after_deadline_is_never_saved(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:15", {"15": 5.0}, "2026-12-12T13:30:00Z")
    res = REF.save_fpl_ep(tmp_store, tmp_path, deadlines={"2026-27:15": DEADLINE})
    assert res["rejected"] == ["2026-27:15"]
    assert not REF.path_for("2026-27", 15, tmp_path).exists()


def test_latest_pre_deadline_capture_wins(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:15", {"15": 5.0}, "2026-12-08T06:17:00Z")
    REF.save_fpl_ep(tmp_store, tmp_path, deadlines={"2026-27:15": DEADLINE})

    other = Store(tmp_path / "other.sqlite")  # an older capture made elsewhere must not win
    capture(other, "2026-27:15", {"15": 4.0}, "2026-12-07T13:40:00Z")
    assert REF.save_fpl_ep(other, tmp_path)["kept"] == ["2026-27:15"]
    assert REF.read(REF.path_for("2026-27", 15, tmp_path))["ep"] == {"15": 5.0}

    capture(other, "2026-27:15", {"15": 5.5}, "2026-12-12T10:00:00Z")  # a later one, still before the deadline
    assert REF.save_fpl_ep(other, tmp_path)["written"] == ["2026-27:15"]
    assert REF.read(REF.path_for("2026-27", 15, tmp_path))["ep"] == {"15": 5.5}


def test_existing_files_are_never_deleted(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:14", {"15": 4.2}, "2026-12-01T09:00:00Z")
    REF.save_fpl_ep(tmp_store, tmp_path)
    fresh = Store(tmp_path / "fresh.sqlite")
    capture(fresh, "2026-27:15", {"15": 5.0}, "2026-12-07T13:40:00Z")
    REF.save_fpl_ep(fresh, tmp_path)
    assert REF.path_for("2026-27", 14, tmp_path).exists()
    assert REF.path_for("2026-27", 15, tmp_path).exists()


def test_cold_store_reimports_with_original_capture_time(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:15", {"15": 5.0, "200": 3.1}, "2026-12-07T13:40:00Z")
    REF.save_fpl_ep(tmp_store, tmp_path, deadlines={"2026-27:15": DEADLINE})

    cold = Store(tmp_path / "cold.sqlite")
    assert REF.load_fpl_ep(cold, tmp_path) == ["2026-27:15"]
    (key, season, fetched_at, ep), = list(cold.iter_raw_meta("fpl_ep"))
    assert (key, season, ep) == ("2026-27:15", "2026-27", {"15": 5.0, "200": 3.1})
    assert fetched_at == pytest.approx(ts("2026-12-07T13:40:00Z"))
    # no drift: saving again from the re-imported store changes nothing
    assert REF.save_fpl_ep(cold, tmp_path)["unchanged"] == ["2026-27:15"]
    assert REF.load_fpl_ep(cold, tmp_path) == []


def test_store_with_older_capture_is_updated_from_file(tmp_store, tmp_path):
    capture(tmp_store, "2026-27:15", {"15": 5.5}, "2026-12-12T10:00:00Z")
    REF.save_fpl_ep(tmp_store, tmp_path, deadlines={"2026-27:15": DEADLINE})
    stale = Store(tmp_path / "stale.sqlite")
    capture(stale, "2026-27:15", {"15": 4.0}, "2026-12-07T13:40:00Z")
    assert REF.load_fpl_ep(stale, tmp_path) == ["2026-27:15"]
    assert stale.get_raw("fpl_ep", "2026-27:15") == {"15": 5.5}


def test_malformed_reference_file_is_an_error(tmp_store, tmp_path):
    bad = REF.path_for("2026-27", 15, tmp_path)
    bad.parent.mkdir(parents=True)
    bad.write_text('{"season": "2026-27"}', encoding="utf-8")
    with pytest.raises(ValueError):
        REF.load_fpl_ep(tmp_store, tmp_path)
