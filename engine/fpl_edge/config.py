"""Paths and global settings. Everything can be overridden with environment variables."""
from __future__ import annotations

import os
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = ENGINE_DIR.parent

DATA_DIR = Path(os.environ.get("FPL_EDGE_DATA", ENGINE_DIR / "data"))
CACHE_DB = DATA_DIR / "http_cache.sqlite"
STORE_DB = DATA_DIR / "edge.sqlite"
WEB_DATA_DIR = Path(os.environ.get("FPL_EDGE_OUT", REPO_DIR / "web" / "data"))
# Versioned reference data that must survive the loss of DATA_DIR (tracked by git).
REFERENCE_DIR = Path(os.environ.get("FPL_EDGE_REFERENCE", ENGINE_DIR / "reference"))

# Honest, identifiable user agent. We only read public pages/endpoints.
USER_AGENT = os.environ.get(
    "FPL_EDGE_UA",
    "Mozilla/5.0 (compatible; FPLEdge/1.0; personal non-commercial FPL analytics)",
)

# Minimum seconds between two requests to the same host (plus jitter for slow hosts).
HOST_INTERVAL = {
    "www.fotmob.com": 3.0,
    "fantasy.premierleague.com": 0.6,
    "resources.premierleague.com": 0.05,
    "www.football-data.co.uk": 1.0,
    "football-data.co.uk": 1.0,
    "raw.githubusercontent.com": 0.2,
    "github.com": 0.5,
    "objects.githubusercontent.com": 0.2,
    "release-assets.githubusercontent.com": 0.2,
    "api.github.com": 0.5,
}

# Manager IDs whose full transfer plan is precomputed (comma separated).
MY_FPL_IDS = [int(x) for x in os.environ.get("FPL_EDGE_MY_IDS", "").split(",") if x.strip().isdigit()]

# Seasons used for backtesting (FPL naming). Understat-cache seasons + FotMob seasons.
BACKTEST_SEASONS = ["2022-23", "2023-24", "2024-25", "2025-26"]

N_SIMS = int(os.environ.get("FPL_EDGE_SIMS", "20000"))
HORIZON = 6


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)
