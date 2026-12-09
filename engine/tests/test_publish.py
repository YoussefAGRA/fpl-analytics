"""Safe publication of refreshed data, on real temporary git repositories:
a bare "GitHub" remote, a shallow clone for the bot (as actions/checkout does) and a clone for the user."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from fpl_edge import publish as PB
from fpl_edge import snapshots as SN
from fpl_edge import stages
from test_snapshots import _store, _summary

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="git not installed")


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()


def clone(remote: Path, dest: Path, shallow: bool = False) -> Path:
    # autocrlf off from the checkout on (as on the Linux runner), or Windows' system default would rewrite line
    # endings and leave tracked files looking modified.
    args = (["clone", "-q", "-c", "core.autocrlf=false", "-b", "main"]
            + (["--depth", "1", remote.as_uri()] if shallow else [str(remote)]) + [str(dest)])
    subprocess.run(["git", *args], check=True, capture_output=True)
    for k, v in (("user.name", "test"), ("user.email", "test@example.invalid"), ("core.autocrlf", "false"),
                 ("commit.gpgsign", "false")):
        git(dest, "config", k, v)
    return dest


def edit_json(path: Path, fn):
    obj = json.loads(path.read_text(encoding="utf-8"))
    fn(obj)
    path.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")


@pytest.fixture
def repos(tmp_path, monkeypatch):
    monkeypatch.setattr(SN, "MIN_PLAYERS", 2)
    monkeypatch.setattr(SN, "N_TEAMS", 2)
    remote = tmp_path / "remote.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(remote)], check=True)
    seed = tmp_path / "seed"
    subprocess.run(["git", "init", "-q", "-b", "main", str(seed)], check=True)
    for k, v in (("user.name", "seed"), ("user.email", "seed@example.invalid"), ("core.autocrlf", "false"),
                 ("commit.gpgsign", "false")):
        git(seed, "config", k, v)
    stages.export(_store(_summary()), seed / "web" / "data")
    (seed / "engine" / "reference").mkdir(parents=True)
    (seed / "engine" / "reference" / "README.md").write_text("reference\n", encoding="utf-8")
    (seed / "README.md").write_text("FPL Edge\n", encoding="utf-8")
    git(seed, "add", "-A")
    git(seed, "commit", "-q", "-m", "initial")
    git(seed, "remote", "add", "origin", str(remote))
    git(seed, "push", "-q", "origin", "main")
    bot = clone(remote, tmp_path / "bot", shallow=True)
    user = clone(remote, tmp_path / "user")
    return remote, bot, user


def remote_head(remote: Path) -> str:
    return git(remote, "rev-parse", "main")


def run(bot: Path, **kw):
    return PB.publish(bot, retry_wait=0, **kw)


def test_timestamp_only_change_publishes_nothing_and_restores_files(repos):
    remote, bot, _ = repos
    head = remote_head(remote)
    edit_json(bot / "web/data/meta.json", lambda m: m.update(generated_at="2026-12-08T06:17:00Z"))
    edit_json(bot / "web/data/backtest.json", lambda b: b.update(generated_at="2026-12-08T06:17:00Z"))
    edit_json(bot / "web/data/planner.json", lambda p: (p["wildcard"].update(seconds=9.81),
                                                         p["free_hit"]["15"].update(seconds=0.11)))
    res = run(bot)
    assert res["status"] == "unchanged" and res["cosmetic"] == 3
    assert git(bot, "status", "--porcelain") == ""
    assert remote_head(remote) == head


def test_data_change_is_committed_and_pushed(repos):
    remote, bot, _ = repos
    edit_json(bot / "web/data/meta.json", lambda m: m.update(generated_at="2026-12-08T06:17:00Z"))
    edit_json(bot / "web/data/fixtures.json", lambda f: f.append({"id": 2}))
    res = run(bot)
    assert res["status"] == "pushed" and res["files"] == 2
    assert remote_head(remote) == res["commit"]
    assert git(remote, "log", "-1", "--format=%s", "main") == "data: refresh snapshots for gameweek 15"


def test_new_reference_file_is_published(repos):
    remote, bot, _ = repos
    ref = bot / "engine/reference/fpl_ep/2026-27/gw15.json"
    ref.parent.mkdir(parents=True)
    ref.write_text('{"season": "2026-27", "gw": 15, "captured_at": "2026-12-07T13:40:00Z", "ep": {"15": 5.0}}\n',
                   encoding="utf-8")
    assert run(bot)["status"] == "pushed"
    assert "engine/reference/fpl_ep/2026-27/gw15.json" in git(remote, "ls-tree", "-r", "--name-only", "main")


def test_concurrent_user_commit_is_rebased_not_overwritten(repos):
    remote, bot, user = repos
    (user / "README.md").write_text("FPL Edge, edited by the user\n", encoding="utf-8")
    git(user, "commit", "-qam", "docs: user edit")
    git(user, "push", "-q", "origin", "main")
    user_commit = git(user, "rev-parse", "HEAD")

    edit_json(bot / "web/data/fixtures.json", lambda f: f.append({"id": 2}))
    res = run(bot)
    assert res["status"] == "pushed"
    log = git(remote, "log", "--format=%H %s", "main").splitlines()
    assert log[0].split()[0] == res["commit"] and log[1].split()[0] == user_commit  # linear, user kept
    assert git(remote, "show", "main:README.md") == "FPL Edge, edited by the user"


def test_conflict_aborts_without_forcing(repos):
    remote, bot, user = repos
    edit_json(user / "web/data/fixtures.json", lambda f: f.append({"id": 99}))
    git(user, "commit", "-qam", "data: manual fix")
    git(user, "push", "-q", "origin", "main")
    user_commit = git(user, "rev-parse", "HEAD")

    edit_json(bot / "web/data/fixtures.json", lambda f: f.append({"id": 2}))
    with pytest.raises(PB.PublishError, match="rebase"):
        run(bot)
    assert remote_head(remote) == user_commit  # the user's commit is untouched
    assert not (bot / ".git" / "rebase-merge").exists() and not (bot / ".git" / "rebase-apply").exists()


def test_deletions_are_refused(repos):
    remote, bot, _ = repos
    head = remote_head(remote)
    (bot / "web/data/players/2.json").unlink()
    with pytest.raises(PB.PublishError, match="deletions"):
        run(bot)
    assert remote_head(remote) == head


def test_invalid_snapshots_are_refused(repos):
    remote, bot, _ = repos
    head = remote_head(remote)
    edit_json(bot / "web/data/captain.json", lambda c: c.update(backtest=None))
    with pytest.raises(PB.PublishError, match="backtest block is null"):
        run(bot)
    assert remote_head(remote) == head
    assert git(bot, "log", "-1", "--format=%s") == "initial"  # nothing committed locally either


@pytest.mark.parametrize("stage", [False, True])
def test_tracked_changes_outside_data_paths_are_refused_before_committing(repos, stage):
    remote, bot, _ = repos
    head = remote_head(remote)
    (bot / "README.md").write_text("FPL Edge, modified during the run\n", encoding="utf-8")
    if stage:
        git(bot, "add", "README.md")
    (bot / "notes.txt").write_text("untracked files are ignored\n", encoding="utf-8")
    edit_json(bot / "web/data/fixtures.json", lambda f: f.append({"id": 2}))
    assert PB.dirty_outside(bot) == ["README.md"]
    with pytest.raises(PB.PublishError, match="outside"):
        run(bot)
    assert remote_head(remote) == head and git(bot, "log", "-1", "--format=%s") == "initial"


def test_dry_run_changes_nothing(repos):
    remote, bot, _ = repos
    head = remote_head(remote)
    edit_json(bot / "web/data/fixtures.json", lambda f: f.append({"id": 2}))
    res = run(bot, dry_run=True)
    assert res["status"] == "would-publish"
    assert remote_head(remote) == head and git(bot, "log", "-1", "--format=%s") == "initial"
    assert "fixtures.json" in git(bot, "status", "--porcelain")


def test_dry_run_reports_files_and_fields(repos, caplog):
    remote, bot, _ = repos
    head = remote_head(remote)
    status_before = git(bot, "status", "--porcelain")
    edit_json(bot / "web/data/meta.json", lambda m: m.update(generated_at="2026-12-08T06:17:00Z"))
    edit_json(bot / "web/data/planner.json", lambda p: p["wildcard"].update(seconds=11.9))
    edit_json(bot / "web/data/fixtures.json", lambda f: f[0].update(id=2))
    for pid in (1, 2):
        edit_json(bot / f"web/data/players/{pid}.json", lambda p: p.update(own=12.5))
    ref = bot / "engine/reference/fpl_ep/2026-27/gw15.json"
    ref.parent.mkdir(parents=True)
    ref.write_text('{"gw": 15, "ep": {"15": 5.0}}\n', encoding="utf-8")
    with caplog.at_level("INFO", logger="fpl_edge.publish"):
        res = run(bot, dry_run=True)
    assert res["status"] == "would-publish" and res["files"] == 6 and res["added"] == 1
    assert res["groups"] == {"engine/reference/fpl_ep/2026-27/gw15.json": {"added": 1},
                             "web/data/fixtures.json": {"changed": 1},
                             "web/data/meta.json": {"timestamp_only": 1},
                             "web/data/planner.json": {"timestamp_only": 1},
                             "web/data/players/*.json": {"changed": 2}}
    text = caplog.text
    assert "dry run, 6 files would be published" in text
    assert "files: 3 changed, 2 timestamp-only, 1 added" in text
    assert re.search(r"web/data/players/\*\.json :: own +2 files, 2 values  \(added 2\)", text)
    assert re.search(r"web/data/fixtures\.json :: \[\]\.id +1 file, 1 value  max \|delta\| 1  "
                     r"e\.g\. web/data/fixtures\.json: 1 -> 2", text)
    # the report reads the working tree and HEAD only: nothing staged, committed or pushed
    assert remote_head(remote) == head and git(bot, "log", "-1", "--format=%s") == "initial"
    assert git(bot, "diff", "--cached", "--name-only") == "" and status_before == ""
