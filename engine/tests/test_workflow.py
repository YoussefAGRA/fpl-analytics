"""The refresh workflow is validated offline (tools/workflow_check.py): YAML subset + repository rules."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from workflow_check import DEFAULT, YamlError, check_workflow, parse_yaml  # noqa: E402

SRC = DEFAULT.read_text(encoding="utf-8")


def test_real_workflow_is_valid():
    assert check_workflow(DEFAULT) == []


def test_parsed_structure():
    wf = parse_yaml(SRC)
    assert wf["permissions"] == {"contents": "write"}
    assert wf["on"]["schedule"] == [{"cron": "17 6 * * *"}, {"cron": "17 17 * * *"}, {"cron": "17 1 * * *"}]
    inputs = wf["on"]["workflow_dispatch"]["inputs"]
    assert inputs["backtest"]["default"] is False and inputs["dry_run"]["default"] is False
    job = wf["jobs"]["refresh"]
    assert job["runs-on"] == "ubuntu-24.04"
    steps = {s.get("name") or s["uses"].split("@")[0]: s for s in job["steps"]}
    assert steps["Publish"]["id"] == "publish"
    assert "python -m fpl_edge publish\n" in steps["Publish"]["run"]
    assert steps["Publish (dry run)"]["run"].strip() == "python -m fpl_edge publish --dry-run"
    # the evening and night runs do not check whether a backtest is due, so they never run one nor the guard
    assert steps["Is a backtest due"]["if"] == (
        "${{ github.event.schedule != '17 17 * * *' && github.event.schedule != '17 1 * * *' }}")
    assert "steps.due.outputs.backtest == 'true'" in steps["Backtest"]["if"]
    assert "steps.due.outputs.backtest == 'true'" in steps["Backtest guard"]["if"]


@pytest.mark.parametrize("old,new", [
    ("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", "actions/checkout@v7"),
    ("inputs.dry_run != true", "inputs.dryrun != true"),
    ("steps.publish.outputs", "steps.pub.outputs"),
    ("permissions:\n  contents: write", "permissions: write-all"),
    ("python -m fpl_edge publish\n", "python -m fpl_edge publish\n          git push --force\n"),
    ("python -m fpl_edge check", "python -m fpl_edge chek"),
    ("if: always()", "if: success()"),
    ('- cron: "17 17 * * *"', '- cron: "30 17 * * *"'),  # the evening check would name a cron that no longer exists
    ('- cron: "17 1 * * *"', '- cron: "30 1 * * *"'),  # the same for the night one
])
def test_rule_violations_are_reported(old, new):
    assert old in SRC
    assert check_workflow(text=SRC.replace(old, new, 1))


@pytest.mark.parametrize("text", [
    "a:\n\tb: 1\n",              # tab indentation
    "a: 1\na: 2\n",              # duplicate key
    "a:\n  b: 1\n   c: 2\n",     # inconsistent indentation
    "a: {b: 1}\n",               # flow mapping
    "a: b: c\n",                 # mapping value in a plain scalar
    'a: "unterminated\n',
])
def test_yaml_outside_the_subset_is_an_error(text):
    with pytest.raises(YamlError):
        parse_yaml(text)


def test_yaml_scalars_and_block_text():
    doc = parse_yaml("a: 'x # not a comment'  # comment\nb: true\nc: 300\nd: |\n  one\n  two\ne:\n  - f: 1\n    g: \"h\"\n")
    assert doc == {"a": "x # not a comment", "b": True, "c": 300, "d": "one\ntwo\n", "e": [{"f": 1, "g": "h"}]}
