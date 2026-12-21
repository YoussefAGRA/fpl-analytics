"""Offline validation of .github/workflows/refresh.yml (no YAML library needed, nothing downloaded).

    python tools/workflow_check.py [path/to/workflow.yml]

1. `parse_yaml`: a strict parser for the block-style YAML subset GitHub workflows use (mappings, sequences,
   plain / quoted scalars, `|` and `>` block scalars, comments). Anything outside that subset (tabs, flow
   collections, anchors, tags, duplicate keys, inconsistent indentation, `key: value: x`) is an error rather
   than a guess.
2. `check_workflow`: structural and functional rules for this repository's refresh workflow.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent
REPO = ENGINE.parent
DEFAULT = REPO / ".github" / "workflows" / "refresh.yml"


class YamlError(ValueError):
    def __init__(self, line: int, msg: str):
        super().__init__(f"line {line}: {msg}")
        self.line = line


# ---------------------------------------------------------------------------- YAML subset parser
def _strip_comment(s: str) -> str:
    quote = None
    for i, c in enumerate(s):
        if quote:
            if c == quote:
                quote = None
        elif c in "'\"" and (i == 0 or s[i - 1] in " :-[{,"):
            quote = c
        elif c == "#" and (i == 0 or s[i - 1] in " \t"):
            return s[:i]
    return s


def _split_key(content: str, line: int):
    """'key: value' -> (key, value); None if the content is not a mapping entry."""
    if content[:1] in "'\"":
        q = content[0]
        end = content.find(q, 1)
        if end < 0:
            raise YamlError(line, "unterminated quoted key")
        key, rest = content[1:end], content[end + 1:]
        if not (rest == ":" or rest.startswith(": ")):
            return None
        return key, rest[1:].strip()
    m = re.match(r"^([^\s'\"#][^:]*?)\s*:(?:\s+(.*)|$)", content)
    if not m:
        return None
    key = m.group(1)
    if key.startswith("- ") or key == "-":
        return None
    return key, (m.group(2) or "").strip()


_INT = re.compile(r"^[-+]?\d+$")


def _scalar(text: str, line: int):
    if text[:1] == '"':
        if len(text) < 2 or not text.endswith('"'):
            raise YamlError(line, f"unterminated double-quoted string: {text}")
        body = text[1:-1]
        if re.search(r'(?<!\\)"', body):
            raise YamlError(line, f"unescaped quote inside string: {text}")
        return bytes(body, "utf-8").decode("unicode_escape")
    if text[:1] == "'":
        if len(text) < 2 or not text.endswith("'"):
            raise YamlError(line, f"unterminated single-quoted string: {text}")
        return text[1:-1].replace("''", "'")
    if text[:1] in "[{&*!%@`|>":
        raise YamlError(line, f"unsupported YAML construct (flow/anchor/tag/reserved): {text}")
    if re.search(r":\s", text) or text.endswith(":"):
        raise YamlError(line, f"mapping value not allowed in a plain scalar: {text}")
    if text in ("true", "True", "TRUE"):
        return True
    if text in ("false", "False", "FALSE"):
        return False
    if text in ("null", "~", ""):
        return None
    if _INT.match(text):
        return int(text)
    return text


class _Parser:
    def __init__(self, text: str):
        self.raw = text.splitlines()
        self.i = 0

    def _line(self, i: int):
        raw = self.raw[i]
        lead = raw[: len(raw) - len(raw.lstrip(" \t"))]
        if "\t" in lead:
            raise YamlError(i + 1, "tab in indentation")
        content = _strip_comment(raw).rstrip()
        if not content.strip():
            return None
        ind = len(content) - len(content.lstrip(" "))
        return ind, content[ind:]

    def peek(self):
        j = self.i
        while j < len(self.raw):
            t = self._line(j)
            if t is not None:
                return j, t[0], t[1]
            j += 1
        return None

    def node(self, ind: int):
        nxt = self.peek()
        if nxt is None:
            return None
        _, _, content = nxt
        if content == "-" or content.startswith("- "):
            return self.seq(ind)
        return self.mapping(ind)

    def mapping(self, ind: int, first: tuple | None = None) -> dict:
        out: dict = {}
        if first is not None:
            key, value, line = first
            out[key] = value
        while True:
            nxt = self.peek()
            if nxt is None:
                break
            j, k, content = nxt
            if k < ind:
                break
            if k > ind:
                raise YamlError(j + 1, f"unexpected indentation ({k} spaces, expected {ind})")
            if content == "-" or content.startswith("- "):
                break  # a sequence at this level belongs to the parent key
            kv = _split_key(content, j + 1)
            if kv is None:
                raise YamlError(j + 1, f"expected 'key: value', got: {content}")
            key, rest = kv
            if key in out:
                raise YamlError(j + 1, f"duplicate key '{key}'")
            self.i = j + 1
            out[key] = self.value(rest, ind, j + 1)
        return out

    def seq(self, ind: int) -> list:
        out = []
        while True:
            nxt = self.peek()
            if nxt is None:
                break
            j, k, content = nxt
            if k != ind or not (content == "-" or content.startswith("- ")):
                if k > ind:
                    raise YamlError(j + 1, "unexpected indentation inside a sequence")
                break
            item = content[1:].lstrip(" ")
            item_ind = ind + (len(content) - len(item))
            self.i = j + 1
            if not item:
                nxt2 = self.peek()
                out.append(self.node(nxt2[1]) if nxt2 and nxt2[1] > ind else None)
                continue
            kv = _split_key(item, j + 1)
            if kv is not None:
                key, rest = kv
                value = self.value(rest, item_ind, j + 1)
                out.append(self.mapping(item_ind, first=(key, value, j + 1)))
            else:
                out.append(_scalar(item, j + 1))
        return out

    def value(self, rest: str, ind: int, line: int):
        if rest == "":
            nxt = self.peek()
            if nxt and (nxt[1] > ind or (nxt[1] == ind and (nxt[2] == "-" or nxt[2].startswith("- ")))):
                return self.node(nxt[1])
            return None
        if re.match(r"^[|>][+-]?$", rest):
            return self.block_scalar(ind, rest, line)
        return _scalar(rest, line)

    def block_scalar(self, ind: int, style: str, line: int) -> str:
        lines, block_ind = [], None
        while self.i < len(self.raw):
            raw = self.raw[self.i]
            if not raw.strip():
                lines.append("")
                self.i += 1
                continue
            k = len(raw) - len(raw.lstrip(" "))
            if k <= ind:
                break
            if block_ind is None:
                block_ind = k
            elif k < block_ind:
                raise YamlError(self.i + 1, "block scalar line less indented than the first one")
            lines.append(raw[block_ind:])
            self.i += 1
        while lines and lines[-1] == "":
            lines.pop()
        if block_ind is None:
            raise YamlError(line, "empty block scalar")
        text = "\n".join(lines) if style[0] == "|" else " ".join(lines)
        return text if style.endswith("-") else text + "\n"


def parse_yaml(text: str):
    p = _Parser(text)
    first = p.peek()
    if first is None:
        return None
    doc = p.node(first[1])
    rest = p.peek()
    if rest is not None:
        raise YamlError(rest[0] + 1, f"unexpected content after the document: {rest[2]}")
    return doc


# ---------------------------------------------------------------------------- workflow rules
TOP_KEYS = {"name", "run-name", "on", "permissions", "concurrency", "jobs", "env", "defaults"}
STEP_KEYS = {"name", "id", "if", "uses", "with", "run", "env", "working-directory", "shell",
             "continue-on-error", "timeout-minutes"}
PIN = re.compile(r"^[\w.-]+/[\w.-]+(?:/[\w./-]+)?@[0-9a-f]{40}$")
CRON_FIELD = re.compile(r"^[\d*/,\-]+$")
EXPR = re.compile(r"\$\{\{(.*?)\}\}", re.S)


def _fpl_edge_commands() -> set[str]:
    r = subprocess.run([sys.executable, "-m", "fpl_edge", "--help"], cwd=ENGINE, capture_output=True, text=True)
    m = re.search(r"\{([a-z,\-]+)\}", r.stdout)
    return set(m.group(1).split(",")) if m else set()


def check_workflow(path: Path = DEFAULT, text: str | None = None) -> list[str]:
    text = Path(path).read_text(encoding="utf-8") if text is None else text
    errors: list[str] = []
    try:
        wf = parse_yaml(text)
    except YamlError as e:
        return [f"YAML: {e}"]
    if not isinstance(wf, dict):
        return ["YAML: the document is not a mapping"]
    for k in set(wf) - TOP_KEYS:
        errors.append(f"unknown top-level key '{k}'")

    on = wf.get("on") or {}
    crons = [str((s or {}).get("cron", "")) for s in (on.get("schedule") or [])]
    for s in (on.get("schedule") or []):
        fields = str((s or {}).get("cron", "")).split()
        if len(fields) != 5 or not all(CRON_FIELD.match(f) for f in fields):
            errors.append(f"invalid cron: {s}")
    inputs = ((on.get("workflow_dispatch") or {}).get("inputs") or {})
    for name, spec in inputs.items():
        t = (spec or {}).get("type")
        if t not in ("boolean", "string", "choice", "number", "environment"):
            errors.append(f"input '{name}': unknown type {t}")
        if t == "boolean" and not isinstance(spec.get("default"), bool):
            errors.append(f"input '{name}': boolean default expected")

    perms = wf.get("permissions")
    if perms != {"contents": "write"}:
        errors.append(f"permissions must be exactly contents: write (least privilege), got {perms}")

    secrets_ok = {"VERCEL_DEPLOY_HOOK", "GITHUB_TOKEN"}
    commands = _fpl_edge_commands()
    for job_name, job in (wf.get("jobs") or {}).items():
        if not job.get("runs-on"):
            errors.append(f"job {job_name}: no runs-on")
        elif job["runs-on"] in ("ubuntu-latest",):
            errors.append(f"job {job_name}: runs-on should be a fixed image, not {job['runs-on']}")
        if not isinstance(job.get("timeout-minutes"), int):
            errors.append(f"job {job_name}: timeout-minutes missing")
        steps = job.get("steps") or []
        ids = {s.get("id") for s in steps if isinstance(s, dict) and s.get("id")}
        names = []
        for n, s in enumerate(steps, 1):
            label = s.get("name") or s.get("uses") or f"step {n}"
            names.append(label)
            for k in set(s) - STEP_KEYS:
                errors.append(f"{label}: unknown key '{k}'")
            if ("uses" in s) == ("run" in s):
                errors.append(f"{label}: needs exactly one of uses / run")
            if "uses" in s and not PIN.match(str(s["uses"])):
                errors.append(f"{label}: action not pinned to a full commit SHA: {s['uses']}")
            wd = s.get("working-directory")
            if wd and not (REPO / wd).is_dir():
                errors.append(f"{label}: working-directory {wd} does not exist")
            blob = " ".join(str(v) for v in (s.get("if"), s.get("run"), s.get("with"), s.get("env")) if v)
            for expr in EXPR.findall(blob) + ([s["if"]] if isinstance(s.get("if"), str) and "${{" not in s["if"] else []):
                for ref in re.findall(r"inputs\.(\w+)", expr):
                    if ref not in inputs:
                        errors.append(f"{label}: unknown input '{ref}'")
                for ref in re.findall(r"steps\.([\w-]+)\.outputs", expr):
                    if ref not in ids:
                        errors.append(f"{label}: unknown step id '{ref}'")
                # a step that tells the runs apart by their cron must name one that exists, or it never matches
                for ref in re.findall(r"github\.event\.schedule\s*[!=]=\s*'([^']*)'", expr):
                    if ref not in crons:
                        errors.append(f"{label}: github.event.schedule compared with '{ref}', not a declared cron")
                for ref in re.findall(r"secrets\.(\w+)", expr):
                    if ref not in secrets_ok:
                        errors.append(f"{label}: unexpected secret '{ref}'")
            run = s.get("run") or ""
            if re.search(r"git\s+push\b[^\n]*(--force|-f\b)|--force-with-lease", run):
                errors.append(f"{label}: force push is forbidden")
            for cmd in re.findall(r"python -m fpl_edge (\w+)", run):
                if commands and cmd not in commands:
                    errors.append(f"{label}: unknown engine command '{cmd}'")
            for f in re.findall(r"-r\s+(\S+)", run):
                if not (REPO / f).exists():
                    errors.append(f"{label}: requirements file {f} does not exist")
            dep = (s.get("with") or {}).get("cache-dependency-path")
            if dep and not (REPO / dep).exists():
                errors.append(f"{label}: cache-dependency-path {dep} does not exist")

        def pos(prefix: str) -> int:
            for i, nm in enumerate(names):
                if str(nm).startswith(prefix):
                    return i
            errors.append(f"job {job_name}: missing step '{prefix}'")
            return -1

        order = ["Install engine", "Restore engine cache", "Unit tests", "Fetch", "Build projections",
                 "Sync the pre-deadline", "Export snapshots", "Check snapshots", "Save engine cache", "Publish",
                 "Trigger Vercel deploy hook"]
        idx = [pos(p) for p in order]
        if all(i >= 0 for i in idx) and idx != sorted(idx):
            errors.append(f"job {job_name}: steps out of order (expected {' -> '.join(order)})")
        by_name = {str(s.get("name")): s for s in steps}
        save = next((s for nm, s in by_name.items() if nm.startswith("Save engine cache")), {})
        if save and save.get("if") != "always()":
            errors.append("Save engine cache must run with if: always()")
        pub = by_name.get("Publish") or {}
        if pub and "git config user.name" not in (pub.get("run") or ""):
            errors.append("Publish must set the git identity before publishing")
    for line_no, raw in enumerate(text.splitlines(), 1):
        if re.search(r"^\s*-?\s*uses:\s*\S+@[0-9a-f]{40}\s*$", raw):
            errors.append(f"line {line_no}: pinned action without a '# vX.Y.Z' version comment")
    return errors


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    errors = check_workflow(path)
    for e in errors:
        print("KO", e)
    print(f"{path}: {'valid' if not errors else f'{len(errors)} problem(s)'}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
