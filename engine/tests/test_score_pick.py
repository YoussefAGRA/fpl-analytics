"""The score a match card shows (lot 7): the likeliest score of the likeliest result, plus the likeliest exact scores."""
from __future__ import annotations

import numpy as np
import pytest

from fpl_edge.models import dixon_coles as DC

RHO = -0.115  # the published fit of 2026-12-20, which put 1-1 on 54 of the 60 upcoming matches


def _side(score) -> str:
    h, a = score
    return "home" if h > a else "draw" if h == a else "away"


def test_a_home_favourite_no_longer_shows_the_draw_of_the_whole_grid():
    # Aston Villa v Leeds, GW17: 40% / 28% / 31%, and 1-1 the single likeliest score
    m = DC.score_matrix(1.464, 1.264, RHO)
    assert np.unravel_index(int(m.argmax()), m.shape) == (1, 1)
    sp = DC.score_pick(m)
    assert sp["pick"] == "home"
    assert _side(sp["score"]) == "home"
    assert sp["top"][0][:2] == [1, 1]  # the 1-1 stays visible, as the likeliest exact score


@pytest.mark.parametrize("lh,la,pick", [(2.1, 0.7, "home"), (0.9, 2.04, "away"), (0.45, 0.45, "draw")])
def test_the_shown_score_belongs_to_the_likeliest_result(lh, la, pick):
    sp = DC.score_pick(DC.score_matrix(lh, la, RHO))
    assert sp["pick"] == pick
    assert _side(sp["score"]) == pick


def test_the_pick_agrees_with_the_published_outcome_odds():
    model = DC.DCModel(att={1: 0.3, 2: -0.2, 3: 0.0}, dfn={1: -0.25, 2: 0.15, 3: 0.0}, mu=0.1, home=0.2, rho=RHO,
                       n_matches=100)
    for h, a in [(1, 2), (2, 1), (1, 3), (3, 2), (2, 3)]:
        pr, sp = model.predict(h, a), DC.score_pick(model.matrix(h, a))
        odds = {"home": pr["p_home"], "draw": pr["p_draw"], "away": pr["p_away"]}
        assert sp["pick"] == max(odds, key=odds.get)


@pytest.mark.parametrize("lh,la", [(1.464, 1.264), (2.6, 0.6), (0.8, 1.9), (1.1, 1.1)])
def test_probabilities_are_those_of_the_grid(lh, la):
    m = DC.score_matrix(lh, la, RHO)
    sp = DC.score_pick(m)
    assert sp["p_score"] == pytest.approx(m[tuple(sp["score"])])
    probs = [p for _, _, p in sp["top"]]
    assert len(sp["top"]) == 3
    assert probs == sorted(probs, reverse=True)
    assert probs[0] == pytest.approx(m.max())
    assert all(p == pytest.approx(m[i, j]) for i, j, p in sp["top"])
    # the shown score is the best of its own result: no score of that result is likelier
    i, j = np.indices(m.shape)
    region = {"home": i > j, "draw": i == j, "away": i < j}[sp["pick"]]
    assert sp["p_score"] == pytest.approx(m[region].max())
