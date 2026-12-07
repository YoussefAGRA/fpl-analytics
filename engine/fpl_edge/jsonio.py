"""JSON helpers: numpy/pandas-safe, NaN -> null, compact output."""
from __future__ import annotations

import json
import math
import time
from datetime import date, datetime
from pathlib import Path

import numpy as np
import pandas as pd


def clean(o, nd: int = 3):
    """Recursively convert to JSON-safe Python, rounding floats to `nd` decimals."""
    if isinstance(o, dict):
        return {str(k): clean(v, nd) for k, v in o.items()}
    if isinstance(o, (list, tuple, set)):
        return [clean(v, nd) for v in o]
    if isinstance(o, np.ndarray):
        return [clean(v, nd) for v in o.tolist()]
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (bool, np.bool_)):
        return bool(o)
    if isinstance(o, (float, np.floating)):
        f = float(o)
        if math.isnan(f) or math.isinf(f):
            return None
        r = round(f, nd)
        return int(r) if r.is_integer() and abs(r) < 1e15 else r
    if isinstance(o, pd.Timestamp):
        return None if pd.isna(o) else o.isoformat().replace("+00:00", "Z")
    if isinstance(o, (datetime, date)):
        return o.isoformat()
    if o is None or o is pd.NA or o is pd.NaT:
        return None
    try:
        if pd.isna(o):
            return None
    except (TypeError, ValueError):
        pass
    return o


def records(df: pd.DataFrame, nd: int = 3) -> list[dict]:
    return [clean(r, nd) for r in df.to_dict("records")]


def write(path: Path, obj, nd: int = 3) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(clean(obj, nd), separators=(",", ":"), ensure_ascii=False)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    # Atomic: the web build never sees a half-written file. On Windows a reader (dev server, antivirus,
    # indexer) can hold the target open for a moment, so retry briefly before giving up.
    for attempt in range(8):
        try:
            tmp.replace(path)
            break
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(0.25 * (attempt + 1))
    return len(text)
