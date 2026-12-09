"""Model cutoff (lot 1.6, step 4): the build fits its models as of the next deadline, not the clock.

A synthetic season goes through the functions stages.build uses: model_cutoff, _drop_unfinished, fit_models and
simulate_horizon. 6 teams play a double round robin over GW5-14 (a Saturday each week). GW14 also has a postponed
match played on Wednesday 9 December. GW15's deadline is Saturday 12 December, 13:30 UTC. The two "builds" run
on Monday 7 December (scheduled run) and on Saturday morning, both before that deadline."""
import json
from dataclasses import fields, replace
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import numpy as np
import pandas as pd
import pytest

from fpl_edge import config, stages
from fpl_edge.models import data as D
from fpl_edge.models import simulate as S

SEASON = "2026-27"
TEAMS = [1, 3, 7, 14, 21, 31]
SQUAD = ("GKP", "DEF", "DEF", "DEF", "MID", "MID", "MID", "FWD")
NEXT = 15
DEADLINE = pd.Timestamp("2026-12-12T13:30:00Z")
NOW_EARLY = datetime(2026, 12, 7, 6, 17, tzinfo=timezone.utc)
NOW_LATE = datetime(2026, 12, 12, 11, 5, tzinfo=timezone.utc)
POSTPONED = (999, 14, 1, 14, pd.Timestamp("2026-12-09T19:45:00Z"))  # fixture, GW, home, away, kickoff
SITUATIONS = ["open_play", "set_piece", "corner", "fast_break", "penalty"]
RULES = S.Rules.historical("2025-26")


def _round_robin() -> list[list[tuple[int, int]]]:
    t, single = list(TEAMS), []
    for r in range(len(t) - 1):
        pairs = [(t[i], t[-1 - i]) for i in range(len(t) // 2)]
        single.append([(a, b) if r % 2 == 0 else (b, a) for a, b in pairs])
        t = [t[0], t[-1], *t[1:-1]]
    return single + [[(b, a) for a, b in rnd] for rnd in single]


def _kickoff(gw: int) -> pd.Timestamp:
    return pd.Timestamp("2026-12-05T15:00:00Z") + pd.Timedelta(days=7 * (gw - 14))


@lru_cache(maxsize=2)
def synthetic_season(postponed_played: bool) -> D.Data:
    """Deterministic data shaped like models.data.load's output (only the columns the models read). Cached:
    the tests only read it (the build test swaps the bootstrap in a shallow copy, and build copies what it
    changes)."""
    rng = np.random.default_rng(2026)
    pl = pd.DataFrame([{"code": 1000 * t + i, "team_code": t, "pos": pos, "price": 4.5 + 0.5 * i + 0.1 * (t % 4),
                        "pen_order": 1.0 if pos == "FWD" else np.nan, "removed": False}
                       for t in TEAMS for i, pos in enumerate(SQUAD)])
    fixtures, tm, pm, shots = [], [], [], []

    def play(fid: int, gw: int, h: int, a: int, ko: pd.Timestamp) -> None:
        match_shots = []
        for side, opp, home in ((h, a, True), (a, h, False)):
            squad = pl[pl["team_code"] == side]
            out = squad[squad["pos"] != "GKP"]
            w = out["pos"].map({"DEF": 1.0, "MID": 2.0, "FWD": 4.0}).to_numpy()
            for _ in range(int(rng.integers(5, 15))):
                sit = str(rng.choice(SITUATIONS, p=[0.7, 0.1, 0.08, 0.07, 0.05]))
                if sit == "penalty":
                    code, x, y, xg = int(out[out["pos"] == "FWD"]["code"].iloc[0]), 0.885, 0.5, 0.79
                else:
                    code = int(rng.choice(out["code"].to_numpy(), p=w / w.sum()))
                    x, y, xg = rng.uniform(0.66, 0.99), rng.uniform(0.2, 0.8), float(np.clip(rng.beta(1.2, 8), 0.01, 0.9))
                outcome = "goal" if rng.random() < xg else str(rng.choice(["saved", "missed", "blocked", "post"]))
                zone = D.zone_of(np.array([x]), np.array([y]))[0]
                match_shots.append({
                    "source": "fotmob", "season": SEASON, "fixture": fid, "kickoff": ko, "team_code": side,
                    "opp_code": opp, "is_home": home, "code": float(code), "x": x, "y": y, "xg": xg,
                    "xgot": xg * 1.3 if outcome in ("goal", "saved") else np.nan,
                    "body": str(rng.choice(["right_foot", "left_foot", "head"], p=[0.5, 0.3, 0.2])),
                    "situation": sit, "outcome": outcome, "zone": zone, "in_box": zone in ("six", "box_c", "box_r", "box_l"),
                    "on_target": outcome in ("goal", "saved")})
        s = pd.DataFrame(match_shots)
        goals = {t: int(((s["team_code"] == t) & (s["outcome"] == "goal")).sum()) for t in (h, a)}
        xgs = {t: float(s.loc[s["team_code"] == t, "xg"].sum()) for t in (h, a)}
        for side, opp, home in ((h, a, True), (a, h, False)):
            for p in pl[pl["team_code"] == side].itertuples():
                mins = 90 if rng.random() < 0.8 else int(rng.choice([0, 20, 65]))
                mine = s[s["code"] == p.code] if mins else s.iloc[0:0]
                pen = mine["situation"] == "penalty"
                g = mine["outcome"] == "goal"
                faced = s[(s["team_code"] == opp) & s["on_target"]]
                pm.append({
                    "season": SEASON, "fixture": fid, "event": gw, "kickoff": ko, "code": p.code, "team_code": side,
                    "opp_code": opp, "was_home": home, "pos": p.pos, "minutes": mins, "starts": int(mins >= 60),
                    "goals": int(g.sum()), "pen_goals": int((g & pen).sum()), "np_goals": int((g & ~pen).sum()),
                    "assists": int(rng.random() < 0.08) if mins and p.pos != "GKP" else 0,
                    "xg": float(mine["xg"].sum()), "npxg": float(mine.loc[~pen, "xg"].sum()),
                    "xa": float(rng.gamma(0.6, 0.1)) if mins and p.pos != "GKP" else 0.0, "opta_ok": True,
                    "cs": int(mins >= 60 and goals[opp] == 0), "gc": goals[opp] if mins else 0,
                    "bonus": int(rng.choice([0, 0, 0, 1, 2, 3])) if mins else 0, "bps": int(rng.integers(0, 40)),
                    "defcon": float(rng.poisson({"GKP": 1, "DEF": 9, "MID": 7, "FWD": 3}[p.pos])) if mins else 0.0,
                    "yc": int(rng.random() < 0.1) if mins else 0,
                    "saves": int(rng.poisson(3)) if mins and p.pos == "GKP" else 0,
                    "points": (2 if mins >= 60 else int(mins > 0)) + 4 * int(g.sum()), "n_shots": len(mine),
                    "pen_shots": int(pen.sum()), "np_shots": int((~pen).sum()), "box_shots": int(mine["in_box"].sum()),
                    "sot": int(mine["on_target"].sum()), "xgot_sum": float(mine["xgot"].fillna(0).sum()),
                    "head_shots": int((mine["body"] == "head").sum()), "box_touches": int(rng.poisson(3)),
                    "chances_created": int(rng.poisson(1)),
                    "xgot_faced": float(faced["xgot"].sum()) if p.pos == "GKP" and mins else np.nan,
                    "goals_prevented": float(faced["xgot"].sum()) - goals[opp] if p.pos == "GKP" and mins else np.nan})
        shots.extend(match_shots)
        tm.append({"season": SEASON, "fixture": fid, "event": gw, "kickoff": ko, "home_code": h, "away_code": a,
                   "hg": goals[h], "ag": goals[a], "hxg": xgs[h], "axg": xgs[a], "finished": True})

    fid = 0
    for r, rnd in enumerate(_round_robin()):
        for h, a in rnd:
            fid += 1
            play(fid, 5 + r, h, a, _kickoff(5 + r))
            fixtures.append((fid, 5 + r, h, a, _kickoff(5 + r), True))
    for gw, rnd in ((15, _round_robin()[0]), (16, _round_robin()[1])):
        for h, a in rnd:
            fid += 1
            fixtures.append((fid, gw, h, a, _kickoff(gw), False))
    pf, pgw, ph, pa, pko = POSTPONED
    if postponed_played:
        play(pf, pgw, ph, pa, pko)
    fixtures.append((pf, pgw, ph, pa, pko, postponed_played))

    fx = pd.DataFrame(fixtures, columns=["fixture", "event", "home_code", "away_code", "kickoff", "finished"])
    tmf = pd.DataFrame(tm)
    fx = fx.merge(tmf[["fixture", "hg", "ag"]], on="fixture", how="left").assign(season=SEASON)
    ev = fx.groupby("event")["kickoff"].min().rename("first_kickoff").reset_index().assign(season=SEASON)
    ev["deadline"] = ev["first_kickoff"] - pd.Timedelta(minutes=90)
    assert ev.set_index("event").at[NEXT, "deadline"] == DEADLINE
    bs = {"events": [{"id": int(e.event), "deadline_time": e.deadline.strftime("%Y-%m-%dT%H:%M:%SZ"),
                      "is_current": e.event == 14, "is_next": e.event == NEXT, "finished": e.event < 14,
                      "most_captained": None} for e in ev.itertuples()]}
    teams = pd.DataFrame({"code": TEAMS, "id": range(1, len(TEAMS) + 1)})
    return D.Data(SEASON, fx, pd.DataFrame(pm), pd.DataFrame(shots), tmf.sort_values("kickoff").reset_index(drop=True),
                  ev, pl, teams, bs)


def statistics(d: D.Data, now: datetime) -> stages.Models:
    """What stages.build fits, in the same order and with the same functions."""
    ev = d.events[d.events["season"] == SEASON].set_index("event").sort_index()
    pm, shots, tm = stages._drop_unfinished(d)
    players = d.players[~d.players["removed"]].assign(value=lambda p: p["price"])
    return stages.fit_models(pm, shots, tm, stages.model_cutoff(ev, NEXT, now), players, TEAMS, set(), RULES, SEASON)


def fit_at(d: D.Data, cutoff: pd.Timestamp) -> stages.Models:
    pm, shots, tm = stages._drop_unfinished(d)
    players = d.players[~d.players["removed"]].assign(value=lambda p: p["price"])
    return stages.fit_models(pm, shots, tm, cutoff, players, TEAMS, set(), RULES, SEASON)


def assert_same_models(a: stages.Models, b: stages.Models) -> None:
    assert a.cutoff == b.cutoff
    assert (a.dc.att, a.dc.dfn, a.dc.mu, a.dc.home, a.dc.rho, a.dc.n_matches) == \
           (b.dc.att, b.dc.dfn, b.dc.mu, b.dc.home, b.dc.rho, b.dc.n_matches)
    for f in fields(a.lf):
        x, y = getattr(a.lf, f.name), getattr(b.lf, f.name)
        assert np.array_equal(x, y) if isinstance(x, np.ndarray) else x == y, f.name
    pd.testing.assert_frame_equal(a.states, b.states, check_exact=True)
    assert json.dumps(a.team_profiles, sort_keys=True) == json.dumps(b.team_profiles, sort_keys=True)
    pd.testing.assert_frame_equal(a.player_profiles, b.player_profiles, check_exact=True)
    pd.testing.assert_frame_equal(a.hidden_value, b.hidden_value, check_exact=True)


def simulate(d: D.Data, m: stages.Models) -> dict:
    fx = {g: d.fixtures[d.fixtures["event"] == g].sort_values("kickoff") for g in (NEXT, NEXT + 1)}
    sims, _ = stages.simulate_horizon(m.states, fx, SEASON, m.dc, m.lf, RULES, 2000, np.ones((len(m.states), 2)))
    return sims


# ---------------------------------------------------------------------------- cutoff
def test_cutoff_is_the_next_deadline_whatever_the_hour(caplog):
    ev = synthetic_season(False).events.set_index("event")
    for now in (NOW_EARLY, NOW_LATE, DEADLINE.to_pydatetime() - timedelta(seconds=1)):
        assert stages.model_cutoff(ev, NEXT, now) == DEADLINE
    assert "stale" not in caplog.text
    assert stages.model_cutoff(ev, NEXT, DEADLINE.to_pydatetime() + timedelta(hours=1)) == DEADLINE
    assert "the bootstrap is stale" in caplog.text


# ---------------------------------------------------------------------------- same data, two hours
def test_two_builds_before_the_same_deadline_give_the_same_statistics():
    d = synthetic_season(postponed_played=True)
    early, late = statistics(d, NOW_EARLY), statistics(d, NOW_LATE)
    assert early.cutoff == late.cutoff == DEADLINE
    assert_same_models(early, late)
    a, b = simulate(d, early), simulate(d, late)
    for g in a:
        pd.testing.assert_frame_equal(a[g], b[g], check_exact=True)


def test_the_clock_cutoff_used_to_move_every_model():
    """Before step 4 the cutoff was `now`: the same data gave other weights, hence other models, every hour."""
    d = synthetic_season(postponed_played=True)
    early, late = fit_at(d, pd.Timestamp(NOW_EARLY)), fit_at(d, pd.Timestamp(NOW_LATE))
    assert early.dc.mu != late.dc.mu
    moved = (early.states["npxg90"] != late.states["npxg90"]).mean()
    assert moved > 0.9, moved


def test_a_match_played_before_the_deadline_still_counts():
    """Real changes go through: the postponed GW14 match, played on Wednesday, is in Saturday's models only."""
    monday, saturday = synthetic_season(postponed_played=False), synthetic_season(postponed_played=True)
    before, after = statistics(monday, NOW_EARLY), statistics(saturday, NOW_LATE)
    assert before.cutoff == after.cutoff
    assert after.dc.n_matches == before.dc.n_matches + 1
    changed = before.states.set_index("code")["n90"] != after.states.set_index("code")["n90"]
    assert set(changed[changed].index // 1000) == {1, 14}  # only the two clubs that played have more minutes


# ---------------------------------------------------------------------------- build wiring
def test_build_fits_its_models_at_the_deadline(monkeypatch, tmp_store, tmp_path, bootstrap_small):
    """stages.build itself passes the deadline to fit_models, whatever `now` is (stopped right there)."""
    base = synthetic_season(postponed_played=True)
    d = replace(base, bootstrap={**bootstrap_small, "events": base.bootstrap["events"]})
    monkeypatch.setattr(D, "load", lambda store: d)
    monkeypatch.setattr(config, "REFERENCE_DIR", tmp_path / "reference")  # no real reference file is read

    class Stop(Exception):
        pass

    seen = []

    def spy(pm, shots, tm, cutoff, players, teams, promoted, rules, season):
        seen.append((cutoff, len(pm), len(shots), len(tm), season))
        raise Stop

    monkeypatch.setattr(stages, "fit_models", spy)
    for now in (NOW_EARLY, NOW_LATE):
        with pytest.raises(Stop):
            stages.build(tmp_store, now=now, n_sims=100)
    assert len(seen) == 2 and seen[0] == seen[1] and seen[0][0] == DEADLINE
    assert list(tmp_store.iter_raw_meta("fpl_ep")) == []  # stopped before the capture: nothing written
