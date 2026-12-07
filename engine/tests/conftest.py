import json
from pathlib import Path

import pytest

from fpl_edge import config
from fpl_edge.store import Store

FIX = Path(__file__).parent / "fixtures"


@pytest.fixture
def fotmob_match():
    return json.loads((FIX / "fotmob_match.json").read_text())


@pytest.fixture
def bootstrap_small():
    return json.loads((FIX / "bootstrap_small.json").read_text())


@pytest.fixture
def tmp_store(tmp_path):
    return Store(tmp_path / "edge.sqlite")


@pytest.fixture
def real_http():
    """Shared HTTP cache from the engine data dir (only used by network-marked tests)."""
    if not config.CACHE_DB.exists():
        pytest.skip("no local HTTP cache")
    from fpl_edge.http import Http

    return Http()
