"""The assistant's question reader (lot 20): the examples it learns from, and the model the site carries."""
import base64
import collections
import json
import re

import numpy as np
import pytest

from fpl_edge.assistant import train
from fpl_edge.assistant.questions import LABELS, make


@pytest.fixture(scope="module")
def examples():
    return make(per_label=120)


@pytest.fixture(scope="module")
def model():
    return json.loads(train.OUT.read_text(encoding="utf-8"))


def test_every_kind_of_question_has_examples_in_both_languages(examples):
    count = collections.Counter((label, lang) for _, label, lang, _ in examples)
    assert set(count) == {(label, lang) for label in LABELS for lang in ("en", "fr")}
    assert min(count.values()) >= 40


def test_examples_are_plain_text_and_reproducible(examples):
    assert examples == make(per_label=120)
    assert [t for t, *_ in examples if re.search(r"[@\[\]|{}]|  ", t) or not t.strip()] == []


def test_the_exam_covers_everything_and_is_not_in_the_practice_questions():
    rows = {name: [line.split("\t") for line in (train.HERE / name).read_text(encoding="utf-8").splitlines()] for name in ("exam.tsv", "practice.tsv")}
    assert {r[0] for r in rows["exam.tsv"]} == set(LABELS)
    assert {r[1] for r in rows["exam.tsv"]} == {"en", "fr"}
    assert not {r[2].lower() for r in rows["exam.tsv"]} & {r[2].lower() for r in rows["practice.tsv"]}


def test_the_published_model_gives_the_answers_noted_at_training(model):
    assert model["labels"] == list(LABELS)
    assert model["trained"]["exam"] >= 0.94
    size = (model["buckets"], model["hidden"], len(LABELS))
    w1, w2 = (np.frombuffer(base64.b64decode(model[w]), np.int8).reshape(s) * model[k]
              for w, k, s in (("w1", "s1", size[:2]), ("w2", "s2", size[1:])))
    for text, label, p in model["checks"]:
        hidden = np.maximum(train.matrix([text]) @ w1 + model["b1"], 0)
        z = np.exp(hidden @ w2 + model["b2"]).ravel()
        assert LABELS[int(z.argmax())] == label
        assert z.max() / z.sum() == pytest.approx(p, abs=0.01)
