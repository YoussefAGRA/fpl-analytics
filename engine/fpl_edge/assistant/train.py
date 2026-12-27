"""Train the assistant's question reader and write it for the browser (lot 20).

    engine/.venv/Scripts/python -m fpl_edge.assistant.train            # train, mark, write the model
    engine/.venv/Scripts/python -m fpl_edge.assistant.train --compare  # also cross-validate against a linear model

A small neural network (hashed words and letter groups, one hidden layer) learns the kind of question from the
examples of questions.py. It is marked on questions written by hand that it never sees: practice.tsv, looked at while
the examples were being improved, and exam.tsv, kept for the final mark. An example identical to one of those
questions is taken out of the training set first. Needs Node, to hide names with the site's own code.
"""
from __future__ import annotations

import argparse
import base64
import collections
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.neural_network import MLPClassifier

from .questions import LABELS, make

HERE = Path(__file__).parent
OUT = HERE.parents[2] / "web" / "src" / "lib" / "assistant" / "model.json"
BUCKETS, HIDDEN = 4096, 48
SURE = 0.8  # the same as in answer.ts: below it the assistant asks what was meant


def clean(text: str) -> str:
    """What the site's reader does to a question once the names are hidden."""
    text = re.sub(r"\b\d+\b", "xnum", " ".join(re.findall(r"[a-z0-9]+", text)))
    return re.sub(r"\b(xplayer|xclub) s\b", r"\1", text)


def _hash(s: str) -> int:
    h = 0x811C9DC5
    for c in s:
        h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    return h


_memo: dict[str, int] = {}


def features(masked: str) -> list[int]:
    """The same features as features() in web/src/lib/assistant/understand.ts."""
    w = masked.split()
    names = ["w " + x for x in w]
    for x in w:
        if x in ("xplayer", "xclub", "xnum", "xmoney", "xhit"):
            continue
        c = f"<{x}>"
        names += ["c " + c[k:k + n] for n in (3, 4) for k in range(len(c) - n + 1)]
    edge = ["<s>", *w, "</s>"]
    if w:
        names += [f"b {a} {b}" for a, b in zip(edge, edge[1:])]
    names += [f"n {min(w.count('xplayer'), 3)}", f"l {min(len(w), 8)}"]
    for n in names:
        if n not in _memo:
            _memo[n] = _hash(n) % BUCKETS
    return sorted({_memo[n] for n in names})


def matrix(texts: list[str]) -> csr_matrix:
    rows = [features(t) for t in texts]
    ptr = np.cumsum([0, *map(len, rows)])
    data = np.concatenate([np.full(len(r), 1 / np.sqrt(len(r)), np.float32) for r in rows])
    return csr_matrix((data, np.concatenate(rows), ptr), shape=(len(texts), BUCKETS))


def network() -> MLPClassifier:
    return MLPClassifier((HIDDEN,), alpha=1e-4, batch_size=256, learning_rate_init=3e-3, max_iter=12, random_state=20)


def masked(name: str, words: list[str]) -> list[dict]:
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "words.json").write_text(json.dumps(words))
        run = subprocess.run(["node", "--no-warnings", str(HERE / "mask.ts"), str(HERE / name), str(Path(tmp) / "words.json")],
                             capture_output=True, check=True, encoding="utf-8")
    return [json.loads(line) for line in run.stdout.splitlines()]


def mark(net, rows: list[dict]) -> tuple[float, list[tuple[str, str, str, float]]]:
    p = net.predict_proba(matrix([r["masked"] for r in rows]))
    got = [LABELS[i] for i in p.argmax(1)]
    wrong = [(r["label"], g, r["masked"], float(m)) for r, g, m in zip(rows, got, p.max(1)) if r["label"] != g]
    return 1 - len(wrong) / len(rows), wrong


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compare", action="store_true")
    ap.add_argument("--exam", action="store_true", help="show the exam's mistakes too (the final mark only)")
    args = ap.parse_args()
    data = [(clean(t), label, lang, g) for t, label, lang, g in make()]
    count = collections.Counter(w for t, *_ in data for w in set(t.split()))
    words = sorted(w for w, n in count.items() if n >= 20 and len(w) > 1 and not re.fullmatch(r"x(player|club|num|money|hit)", w))
    practice, exam = masked("practice.tsv", words), masked("exam.tsv", words)
    held = {r["masked"] for r in practice + exam}
    before = len(data)
    data = [d for d in data if d[0] not in held]
    x, y = matrix([d[0] for d in data]), np.array([LABELS.index(d[1]) for d in data])
    print(f"{len(data)} examples ({before - len(data)} identical to a held-out question removed), {len(LABELS)} kinds of question")
    if args.compare:
        groups = np.array([d[3] for d in data])
        for name, new in (("linear", lambda: LogisticRegression(C=10, max_iter=300)), ("network", network)):
            first = top = beside = asked = 0.0
            for a, b in GroupKFold(4).split(x, y, groups):
                p = new().fit(x[a], y[a]).predict_proba(x[b])
                first += (p.argmax(1) == y[b]).mean() / 4
                top += (np.argsort(-p, 1)[:, :3] == y[b][:, None]).any(1).mean() / 4
                beside += ((p.max(1) >= SURE) & (p.argmax(1) != y[b])).mean() / 4
                asked += (p.max(1) < SURE).mean() / 4
            print(f"{name}: wordings of a family never seen: {first:.1%} first, {top:.1%} in the first three; "
                  f"at {SURE}: {beside:.1%} answered beside the point, {asked:.1%} asked again")
    net = network().fit(x, y)
    for name, rows in (("practice", practice), ("exam", exam)):
        score, wrong = mark(net, rows)
        print(f"{name}: {score:.1%} of {len(rows)} questions")
        if name == "practice" or args.exam:
            for want, got, text, p in wrong:
                print(f"   {want:10} read as {got:10} {p:.2f}  {text}")

    def pack(w: np.ndarray) -> tuple[str, float]:
        scale = float(np.abs(w).max() / 127)
        return base64.b64encode(np.round(w / scale).astype(np.int8).tobytes()).decode(), scale

    (w1, s1), (w2, s2) = map(pack, net.coefs_)
    sample = [r["masked"] for r in practice[::12]]
    checks = [[t, LABELS[i], round(float(p), 3)] for t, i, p in zip(sample, *(lambda q: (q.argmax(1), q.max(1)))(net.predict_proba(matrix(sample))))]
    model = {"labels": LABELS, "buckets": BUCKETS, "hidden": HIDDEN, "w1": w1, "s1": s1, "b1": net.intercepts_[0].round(5).tolist(),
             "w2": w2, "s2": s2, "b2": net.intercepts_[1].round(5).tolist(), "words": words, "checks": checks,
             "trained": {"examples": len(data), "practice": round(mark(net, practice)[0], 4), "exam": round(mark(net, exam)[0], 4)}}
    OUT.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{OUT.relative_to(HERE.parents[2])}: {os.path.getsize(OUT) / 1024:.0f} kB")


if __name__ == "__main__":
    main()
