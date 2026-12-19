"""Command line entry point: ``python -m fpl_edge <command>``."""
from __future__ import annotations

import argparse
import logging
import sys

from . import config


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="fpl_edge", description="FPL Edge analytics engine")
    parser.add_argument("command", choices=["fotmob", "fetch", "parse", "build", "backtest", "export", "all",
                                            "reference", "check", "publish", "backtest-due", "guard"])
    parser.add_argument("--limit", type=int, default=None, help="max new FotMob matches (debug)")
    parser.add_argument("--force-backtest", action="store_true",
                        help="export: publish the store's backtest even if it covers less than the published one "
                             "or fails the guard (an accepted change of the model)")
    parser.add_argument("--dry-run", action="store_true", help="publish: report what would happen, change nothing")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.WARNING if args.quiet else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    config.ensure_dirs()
    from . import pipeline

    return pipeline.run(args.command, limit=args.limit, force_backtest=args.force_backtest, dry_run=args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
