"""Publish refreshed data to git safely (used by the Refresh data workflow).

    python -m fpl_edge publish [--dry-run]

1. list the changes under the published paths (web/data and engine/reference);
2. refuse any deletion: published data is only ever added or updated;
3. if every change is in volatile keys only (snapshots.VOLATILE_KEYS: `generated_at`, solver `seconds`),
   restore the files and stop: no commit;
4. refuse when tracked files outside the published paths are modified or staged (they would either end up in
   the data commit or make `git pull --rebase` fail after the commit), then validate the snapshots
   (snapshots.validate) before committing;
5. commit, then `git pull --rebase` and push, retried a few times. A rebase conflict aborts the rebase and
   fails: nothing is ever force-pushed, and a commit made by someone else is never overwritten.

With --dry-run nothing is committed: the result says what would be published, and a field-by-field report
(fpl_edge.repro: files per group, fields that changed in most files) is logged.
"""
from __future__ import annotations

import json
import logging
import os
import subprocess
import time
from pathlib import Path

from . import config
from . import repro as RP
from . import snapshots as SN

log = logging.getLogger(__name__)
PATHS = ("web/data", "engine/reference")


class PublishError(RuntimeError):
    pass


def _git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        raise PublishError(f"git {' '.join(args)} failed: {(r.stderr or r.stdout).strip()}")
    return r


def _head_blobs(repo: Path, paths: list[str]) -> dict[str, bytes | None]:
    """HEAD versions of many files in one `git cat-file --batch` call (None when absent)."""
    if not paths:
        return {}
    r = subprocess.run(["git", "cat-file", "--batch"], cwd=repo, capture_output=True,
                       input="".join(f"HEAD:{p}\n" for p in paths).encode("utf-8"))
    if r.returncode != 0:
        raise PublishError(f"git cat-file failed: {r.stderr.decode(errors='replace').strip()}")
    data, pos, out = r.stdout, 0, {}
    for p in paths:
        end = data.index(b"\n", pos)
        header = data[pos:end].split()
        pos = end + 1
        if len(header) == 3 and header[1] == b"blob":
            size = int(header[2])
            out[p] = data[pos:pos + size]
            pos += size + 1
        else:  # "<name> missing"
            out[p] = None
    return out


def _parse_json(blob: bytes | None):
    if blob is None:
        return None
    try:
        return json.loads(blob.decode("utf-8"))
    except ValueError:
        return None


def changes(repo: Path, paths=PATHS) -> dict:
    """Classify working-tree changes under `paths` against HEAD."""
    out = {"meaningful": [], "cosmetic": [], "added": [], "deleted": []}
    present = [p for p in paths if (repo / p).exists() or _git(repo, "ls-files", "--", p).stdout.strip()]
    if not present:
        return out
    r = _git(repo, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", *present)
    entries = r.stdout.split("\0")
    modified_json = []
    i = 0
    while i < len(entries):
        e = entries[i]
        i += 1
        if not e:
            continue
        code, path = e[:2], e[3:]
        if code[0] in "RC":  # rename / copy: the next entry is the source path
            out["deleted"].append(entries[i])
            i += 1
            out["added"].append(path)
            out["meaningful"].append(path)
        elif code == "??" or "A" in code:
            out["added"].append(path)
            out["meaningful"].append(path)
        elif "D" in code:
            out["deleted"].append(path)
        elif path.endswith(".json"):
            modified_json.append(path)
        else:
            out["meaningful"].append(path)
    before = _head_blobs(repo, modified_json)
    for path in modified_json:
        new, old = SN.read_json(repo / path), _parse_json(before[path])
        (out["cosmetic"] if new is not None and old is not None and SN.same_content(old, new)
         else out["meaningful"]).append(path)
    return out


def dirty_outside(repo: Path, paths=PATHS) -> list[str]:
    """Tracked files modified or staged outside `paths` (untracked files are ignored)."""
    roots = [p.strip("/") for p in paths]
    entries = _git(repo, "status", "--porcelain=v1", "-z", "--untracked-files=no").stdout.split("\0")
    out, i = [], 0
    while i < len(entries):
        e = entries[i]
        i += 1
        if not e:
            continue
        code, path = e[:2], e[3:]
        if code[0] in "RC":
            i += 1
        if not any(path == r or path.startswith(r + "/") for r in roots):
            out.append(path)
    return out


def change_report(repo: Path, files: list[str]) -> dict:
    """Field-by-field report (fpl_edge.repro) of `files` (repo-relative) in the working tree against HEAD."""
    files = sorted(files)
    before = _head_blobs(repo, files)

    def pairs():
        for p in files:
            old = RP.ABSENT if before[p] is None else RP.parse(p, before[p])
            path = repo / p
            new = RP.parse(p, path.read_bytes()) if path.is_file() else RP.ABSENT
            yield p, old, new

    return RP.compare(pairs())


def _gameweek(out_dir: Path):
    meta = SN.read_json(out_dir / "meta.json") or {}
    return (meta.get("state") or {}).get("next")


def publish(repo: Path | None = None, paths=PATHS, remote: str = "origin", branch: str = "main",
            dry_run: bool = False, attempts: int = 3, retry_wait: float = 5.0, message: str | None = None,
            out_dir: Path | None = None) -> dict:
    repo = Path(repo or config.REPO_DIR)
    out_dir = Path(out_dir or repo / "web" / "data")
    ch = changes(repo, paths)
    if ch["deleted"]:
        raise PublishError(f"refusing to publish deletions: {ch['deleted'][:5]}"
                           f"{' ...' if len(ch['deleted']) > 5 else ''}")
    if not ch["meaningful"]:
        if ch["cosmetic"] and not dry_run:
            _git(repo, "checkout", "HEAD", "--", *ch["cosmetic"])
        log.info("no data change (%d timestamp-only files restored): nothing to publish", len(ch["cosmetic"]))
        return {"status": "unchanged", "cosmetic": len(ch["cosmetic"]), "files": 0}

    outside = dirty_outside(repo, paths)
    if outside:
        raise PublishError(f"tracked files modified outside {', '.join(paths)}: {outside[:5]}"
                           f"{' ...' if len(outside) > 5 else ''}; only the data paths are published and "
                           "`git pull --rebase` needs a clean tree: nothing committed")
    errors = SN.validate(out_dir)
    if errors:
        raise PublishError("invalid snapshots, nothing published:\n  " + "\n  ".join(errors))
    files = len(ch["meaningful"]) + len(ch["cosmetic"])
    if dry_run:
        report = change_report(repo, ch["meaningful"] + ch["cosmetic"])
        log.info("dry run, %d files would be published:\n%s", files, RP.format_report(report))
        return {"status": "would-publish", "files": files, "added": len(ch["added"]), "groups": RP.group_counts(report)}

    present = [p for p in paths if (repo / p).exists()]
    _git(repo, "add", "--", *present)
    _git(repo, "commit", "-q", "-m", message or f"data: refresh snapshots for gameweek {_gameweek(out_dir)}")
    for attempt in range(1, attempts + 1):
        pull = _git(repo, "pull", "--rebase", "--no-autostash", remote, branch, check=False)
        if pull.returncode != 0:
            _git(repo, "rebase", "--abort", check=False)
            raise PublishError(f"git pull --rebase {remote} {branch} failed (usually a newer commit touching the same "
                               "files); rebase aborted, nothing pushed, the data commit stays local to this clone:\n"
                               f"{(pull.stderr or pull.stdout).strip()}")
        push = _git(repo, "push", remote, f"HEAD:{branch}", check=False)
        if push.returncode == 0:
            sha = _git(repo, "rev-parse", "HEAD").stdout.strip()
            log.info("published %d files as %s (attempt %d)", files, sha[:7], attempt)
            return {"status": "pushed", "commit": sha, "files": files, "attempts": attempt}
        log.warning("push rejected (attempt %d/%d): %s", attempt, attempts, (push.stderr or push.stdout).strip())
        time.sleep(retry_wait * attempt)
    raise PublishError(f"push rejected {attempts} times; local commit kept, nothing forced")


def github_output_lines(values: dict[str, str]) -> None:
    """Write name=value lines to GITHUB_OUTPUT when running in GitHub Actions."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write("".join(f"{k}={v}\n" for k, v in values.items()))


def github_output(res: dict) -> None:
    """Expose the result to later workflow steps when running in GitHub Actions."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"status={res['status']}\nchanged={'true' if res['status'] == 'pushed' else 'false'}\n")
