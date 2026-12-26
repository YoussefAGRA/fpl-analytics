"""Bookmaker odds in the team model (lot 1.2): implied expected goals, the blend, its weight and its plumbing."""
from __future__ import annotations

import io

import numpy as np
import pandas as pd
import pytest

from fpl_edge import stages
from fpl_edge.models import dixon_coles as DC
from fpl_edge.models import market as M
from fpl_edge.sources import footballdata

RHO = -0.06


def _dc() -> DC.DCModel:
    return DC.DCModel(att={1: 0.3, 2: -0.2}, dfn={1: -0.25, 2: 0.15}, mu=0.1, home=0.2, rho=RHO, n_matches=100)


# ------------------------------------------------------------------ implied expected goals
@pytest.mark.parametrize("lh,la", [(1.8, 0.9), (1.1, 1.3), (2.6, 0.6)])
def test_implied_lambdas_recover_the_rates_behind_the_odds(lh, la):
    ph, pa, po = M._probs(lh, la, RHO)
    got = M.implied_lambdas(ph, pa, po, RHO)
    assert got == pytest.approx((lh, la), abs=2e-3)


def test_implied_lambdas_work_without_the_over_under_line():
    ph, pa, _ = M._probs(1.7, 1.0, RHO)
    got = M.implied_lambdas(ph, pa, None, RHO, start=(1.5, 1.2))
    assert got is not None and M._probs(*got, RHO)[:2] == pytest.approx((ph, pa), abs=1e-3)


@pytest.mark.parametrize("ph,pa", [(np.nan, 0.3), (0.6, 0.5), (0.0, 0.3)])
def test_implied_lambdas_refuse_bad_odds(ph, pa):
    assert M.implied_lambdas(ph, pa, 0.5, RHO) is None


def test_blend_is_a_geometric_mix():
    assert M.blend((1.0, 2.0), (4.0, 0.5), 0.0) == pytest.approx((1.0, 2.0))
    assert M.blend((1.0, 2.0), (4.0, 0.5), 1.0) == pytest.approx((4.0, 0.5))
    assert M.blend((1.0, 2.0), (4.0, 0.5), 0.5) == pytest.approx((2.0, 1.0))


# ------------------------------------------------------------------ the team model with odds
def test_overrides_change_one_match_and_nothing_else():
    dc = _dc()
    fitted = dc.lambdas(1, 2)
    odds = {(1, 2): (2.5, 0.5), (2, 1): None}
    blended = M.with_market(dc, odds, 0.7)
    assert blended.lambdas(1, 2) == pytest.approx(M.blend(fitted, (2.5, 0.5), 0.7))
    assert blended.lambdas(2, 1) == dc.lambdas(2, 1)           # no odds: fitted rates
    assert blended.fitted_lambdas(1, 2) == fitted
    assert blended.baseline(1) == dc.baseline(1)                # players' shares keep the fitted baseline
    assert blended.predict(1, 2)["lambda_h"] == pytest.approx(blended.lambdas(1, 2)[0])
    assert blended.predict(1, 2)["p_home"] > dc.predict(1, 2)["p_home"]
    assert dc.overrides == {}                                   # the fitted model is left alone
    assert M.with_market(dc, odds, 0.0).overrides == {}


def test_market_row_matches_by_season_or_kickoff_date():
    market = pd.DataFrame({
        "season": ["2025-26", "2026-27", None], "home_code": [1, 1, 1], "away_code": [2, 2, 2],
        "date": pd.to_datetime(["2025-09-01", "2026-09-05", "2027-01-10"]),
        "q_home": [0.5, 0.6, 0.7], "q_draw": [0.3, 0.2, 0.2], "q_away": [0.2, 0.2, 0.1], "q_over25": [0.5] * 3,
    })
    assert M.market_row(market, 1, 2, season="2026-27")["q_home"] == 0.6
    assert M.market_row(market, 1, 2, kickoff=pd.Timestamp("2027-01-11 15:00", tz="UTC"))["q_home"] == 0.7
    assert M.market_row(market, 1, 2, kickoff=pd.Timestamp("2027-01-20 15:00", tz="UTC")) is None
    assert M.market_row(market, 2, 1, season="2026-27") is None
    assert M.market_row(market.drop(columns="q_home"), 1, 2, season="2026-27") is None


def test_market_lambdas_use_the_pre_deadline_columns():
    dc = _dc()
    ph, pa, po = M._probs(2.0, 0.8, RHO)
    q = pd.Series({"q_home": ph, "q_draw": 1 - ph - pa, "q_away": pa, "q_over25": po, "p_home": 0.1})
    assert M.market_lambdas(dc, 1, 2, q) == pytest.approx((2.0, 0.8), abs=2e-3)
    assert M.market_lambdas(dc, 1, 2, None) is None


# ------------------------------------------------------------------ the weight
def _matches(n: int, truth: str, seed: int = 3) -> pd.DataFrame:
    """Matches where either the market's rates or the fitted ones are the truth the scores are drawn from."""
    rng = np.random.default_rng(seed)
    lh_dc, la_dc = rng.uniform(0.8, 2.0, n), rng.uniform(0.6, 1.6, n)
    mh, ma = lh_dc * rng.lognormal(0, 0.35, n), la_dc * rng.lognormal(0, 0.35, n)
    th, ta = (mh, ma) if truth == "market" else (lh_dc, la_dc)
    return pd.DataFrame({"lh_dc": lh_dc, "la_dc": la_dc, "mh": mh, "ma": ma, "rho": RHO,
                         "hg": rng.poisson(th), "ag": rng.poisson(ta)})


def test_choose_weight_follows_whichever_rates_the_scores_come_from():
    assert M.choose_weight(_matches(1500, "market")) >= 0.8
    assert M.choose_weight(_matches(1500, "fitted")) <= 0.2


def test_choose_weight_needs_enough_matches_with_odds():
    assert M.choose_weight(None) == 0.0
    assert M.choose_weight(_matches(M.MIN_MATCHES - 1, "market")) == 0.0
    no_odds = _matches(500, "market").assign(mh=np.nan, ma=np.nan)
    assert M.choose_weight(no_odds) == 0.0


# ------------------------------------------------------------------ football-data
def test_footballdata_keeps_pre_deadline_odds_apart_from_closing_ones():
    csv = ("Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5,AvgCH,AvgCD,AvgCA,AvgC>2.5,AvgC<2.5\n"
           "E0,05/12/2026,Chelsea,Liverpool,1,2,3.4,3.8,2.0,1.6,2.3,4.0,3.9,1.8,1.7,2.1\n")
    row = footballdata.normalise(pd.read_csv(io.StringIO(csv)), "2026-27").iloc[0]
    inv = np.array([1 / 3.4, 1 / 3.8, 1 / 2.0])
    assert row[["q_home", "q_draw", "q_away"]].to_numpy(float) == pytest.approx(inv / inv.sum())
    inv_c = np.array([1 / 4.0, 1 / 3.9, 1 / 1.8])
    assert row[["p_home", "p_draw", "p_away"]].to_numpy(float) == pytest.approx(inv_c / inv_c.sum())
    assert row["q_over25"] == pytest.approx((1 / 1.6) / (1 / 1.6 + 1 / 2.3))


# ------------------------------------------------------------------ the backtest's walk-forward weight
class _Store:
    def __init__(self):
        self.raw, self.tables = {}, {}

    def get_raw(self, kind, key):
        return self.raw.get((kind, str(key)))

    def put_raw(self, kind, key, obj, season="", fetched_at=None):
        self.raw[(kind, str(key))] = obj

    def iter_raw(self, kind):
        return iter(())

    def write(self, name, df):
        self.tables[name] = df


class _Data:
    season = "2026-27"

    def season_order(self):
        return ["2024-25", "2025-26", "2026-27"]


def test_backtest_chooses_each_seasons_weight_from_the_seasons_before_it(monkeypatch):
    weights: dict[str, float] = {}
    seen: dict[str, int] = {}
    played = {"2024-25": _matches(400, "market", 1), "2025-26": _matches(400, "market", 2),
              "2026-27": _matches(100, "fitted", 3)}

    def run(d, seasons, market_weight=0.0, **kw):
        weights[seasons[0]] = market_weight
        return {"gw": pd.DataFrame({"season": seasons, "mae": [1.0]}), "dc": played[seasons[0]].assign(season=seasons[0])}

    original = M.choose_weight

    def choose(rows):
        seen[str(len(weights))] = 0 if rows is None else len(rows)
        return original(rows)

    monkeypatch.setattr(stages.REF, "load_fpl_ep", lambda store: None)
    monkeypatch.setattr(stages.D, "load", lambda store: _Data())
    monkeypatch.setattr(stages.W, "run", run)
    monkeypatch.setattr(stages.M, "choose_weight", choose)
    monkeypatch.setattr(stages, "summarize", lambda d, store, r: {})
    store = _Store()
    summary = stages.backtest(store, seasons=["2026-27", "2025-26", "2024-25"])
    assert weights["2024-25"] == 0.0                  # nothing before it: no odds
    assert seen == {"0": 0, "1": 400, "2": 800}      # each season sees only the seasons before it
    assert weights["2025-26"] >= 0.8 and weights["2026-27"] >= 0.8
    assert summary["market_weights"] == weights

    # Replaying 2025-26 alone has no odds history. A checkpoint from the longer run would leak its weight.
    weights.clear()
    stages.backtest(store, seasons=["2025-26"])
    assert weights == {"2025-26": 0.0}
