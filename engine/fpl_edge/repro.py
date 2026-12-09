"""Field-by-field comparison of two snapshot exports (lot 1.6, build reproducibility).

Answers "what changed between these two exports, and where?" in a few lines, even when hundreds of files
differ:

- files are grouped: the numbered files of one folder (`players/123.json`) form one group, `players/*.json`;
- inside a file, every differing value is reported under a field pattern where list positions are collapsed
  (`projection[].xp`), with the number of files and values concerned and the largest numeric change;
- keys that change on every run without the data changing (snapshots.VOLATILE_KEYS) are ignored, as in
  `publish`: a file whose only differences are such keys is "timestamp-only".

Used by `publish --dry-run` (working tree against HEAD) and by tools/repro_check.py (two directories).
"""
from __future__ import annotations

import json
from collections.abc import Iterable, Iterator
from pathlib import Path

from . import snapshots as SN


class _Absent:
    """A key or file that does not exist on one side."""

    def __repr__(self) -> str:
        return "<absent>"


ABSENT = _Absent()
STATES = ("changed", "timestamp_only", "identical", "added", "removed")


# ---------------------------------------------------------------------------- values
def group_of(rel: str) -> str:
    """`web/data/players/123.json` -> `web/data/players/*.json`; any other path is its own group."""
    rel = rel.replace("\\", "/")
    head, _, name = rel.rpartition("/")
    stem, dot, ext = name.partition(".")
    if stem.isdigit():
        name = f"*{dot}{ext}"
    return f"{head}/{name}" if head else name


def parse(name: str, data: bytes):
    """JSON files are compared as parsed values; anything else (or JSON that does not parse) as bytes."""
    if name.endswith(".json"):
        try:
            return json.loads(data.decode("utf-8"))
        except ValueError:
            pass
    return data


def _same(a, b) -> bool:
    if isinstance(a, bool) or isinstance(b, bool):  # JSON true is not 1
        return type(a) is type(b) and a == b
    return a == b


def _is_num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def leaf_diffs(old, new, path: str = "", volatile: frozenset = SN.VOLATILE_KEYS) -> Iterator[tuple[str, str, object, object]]:
    """Differing values as (field, kind, old, new), kind in changed / added / removed / resized.
    Dict keys are walked in a stable order; list positions are written `[]`; a list whose length changed is
    reported once (`resized`, old and new lengths) since its elements no longer line up."""
    if isinstance(old, dict) and isinstance(new, dict):
        for k in list(old) + [k for k in new if k not in old]:
            if k in volatile:
                continue
            sub = f"{path}.{k}" if path else str(k)
            a, b = old.get(k, ABSENT), new.get(k, ABSENT)
            if a is ABSENT:
                yield sub, "added", ABSENT, b
            elif b is ABSENT:
                yield sub, "removed", a, ABSENT
            else:
                yield from leaf_diffs(a, b, sub, volatile)
    elif isinstance(old, list) and isinstance(new, list):
        if len(old) != len(new):
            yield f"{path}[]", "resized", len(old), len(new)
        else:
            for a, b in zip(old, new):
                yield from leaf_diffs(a, b, f"{path}[]", volatile)
    elif not _same(old, new):
        yield path or "<value>", "changed", old, new


def _short(v, width: int = 60) -> str:
    if v is ABSENT:
        return "<absent>"
    if isinstance(v, bytes):
        return f"<{len(v)} bytes>"
    s = json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    return s if len(s) <= width else s[: width - 3] + "..."


# ---------------------------------------------------------------------------- comparison
def compare(pairs: Iterable[tuple[str, object, object]]) -> dict:
    """pairs: (relative path, old, new) with ABSENT for a missing file and values from `parse`.

    Returns {"totals": {state: n}, "groups": {group: {state: n}}, "fields": [...]} where each field entry is
    {group, field, files, values, kinds, max_delta, example}, sorted by files then values (descending)."""
    groups: dict[str, dict[str, int]] = {}
    fields: dict[tuple[str, str], dict] = {}
    for rel, old, new in pairs:
        g = group_of(rel)
        state = _file_state(rel, g, old, new, fields)
        groups.setdefault(g, dict.fromkeys(STATES, 0))[state] += 1
    totals = {s: sum(v[s] for v in groups.values()) for s in STATES}
    ranked = sorted(fields.values(), key=lambda f: (-f["files"], -f["values"], f["group"], f["field"]))
    return {"totals": totals, "groups": dict(sorted(groups.items())), "fields": ranked}


def _file_state(rel: str, group: str, old, new, fields: dict) -> str:
    if old is ABSENT:
        return "added" if new is not ABSENT else "identical"
    if new is ABSENT:
        return "removed"
    if isinstance(old, bytes) or isinstance(new, bytes):
        diffs = [] if old == new else [("<file>", "changed", old, new)]
    else:
        diffs = list(leaf_diffs(old, new))
    if not diffs:
        return "identical" if _same(old, new) or old == new else "timestamp_only"
    counted = set()
    for field, kind, a, b in diffs:
        st = fields.setdefault((group, field), {"group": group, "field": field, "files": 0, "values": 0,
                                                "kinds": {}, "max_delta": None, "example": None})
        st["values"] += 1
        st["kinds"][kind] = st["kinds"].get(kind, 0) + 1
        if field not in counted:
            st["files"] += 1
            counted.add(field)
        if _is_num(a) and _is_num(b):
            d = abs(b - a)
            st["max_delta"] = d if st["max_delta"] is None else max(st["max_delta"], d)
        if st["example"] is None:
            st["example"] = {"file": rel, "old": _short(a), "new": _short(b)}
    return "changed"


def _files(root: Path) -> set[str]:
    return {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()} if root.is_dir() else set()


def compare_dirs(old_dir: Path, new_dir: Path) -> dict:
    """Compare two export directories file by file (files present on one side only count as added/removed)."""
    old_dir, new_dir = Path(old_dir), Path(new_dir)

    def pairs():
        for rel in sorted(_files(old_dir) | _files(new_dir)):
            a, b = old_dir / rel, new_dir / rel
            old = parse(rel, a.read_bytes()) if a.is_file() else ABSENT
            new = parse(rel, b.read_bytes()) if b.is_file() else ABSENT
            yield rel, old, new

    return compare(pairs())


def has_data_changes(report: dict) -> bool:
    t = report["totals"]
    return t["changed"] + t["added"] + t["removed"] > 0


def group_counts(report: dict) -> dict[str, dict[str, int]]:
    """Per group, the states that occur (identical files left out): compact enough for one log line."""
    return {g: {s: n for s, n in v.items() if n and s != "identical"} for g, v in report["groups"].items()
            if any(n for s, n in v.items() if s != "identical")}


def _n(k: int, word: str) -> str:
    return f"{k} {word}" if k == 1 else f"{k} {word}s"


def format_report(report: dict, top: int = 15) -> str:
    """Readable summary: totals, groups with differences, then the `top` fields that changed in most files."""
    labels = {"changed": "changed", "timestamp_only": "timestamp-only", "identical": "identical",
              "added": "added", "removed": "removed"}

    def states(d: dict) -> str:
        return ", ".join(f"{d[s]} {labels[s]}" for s in STATES if d.get(s))

    t = report["totals"]
    lines = [f"files: {states(t) or 'none'}"]
    shown = [(g, v) for g, v in report["groups"].items() if any(v[s] for s in STATES if s != "identical")]
    if shown:
        width = max(len(g) for g, _ in shown)
        lines.append("by group:")
        lines += [f"  {g:<{width}}  {states(v)}" for g, v in shown]
    if report["fields"]:
        rows = report["fields"][:top]
        fw = max(len(f"{f['group']} :: {f['field']}") for f in rows)
        lines.append(f"fields that differ ({len(report['fields'])} in all, top {len(rows)}):")
        for f in rows:
            name = f"{f['group']} :: {f['field']}"
            delta = "" if f["max_delta"] is None else f"  max |delta| {f['max_delta']:.4g}"
            kinds = "" if set(f["kinds"]) == {"changed"} else "  (" + ", ".join(f"{k} {n}" for k, n in f["kinds"].items()) + ")"
            ex = f["example"]
            lines.append(f"  {name:<{fw}}  {_n(f['files'], 'file')}, {_n(f['values'], 'value')}{delta}{kinds}"
                         f"  e.g. {ex['file']}: {ex['old']} -> {ex['new']}")
    return "\n".join(lines)
