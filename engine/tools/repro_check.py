"""Compare two snapshot exports field by field (lot 1.6, build reproducibility). Read-only.

    python tools/repro_check.py OLD_DIR NEW_DIR [--top N] [--json]

OLD_DIR and NEW_DIR are two export directories, e.g. a copy of web/data and an export made with FPL_EDGE_OUT
pointed elsewhere. The report lists how many files changed, are timestamp-only, identical, added or removed,
grouped by pattern (players/*.json), then the fields that changed in most files (list positions collapsed:
projection[].xp) with the number of values concerned and the largest numeric change. Volatile keys
(snapshots.VOLATILE_KEYS: generation timestamps, solver times) are ignored, exactly as `publish` does.

Exit code: 0 when the exports hold the same data (volatile keys aside), 1 when they differ, 2 on bad arguments.
`publish --dry-run` prints the same report for the working tree against HEAD.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Run as a script, Python puts tools/ on the path, not the engine: without this the tool only worked where the
# engine is pip-installed (local venv), not in CI, which installs requirements.lock only.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fpl_edge import repro  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Field-by-field comparison of two snapshot exports (read-only).")
    ap.add_argument("old", type=Path, help="reference export directory")
    ap.add_argument("new", type=Path, help="export directory to compare with it")
    ap.add_argument("--top", type=int, default=15, help="number of fields listed (default 15)")
    ap.add_argument("--json", action="store_true", help="print the full report as JSON")
    args = ap.parse_args(argv)
    for d in (args.old, args.new):
        if not d.is_dir():
            print(f"not a directory: {d}", file=sys.stderr)
            return 2
    report = repro.compare_dirs(args.old, args.new)
    if args.json:
        print(json.dumps(report, indent=1, ensure_ascii=False))
    else:
        print(repro.format_report(report, top=args.top))
    return 1 if repro.has_data_changes(report) else 0


if __name__ == "__main__":
    sys.exit(main())
