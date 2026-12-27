"""Stage runners.

    build     live projections for the next HORIZON gameweeks plus every block the web needs -> store
    backtest  walk-forward evaluation over every stored season, then a summary for the web -> store
    export    JSON snapshots in web/data (atomic writes; the site reads nothing else)

Every number exported comes from stored source data or from a model fitted on it.
"""
from __future__ import annotations

import hashlib
import logging
import math
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from . import config, jsonio
from . import profile as PR
from . import reference as REF
from . import teams as T
from .backtest import walkforward as W
from .models import data as D
from .models import dixon_coles as DC
from .models import hidden_value as HV
from .models import market as M
from .models import players as P
from .models import simulate as S
from .models import tactical, vulnerability as V
from .sources import fpl

log = logging.getLogger(__name__)
TEMPLATE_OWN = 20.0  # % owned: captaining him is the "safe" (template) choice
DIFF_OWN = 7.5       # % owned: below this a captain is a differential
# Time limit of the precomputed Wildcard draft (planner.json), in seconds. The solve must end on its optimality
# gap, not on the clock: a draft cut by a time limit depends on the machine's speed and load, so two builds on
# the same data could publish different squads. The Wildcard took 6.5 to 12.3 s locally (December 2026) and
# hit the optimiser's 12 s default; the web API (/api/optimize) keeps that default for interactive requests.
PLANNER_TIME_LIMIT = 120.0


def run(command: str, http, store, force_backtest: bool = False) -> None:
    if command == "reference":
        reference(store)
        return
    if command in ("build", "all"):
        build(store)
    if command in ("backtest", "all"):
        backtest(store)
    if command in ("export", "all"):
        export(store, force_backtest=force_backtest)


# ====================================================================== helpers
def _bool(s: pd.Series) -> pd.Series:
    return s.astype("boolean").fillna(False).astype(bool)


def _drop_unfinished(d: D.Data) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """A gameweek in progress must not leak half-played matches into the models."""
    unf = d.fixtures.loc[~_bool(d.fixtures["finished"]), ["season", "fixture"]].assign(_u=1)

    def keep(df):
        m = df[["season", "fixture"]].merge(unf, on=["season", "fixture"], how="left")
        return df[m["_u"].isna().to_numpy()]

    tm = d.team_matches[_bool(d.team_matches["finished"])]
    return keep(d.pm), keep(d.shots), tm


def _images(store) -> tuple[dict, dict]:
    if not store.has("images"):
        return {}, {}
    im = store.read("images")
    photo = dict(zip(im.loc[im["kind"] == "photo", "code"].astype(int), im.loc[im["kind"] == "photo", "url"]))
    badge = dict(zip(im.loc[im["kind"] == "badge", "code"].astype(int), im.loc[im["kind"] == "badge", "url"]))
    return photo, badge


def _buckets(values: np.ndarray, x: float, reverse: bool = False) -> int:
    """1 (easy) .. 5 (hard) from quintiles of every horizon fixture."""
    edges = np.quantile(values, [0.2, 0.4, 0.6, 0.8])
    b = int(np.searchsorted(edges, x, side="right")) + 1
    return 6 - b if reverse else b


# ====================================================================== build
def model_cutoff(ev: pd.DataFrame, gw: int, now: datetime) -> pd.Timestamp:
    """Reference time of every statistical fit of the build: the deadline of the gameweek being projected.

    Every fit uses matches strictly before it, with time-decay weights and sliding windows measured from it.
    A build at any hour before that deadline sees the same finished matches (a gameweek in progress is dropped
    by _drop_unfinished), so it fits the same models; the clock (`now`) no longer moves the weights. It is also
    the cutoff the walk-forward backtest uses for each gameweek (walkforward.run), so live and backtest agree.
    `now` only serves to warn about a stale bootstrap (next gameweek whose deadline has already passed)."""
    cutoff = pd.Timestamp(ev.loc[gw, "deadline"])
    if pd.Timestamp(now) >= cutoff:
        log.warning("GW%d deadline %s has passed (now %s): the bootstrap is stale, models are fitted on matches "
                    "before that deadline", gw, cutoff, now)
    return cutoff


@dataclass
class Models:
    """What the build fits on past matches, all as of one reference time (`cutoff`)."""
    cutoff: pd.Timestamp
    dc: DC.DCModel
    lf: P.LeagueFactors
    states: pd.DataFrame          # one row per player: minutes model, per-90 rates, penalty share
    team_profiles: dict           # defensive vulnerability per team (matchups)
    player_profiles: pd.DataFrame  # attacking style per player (matchups)
    hidden_value: pd.DataFrame    # luck vs process per player, indexed by code


def fit_models(pm: pd.DataFrame, shots: pd.DataFrame, tm: pd.DataFrame, cutoff: pd.Timestamp,
               players: pd.DataFrame, teams: list[int], promoted: set[int], rules: S.Rules, season: str) -> Models:
    """Every fit of the build that depends on time, at `cutoff` (model_cutoff).
    players: code, pos, team_code, value, pen_order of the current FPL players [, status, news, news_added:
    their flags, which let the minutes model leave out an absence FPL explains]."""
    dc = DC.fit(tm, cutoff, teams, promoted)
    lf = P.league_factors(pm, shots, tm, cutoff)
    flags = [c for c in ("status", "news", "news_added") if c in players.columns]  # live availability
    states = P.build_states(pm, shots, cutoff, players[["code", "pos", "team_code", "value", "pen_order"] + flags])
    profiles = V.team_profiles(shots, pm, cutoff, teams)
    pprof = V.player_profiles(shots, cutoff, list(states["code"].astype(int).to_numpy()))
    hv = HV.evaluate(pm, cutoff, players[["code", "pos"]], season, lf.goal_factor, lf.assist_factor,
                     rules.goal).set_index("code")
    return Models(cutoff, dc, lf, states, profiles, pprof, hv)


def fixture_availability(states, players, fx_by_gw, deadlines, now):
    """Match the simulator's player and fixture order. Each double uses two dates.

    Weekly availability is the highest availability across that team's games.
    A blank has no chance to play. Unknown kickoffs fall back to the deadline.
    """
    roster = players.set_index("code").loc[states["code"]]
    team = states["team_code"].to_numpy()
    weekly = np.zeros((len(states), len(fx_by_gw)))
    by_game = {}
    for k, (gw, fixtures) in enumerate(fx_by_gw.items()):
        values = np.zeros((len(states), len(fixtures)))
        for j, fx in enumerate(fixtures.itertuples()):
            date = fx.kickoff if pd.notna(fx.kickoff) else deadlines[k]
            idx = np.flatnonzero((team == fx.home_code) | (team == fx.away_code))
            values[idx, j] = [P.availability(p.status, p.chance_next, p.news, [date], now, week_offset=k)[0]
                              for p in roster.iloc[idx].itertuples()]
        weekly[:, k] = values.max(axis=1, initial=0)
        by_game[gw] = values
    return weekly, by_game


def simulate_horizon(states: pd.DataFrame, fx_by_gw: dict[int, pd.DataFrame], season: str, dc, lf, rules,
                     n_sims: int, avail: np.ndarray | dict[int, np.ndarray], matchup: dict | None = None):
    """Simulate every gameweek of the horizon (availability by GW column or GW-keyed fixture matrices).

    Each gameweek draws from S.MatchSeeds(season, gw): one random stream per match and side, keyed by what is
    simulated and not by the clock. Two builds on the same inputs give the same points, and a gameweek is drawn
    the same way whether it is first in the horizon or further out.
    Returns ({gw: summary indexed by code}, the first gameweek's draws [players, n_sims])."""
    sims: dict[int, pd.DataFrame] = {}
    draws0 = None
    for k, (g, fx) in enumerate(fx_by_gw.items()):
        fixtures = list(zip(fx["home_code"].astype(int), fx["away_code"].astype(int)))
        probabilities = avail[g] if isinstance(avail, dict) else avail[:, k]
        out = S.simulate_gw(states, fixtures, dc, lf, rules, n_sims, S.MatchSeeds(season, int(g)), avail=probabilities,
                            matchup=matchup, keep_draws=(k == 0), track_returns=True)
        sims[g] = out["summary"].set_index("code")
        if k == 0:
            draws0 = out["points"]
    return sims, draws0


def vulnerability_rows(st: pd.DataFrame, pl: pd.DataFrame, pprof: pd.DataFrame, profiles: dict, dc,
                       teams: list[int], next_fx: dict[int, list], *, shots=None, cutoff=None) -> list[dict]:
    """Publish outfield players above 1%. Keep the legacy pairing for comparison."""
    played = pl[(pl["minutes"] > 0) & (pl["pos"] != "GKP") & pl["code"].isin(st.index)].set_index("code")
    rate = V.conceded_rates(dc, teams)
    covered = played.loc[played["selected_by"].gt(1.0)]
    pairs = [(int(c), int(o), not home) for c, t in zip(covered.index, covered["team_code"])
             for (o, home, _) in next_fx.get(int(t), [])]
    index = V.pairing_index(pprof, played[["pos", "team_code"]], profiles, rate, pairs)
    rows = [{"id": int(played.at[c, "id"]), "opp": o, "home": not opp_home, "index": index[(c, o, opp_home)],
             "rate": round(rate[(o, opp_home)], 3), "mult": round(V.matchup(pprof.loc[c], profiles[o])[0], 3)}
            for c, o, opp_home in pairs if (c, o, opp_home) in index]
    if shots is not None:
        fits = tactical.pairings(shots, cutoff, [(c, o) for c, o, _ in pairs])
        codes = covered.reset_index().set_index("id")["code"]
        for row in rows:
            row["fixture_index"] = row["index"]
            row.update(fits[codes.at[row["id"]], row["opp"]])
    return rows


def build(store, now: datetime | None = None, n_sims: int | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    n_sims = n_sims or config.N_SIMS
    t0 = time.time()
    REF.load_fpl_ep(store)  # cold cache: bring back the versioned pre-deadline FPL xP
    d = D.load(store)
    bs = d.bootstrap
    season = d.season
    order = d.season_order()
    prev_season = order[order.index(season) - 1] if order.index(season) > 0 else None
    state = fpl.gameweek_state(bs, now)
    nxt = state["next"]
    if nxt is None:
        raise RuntimeError("No upcoming gameweek: the season is over")
    ev = d.events[d.events["season"] == season].set_index("event").sort_index()
    horizon = [int(g) for g in ev.index if nxt <= g < nxt + config.HORIZON]
    deadlines = [ev.loc[g, "deadline"] for g in horizon]
    # statistics as of the deadline of the first projected GW (the one the FPL xP is captured for), not the
    # clock; `now` keeps the live state, availability, the FPL xP capture and generated_at
    cutoff = model_cutoff(ev, horizon[0], now)
    pm, shots, tm = _drop_unfinished(d)
    fx_season = d.fixtures[d.fixtures["season"] == season]
    ev_of = d.fixtures.set_index(["season", "fixture"])["event"]
    shots = shots.assign(event=ev_of.reindex(pd.MultiIndex.from_frame(shots[["season", "fixture"]])).to_numpy())

    # ------------------------------------------------------------ models
    pl = d.players[~d.players["removed"]].copy()
    pl["value"] = pl["price"]
    teams = sorted(int(c) for c in d.teams["code"])
    promoted = DC.promoted_teams(tm, season, order, teams)
    rules = S.Rules.from_scoring(fpl.scoring_rules(bs))
    models = fit_models(pm, shots, tm, cutoff, pl, teams, promoted, rules, season)
    dc, lf, states = models.dc, models.lf, models.states
    back = states["back_after"] > 0
    log.info("minutes: %d players back from an absence FPL's flag explains (first match back)", int(back.sum()))
    profiles, pprof, hv = models.team_profiles, models.player_profiles, models.hidden_value
    codes = states["code"].astype(int).to_numpy()
    log.info("models fitted in %.1fs (DC mu %.3f home %.3f rho %.3f)", time.time() - t0, dc.mu, dc.home, dc.rho)

    # ------------------------------------------------------------ fixtures per GW and matchups
    fx_by_gw = {g: fx_season[fx_season["event"] == g].sort_values("kickoff") for g in horizon}
    avail, by_game = fixture_availability(states, pl, fx_by_gw, deadlines, now)
    team_fx: dict[int, dict[int, list]] = {g: {} for g in horizon}
    for g, fx in fx_by_gw.items():
        for f in fx.itertuples():
            h, a = int(f.home_code), int(f.away_code)
            team_fx[g].setdefault(h, []).append((a, True, f.fixture))
            team_fx[g].setdefault(a, []).append((h, False, f.fixture))
    mu, why = {}, {}
    for c, t in zip(codes, states["team_code"].astype(int)):
        for o in {o for g in horizon for (o, _, _) in team_fx[g].get(t, [])}:
            if c in pprof.index and o in profiles:
                mu[(c, o)], why[(c, o)] = V.matchup(pprof.loc[c], profiles[o])
    # Matchups are tactical context only. Research results cannot switch them on in live xP.

    # ------------------------------------------------------------ bookmaker odds
    # pre-deadline odds of the upcoming matches that have them (football-data publishes the next round's on
    # Friday or Tuesday afternoon): their expected goals blend in the odds (models/market.py)
    market = store.read("fd_upcoming") if store.has("fd_upcoming") else pd.DataFrame()
    market_of = {(int(f.home_code), int(f.away_code)): M.market_row(market, int(f.home_code), int(f.away_code),
                                                                     kickoff=f.kickoff)
                 for g in horizon for f in fx_by_gw[g].itertuples()}
    dc = M.with_market(dc, {k: M.market_lambdas(dc, *k, q) for k, q in market_of.items()}, M.MARKET_WEIGHT)
    log.info("bookmaker odds blended into %d of %d upcoming matches", len(dc.overrides), len(market_of))

    # ------------------------------------------------------------ simulation
    sims, draws0 = simulate_horizon(states, fx_by_gw, season, dc, lf, rules, n_sims, by_game)
    log.info("simulated %d GWs x %d draws in %.1fs", len(horizon), n_sims, time.time() - t0)
    row_of = {c: i for i, c in enumerate(codes)}
    g0 = horizon[0]

    # ------------------------------------------------------------ fixtures + team FDR
    fixtures_out, fdr_raw = [], []
    for g in horizon:
        for f in fx_by_gw[g].itertuples():
            h, a = int(f.home_code), int(f.away_code)
            pr = dc.predict(h, a)
            sp = DC.score_pick(dc.matrix(h, a))
            q = market_of.get((h, a))
            mk = None if q is None else {"p_home": q["q_home"], "p_draw": q["q_draw"], "p_away": q["q_away"],
                                         "p_over25": q["q_over25"]}
            fixtures_out.append({"gw": g, "id": int(f.fixture), "kickoff": f.kickoff, "home": h, "away": a,
                                 "xg_home": pr["lambda_h"], "xg_away": pr["lambda_a"], "p_home": pr["p_home"],
                                 "p_draw": pr["p_draw"], "p_away": pr["p_away"], "cs_home": pr["cs_home"],
                                 "cs_away": pr["cs_away"], "p_over25": pr["p_over25"], "score": sp["score"],
                                 "p_score": sp["p_score"], "pick": sp["pick"], "top": sp["top"], "market": mk})
            fdr_raw += [(g, h, a, True, pr["lambda_h"], pr["lambda_a"], pr["cs_home"], pr["p_home"]),
                        (g, a, h, False, pr["lambda_a"], pr["lambda_h"], pr["cs_away"], pr["p_away"])]
    xf_all = np.array([r[4] for r in fdr_raw]) if fdr_raw else np.array([1.0])
    xa_all = np.array([r[5] for r in fdr_raw]) if fdr_raw else np.array([1.0])
    fdr: dict[int, dict[int, list]] = {}
    for g, t, o, home, xf, xa, cs, win in fdr_raw:
        fdr.setdefault(t, {}).setdefault(g, []).append({
            "opp": o, "home": home, "xg_for": xf, "xg_against": xa, "cs": cs, "win": win,
            "att": _buckets(xf_all, xf, reverse=True), "def": _buckets(xa_all, xa)})

    # ------------------------------------------------------------ teams
    photo, badge = _images(store)
    tinfo = d.teams.set_index("code")
    teams_out, team_details = [], {}
    for t in teams:
        prof = profiles.get(t)
        teams_out.append({
            "code": t, "id": int(tinfo.at[t, "id"]), "name": tinfo.at[t, "name"], "short": tinfo.at[t, "short"],
            "colors": T.colors_for(t), "badge": badge.get(t), "att": dc.att.get(t), "dfn": dc.dfn.get(t),
            "xg_for": dc.baseline(t), "xg_against": dc.conceded_baseline(t), "promoted": t in promoted,
            "vuln": prof, "chips": V.team_chips(prof) if prof else [], "form": PR.team_form(tm, t, season),
            "fdr": [{"gw": g, "fixtures": fdr.get(t, {}).get(g, [])} for g in horizon],
        })
        conceded = shots[(shots["opp_code"] == t) & shots["season"].isin([season, prev_season])]
        made = tm[(tm["season"] == season) & ((tm["home_code"] == t) | (tm["away_code"] == t))].sort_values("kickoff")
        series = [{"gw": None if pd.isna(r.event) else int(r.event), "opp": int(r.away_code if r.home_code == t else r.home_code),
                   "home": bool(r.home_code == t), "gf": int(r.hg if r.home_code == t else r.ag),
                   "ga": int(r.ag if r.home_code == t else r.hg), "xgf": r.hxg if r.home_code == t else r.axg,
                   "xga": r.axg if r.home_code == t else r.hxg} for r in made.itertuples()]
        team_details[t] = {"code": t, "conceded": PR.shot_arrays(conceded, season), "matches": series}

    # ------------------------------------------------------------ players
    pm_sorted = pm.sort_values("kickoff", ascending=False)
    rows_by = {c: g for c, g in pm_sorted.groupby("code")}
    sh_recent = shots[shots["code"].notna() & shots["season"].isin([season, prev_season])]
    shots_by = {int(c): g for c, g in sh_recent.groupby("code")}
    st = states.set_index("code")
    index, profiles_out = [], {}
    for p in pl.itertuples():
        c = int(p.code)
        k = row_of.get(c)
        rows = rows_by.get(c, pm_sorted.iloc[0:0])
        sh = shots_by.get(c, sh_recent.iloc[0:0])
        proj = []
        for kk, g in enumerate(horizon):
            sm = sims[g].loc[c] if c in sims[g].index else None
            fxs = [{"opp": o, "home": hm} for (o, hm, _) in team_fx[g].get(int(p.team_code), [])]
            if sm is None:
                continue
            proj.append({"gw": g, "fixtures": fxs, "avail": float(avail[k, kk]) if k is not None else None,
                         "xp": sm["xpts"], "sd": sm["sd"], "p10": sm["p10"], "p25": sm["p25"], "p50": sm["p50"],
                         "p75": sm["p75"], "p90": sm["p90"], "p8": sm["p_8plus"], "p10plus": sm["p_10plus"],
                         "p15": sm["p_15plus"], "pblank": sm["p_blank"], "mins": sm["exp_minutes"], "p_play": sm["p_play"],
                         "p_start": sm["p_start"], "p60": sm["p_60"], "comp": {cc: sm[f"x_{cc}"] for cc in S.COMPONENTS}})
        xp = [pr["xp"] for pr in proj]
        mups = []
        for (o, hm, _) in team_fx[g0].get(int(p.team_code), []):
            if (c, o) in mu:
                mups.append({"opp": o, "home": hm, "mult": mu[(c, o)], "reasons": why[(c, o)]})
        h = hv.loc[c] if c in hv.index else None
        flag = None if h is None or h["flag"] is None or (isinstance(h["flag"], float) and math.isnan(h["flag"])) else h["flag"]
        srow = st.loc[c] if c in st.index else None
        name = {"name": p.web_name, "first": p.first_name, "last": p.second_name}
        base = {"id": int(p.id), "code": c, **name, "team": int(p.team_code), "pos": p.pos, "price": p.price,
                "own": p.selected_by, "status": p.status, "chance": p.chance_next, "news": p.news, "photo": photo.get(c)}
        index.append({
            **base, "xp": xp, "xp6": float(np.sum(xp)) if xp else None,
            "sd": [round(float(pr["sd"]), 2) for pr in proj],  # spread of each week's points (planner risk setting)
            "p_return": sims[g0].at[c, "p_return"] if c in sims[g0].index else None,
            "p8": proj[0]["p8"] if proj else None, "p10": proj[0]["p10plus"] if proj else None,
            "p60": proj[0]["p60"] if proj else None, "mins": proj[0]["mins"] if proj else None,
            "pts": p.total_points, "form": p.form, "ep": p.ep_next, "minutes": p.minutes,
            "npxg90": None if srow is None else srow["npxg90"], "xa90": None if srow is None else srow["xa90"],
            "start": proj[0]["p_start"] if proj else None, "pen": p.pen_order, "flag": flag,
            "conf": None if flag is None else h["confidence"], "tin": p.transfers_in_event, "tout": p.transfers_out_event,
            "dprice": p.cost_change_event,
        })
        profile = {
            **base, "birth_date": p.birth_date, "projection": proj,
            "hist": PR_hist(draws0, k) if k is not None else None,
            "matchups": mups, "windows": PR.windows(rows, season),
            "shooting": {"season": PR.shooting(sh[sh["season"] == season]),
                         "last_season": PR.shooting(sh[sh["season"] == prev_season]) if prev_season else None},
            "shots": PR.shot_arrays(sh, season), "games": PR.games(rows[rows["season"] == season]),
            "history": PR.history(rows), "minutes_last10": rows.head(10)["minutes"].tolist()[::-1],
            "setpieces": {"pen_order": p.pen_order, "corner_order": p.corner_order, "fk_order": p.fk_order,
                          "pen_share": None if srow is None else srow["pen_share"]},
            "rates": None if srow is None else {kk: srow[kk] for kk in (
                "p_start", "p60", "p_sub", "npxg90", "npxg90_raw", "npxg90_prior", "xa90", "xa90_raw", "xa90_prior",
                "defcon90", "saves90", "shots90", "box_share", "n90")},
            "value": None if h is None else {
                "flag": flag, "confidence": h["confidence"] if flag else None, "windows_agree": h["windows_agree"],
                "proc_pct": h["proc_pct"], "chips": HV.chips(h.rename(None).to_dict() | {"pos": p.pos}),
                "windows": {w: {"luck_pts": h[f"{w}_luck_pts"], "z": h[f"{w}_z"], "proc90": h[f"{w}_proc90"],
                                "res90": h[f"{w}_res90"], "minutes": h[f"{w}_minutes"]}
                            for w in ("last3", "last6", "last10", "season")}},
            "ep_fpl": p.ep_next,
        }
        profiles_out[int(p.id)] = profile

    PR.radar(profiles_out)

    # ------------------------------------------------------------ captaincy (next GW)
    nx = sims[g0]
    ok = [c for c in nx.index if avail[row_of[c], 0] > 0.5]
    top = nx.loc[ok].sort_values("xpts", ascending=False).head(20)
    by_code = pl.set_index("code")
    cap_rows = []
    for c, r in top.iterrows():
        own = float(by_code.at[c, "selected_by"])
        kind = "template" if own >= TEMPLATE_OWN else "differential" if own < DIFF_OWN else "balanced"
        cap_rows.append({"id": int(by_code.at[c, "id"]), "code": int(c), "xp": r["xpts"], "cap": 2 * r["xpts"],
                         "p10": r["p10"], "p50": r["p50"], "p90": r["p90"], "p8": r["p_8plus"], "p10plus": r["p_10plus"],
                         "p15": r["p_15plus"], "pblank": r["p_blank"], "p60": r["p_60"], "mins": r["exp_minutes"],
                         "pen": by_code.at[c, "pen_order"], "pen_share": st.at[c, "pen_share"], "own": own, "kind": kind,
                         "hist": PR_hist(draws0, row_of[c]),
                         "fixtures": [{"opp": o, "home": hm} for (o, hm, _) in team_fx[g0].get(int(by_code.at[c, "team_code"]), [])],
                         "comp": {cc: r[f"x_{cc}"] for cc in S.COMPONENTS}})
    ev_bs = {e["id"]: e for e in bs["events"]}
    last_mc = ev_bs.get(state["current"], {}).get("most_captained")
    captain = {"gw": g0, "candidates": cap_rows, "template_own": TEMPLATE_OWN, "differential_own": DIFF_OWN,
               "most_captained_last": last_mc}

    # ------------------------------------------------------------ matchups (next GW)
    mrows = []
    for (c, o), m in mu.items():
        if c not in nx.index or o not in {oo for (oo, _, _) in team_fx[g0].get(int(st.at[c, "team_code"]), [])}:
            continue
        att = nx.at[c, "x_goals"] + nx.at[c, "x_assists"]
        if att < 0.6:
            continue
        delta = att * (m - 1)
        mrows.append({"id": int(by_code.at[c, "id"]), "code": int(c), "opp": int(o), "mult": m, "delta": delta,
                      "xp": nx.at[c, "xpts"], "reasons": why[(c, o)]})
    mrows.sort(key=lambda r: -r["mult"])
    matchups = {"gw": g0, "applied": False, "rows": mrows,
                "index": vulnerability_rows(st, pl, pprof, profiles, dc, teams, team_fx[g0], shots=shots, cutoff=cutoff)}

    # ------------------------------------------------------------ hidden value
    flagged = hv[hv["flag"].notna()]
    vrows = []
    for c, h in flagged.iterrows():
        if c not in by_code.index:
            continue
        t = int(by_code.at[c, "team_code"])
        nxt3 = [{"gw": g, "fixtures": fdr.get(t, {}).get(g, [])} for g in horizon[:3]]
        vrows.append({"id": int(by_code.at[c, "id"]), "code": int(c), "flag": h["flag"], "confidence": h["confidence"],
                      "windows_agree": h["windows_agree"], "proc_pct": h["proc_pct"],
                      "chips": HV.chips(h.to_dict() | {"pos": h["pos"]}),
                      "luck": {w: h[f"{w}_luck_pts"] for w in ("last3", "last6", "last10", "season")},
                      "z": {w: h[f"{w}_z"] for w in ("last3", "last6", "last10", "season")},
                      "proc90": h["last10_proc90"], "res90": h["last10_res90"], "luck_p90": h["last10_luck_p90"],
                      "xp3": float(sum(sims[g].at[c, "xpts"] for g in horizon[:3] if c in sims[g].index)),
                      "next": nxt3})
    regs = hv[hv["last10_minutes"].fillna(0) >= 450]
    scatter = [{"id": int(by_code.at[c, "id"]), "pos": h["pos"], "proc90": h["last10_proc90"], "res90": h["last10_res90"],
                "luck_p90": h["last10_luck_p90"], "flag": h["flag"]} for c, h in regs.iterrows() if c in by_code.index]
    value = {"rows": vrows, "scatter": scatter,
             "rules": {"under": {"luck_p90": -0.7, "z": -1.0, "proc_pct": 0.6},
                       "over": {"luck_p90": 1.0, "z": 1.2, "proc_pct": 0.75}, "min_minutes_last10": 450}}

    # ------------------------------------------------------------ meta
    fm = store.read("fm_matches") if store.has("fm_matches") else pd.DataFrame(columns=["season"])
    meta = {
        "generated_at": now, "season": season, "state": state, "horizon": horizon,
        "deadlines": {g: ev.loc[g, "deadline"] for g in horizon},
        "calendar": season_calendar(fx_season, ev, nxt),
        "teams": [{k: t[k] for k in ("code", "id", "name", "short", "colors", "badge")} for t in teams_out],
        "shot_legend": PR.SHOT_LEGEND, "zones": {z: D.ZONE_LABEL[z] for z in D.ZONES},
        "rules": {"scoring": fpl.scoring_rules(bs), "squad": fpl.squad_rules(bs)},
        "model": {"n_sims": n_sims, "matchup_applied": False, "dc": {"mu": dc.mu, "home": dc.home, "rho": dc.rho,
                                                                   "matches": dc.n_matches},
                  "assist_factor": lf.assist_factor, "goal_factor": lf.goal_factor, "pen_conv": lf.pen_conv,
                  "assist_factor_pos": lf.assist_pos, "goal_factor_pos": lf.goal_pos,
                  "market_weight": M.MARKET_WEIGHT, "market_matches": len(dc.overrides)},
        "coverage": {"fotmob_matches": fm.groupby("season").size().to_dict(),
                     "shots": shots.groupby(["season", "source"]).size().unstack(fill_value=0).to_dict("index"),
                     "players": len(pl), "seasons": order},
    }
    # FPL's own pre-deadline xP, kept per GW so that future backtests have an honest FPL baseline. Real time
    # (`now`) decides, against the same deadline as the models: nothing is captured at or after it.
    REF.capture_fpl_ep(store, season, g0, {str(int(c)): float(e) for c, e in zip(pl["code"], pl["ep_next"])},
                       deadline=cutoff, now=now)

    store.put_raw("build", "planner", jsonio.clean(planner(index, horizon, fpl.squad_rules(bs), team_fx)), season)
    live = jsonio.clean({"meta": meta, "players": index, "profiles": profiles_out, "teams": teams_out,
                         "team_details": team_details, "fixtures": fixtures_out, "captain": captain,
                         "matchups": matchups, "value": value})
    store.put_raw("build", "live", live, season)
    log.info("build done in %.1fs: %d players, GW%d-%d", time.time() - t0, len(index), horizon[0], horizon[-1])
    return live


def season_calendar(fx: pd.DataFrame, ev: pd.DataFrame, nxt: int) -> dict:
    """Every gameweek left, with the clubs that play twice (doubles) or not at all (blanks), from the fixture list:
    a postponed match loses its gameweek (a blank, counted in `unscheduled`) until FPL sets a new one (often a
    double). The planner's chip plan and the chip calendar read it."""
    teams = sorted({int(t) for t in fx["home_code"]} | {int(t) for t in fx["away_code"]})
    weeks = []
    for g in (int(g) for g in ev.index if g >= nxt):
        f = fx[fx["event"] == g]
        n = pd.concat([f["home_code"], f["away_code"]]).astype(int).value_counts()
        weeks.append({"gw": g, "deadline": ev.loc[g, "deadline"], "fixtures": int(len(f)),
                      "doubles": sorted(int(t) for t in n[n >= 2].index),
                      "blanks": sorted(t for t in teams if t not in n.index)})
    open_ = ~_bool(fx["finished"]) if "finished" in fx else pd.Series(True, index=fx.index)
    return {"weeks": weeks, "unscheduled": int((fx["event"].isna() & open_).sum())}


def planner(index: list[dict], horizon: list[int], rules: dict, team_fx: dict,
            time_limit: float = PLANNER_TIME_LIMIT) -> dict:
    """Squad-independent planning: Wildcard draft, Free Hit XI per GW, and chip signals (doubles, blanks).
    The Wildcard gets `time_limit` seconds (see PLANNER_TIME_LIMIT); a Free Hit XI is a one-week problem that
    solves in a fraction of a second within the optimiser's default limit."""
    from . import optimize as O

    t0 = time.time()
    pool = [{"id": p["id"], "pos": p["pos"], "team": p["team"], "price": p["price"], "xp": p["xp"]}
            for p in index if p["xp"] and p["status"] != "u"]
    wildcard = O.solve(pool, horizon, rules=rules, time_limit=time_limit)
    if wildcard.get("status") != "optimal":
        log.warning("planner: Wildcard draft ended with status %s after %ss (limit %.0fs): it may differ between "
                    "two builds on the same data", wildcard.get("status"), wildcard.get("seconds"), time_limit)
    out = {"gws": horizon, "budget": rules["budget"], "wildcard": wildcard,
           "free_hit": {g: O.free_hit(pool, horizon, g, budget=rules["budget"], rules=rules) for g in horizon}}
    for g, fh in out["free_hit"].items():
        if fh.get("status") != "optimal":
            log.warning("planner: Free Hit GW%s ended with status %s after %ss", g, fh.get("status"), fh.get("seconds"))
    teams = {p["team"] for p in index}
    signals = []
    for k, g in enumerate(horizon):
        counts = {t: len(team_fx[g].get(t, [])) for t in teams}
        top = sorted(pool, key=lambda p: -p["xp"][k])[:3]
        signals.append({"gw": g, "doubles": sorted(t for t, n in counts.items() if n >= 2),
                        "blanks": sorted(t for t, n in counts.items() if n == 0),
                        "fixtures": int(sum(counts.values()) // 2), "top_captain": [{"id": p["id"], "xp": p["xp"][k]} for p in top],
                        "free_hit_xp": (out["free_hit"][g].get("plan") or [{}])[0].get("xp")})
    out["signals"] = signals
    log.info("planner precomputed in %.1fs (Wildcard %s in %ss)", time.time() - t0, wildcard.get("status"),
             wildcard.get("seconds"))
    return out


def PR_hist(draws: np.ndarray | None, k: int | None) -> list[float] | None:
    return None if draws is None or k is None else S.histogram(draws[k])


# ====================================================================== backtest
def engine_fingerprint() -> str:
    """Hash of the engine's Python sources (line endings ignored). A backtest checkpoint is reused only by the
    code that wrote it: after a model change, every season is recomputed instead of mixing two models."""
    root = Path(__file__).resolve().parent
    h = hashlib.sha256()
    for f in sorted(root.rglob("*.py")):
        h.update(f.relative_to(root).as_posix().encode())
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()[:16]


def backtest(store, n_sims: int = 2500, seasons: list[str] | None = None, max_gw: dict | None = None,
             force: bool = False) -> dict:
    """Walk-forward backtest, checkpointed per season: an interrupted run resumes where it stopped.
    Finished seasons are reused from the store when the same engine code wrote them (engine_fingerprint);
    the current season is always recomputed. The weight of the bookmaker odds in each season is chosen on
    the matches of the seasons before it in this run (models/market.choose_weight), so the first season
    runs without odds."""
    t0 = time.time()
    REF.load_fpl_ep(store)
    d = D.load(store)
    seasons = sorted(set(seasons or d.season_order()))  # market calibration must always run chronologically
    eps = {}
    for key, s, obj in store.iter_raw("fpl_ep"):
        if s == d.season:
            eps[int(key.split(":")[1])] = {int(k): v for k, v in obj.items()}
    parts = []
    weights: dict[str, float] = {}
    code = engine_fingerprint()
    for season in seasons:
        past = [p["dc"] for p in parts if "dc" in p and len(p["dc"])]
        weights[season] = M.choose_weight(pd.concat(past, ignore_index=True) if past else None)
        log.info("backtest %s: weight of the odds %.1f", season, weights[season])
        key = f"part:{season}:{n_sims}"
        cached = None if (force or max_gw or season == d.season) else store.get_raw("backtest", key)
        if cached and (cached.get("_engine") != code or cached.get("_weight") != weights[season]):
            log.info("backtest %s: engine or historical market weight changed, recomputing", season)
            cached = None
        if cached:
            log.info("backtest %s: reusing checkpoint", season)
            part = {k: pd.DataFrame(v) for k, v in cached.items() if not k.startswith("_")}
        else:
            part = W.run(d, [season], n_sims=n_sims, max_gw=max_gw, ep_snapshots=eps,
                         market_weight=weights[season])
            if not max_gw:
                store.put_raw("backtest", key,
                              {"_engine": code, "_weight": weights[season], **{k: jsonio.records(v) for k, v in part.items()}}, season)
        parts.append(part)
    r = {k: pd.concat([p[k] for p in parts if k in p and len(p[k])], ignore_index=True)
         if any(k in p and len(p[k]) for p in parts) else pd.DataFrame() for k in parts[0]}
    for k, df in r.items():
        if len(df):
            store.write(f"bt_{k}", df)
    summary = jsonio.clean(summarize(d, store, r))
    summary["n_sims"] = n_sims
    summary["seasons"] = seasons
    summary["market_weights"] = weights
    store.put_raw("backtest", "summary", summary)
    log.info("backtest done in %.0fs", time.time() - t0)
    return summary


def _agg(g: pd.DataFrame) -> dict:
    w = g["n"].astype(float)
    return {"gws": int(len(g)), "n": int(w.sum()), "mae": float(np.average(g["mae"], weights=w)),
            "rmse": float(np.sqrt(np.average(g["rmse"] ** 2, weights=w))), "spearman": float(g["spearman"].mean()),
            "top10_actual": float(g["top10_actual"].mean()), "top20_overlap": float(g["top20_overlap"].mean()),
            "bias": float(np.average(g["bias"], weights=w))}


def _logloss(p: np.ndarray) -> float:
    return float(-np.mean(np.log(np.clip(p, 1e-6, 1))))


def summarize(d: D.Data, store, r: dict) -> dict:
    gw = r["gw"].copy()
    if "subset" not in gw:
        gw["subset"] = None
    gw["subset"] = gw["subset"].fillna("all")
    out: dict = {"generated_at": datetime.now(timezone.utc), "methods": W.METHODS, "reference": W.REFERENCE}
    # ---- leaderboard
    out["overall"] = {sub: {m: _agg(g) for m, g in gs.groupby("method")} for sub, gs in gw.groupby("subset")}
    paired = {}
    for sub, gs in gw.groupby("subset"):
        piv_mae = gs.pivot_table(index=["season", "gw"], columns="method", values="mae")
        piv_rho = gs.pivot_table(index=["season", "gw"], columns="method", values="spearman")
        paired[sub] = {}
        for b in [m for m in W.METHODS + W.REFERENCE if m != "model" and m in piv_mae]:
            both = piv_mae[["model", b]].dropna().index
            if not len(both):
                continue
            sel = gs.set_index(["season", "gw"]).loc[both].reset_index()
            paired[sub][b] = {"gws": len(both), "model": _agg(sel[sel["method"] == "model"]), "baseline": _agg(sel[sel["method"] == b]),
                              "win_mae": float((piv_mae.loc[both, "model"] < piv_mae.loc[both, b]).mean()),
                              "win_rho": float((piv_rho.loc[both, "model"] > piv_rho.loc[both, b]).mean())}
    out["paired"] = paired
    allg = gw[gw["subset"] == "all"]
    out["by_season"] = {s: {m: _agg(g) for m, g in gs.groupby("method")} for s, gs in allg.groupby("season")}
    series = allg.pivot_table(index=["season", "gw"], columns="method", values=["mae", "spearman"])
    out["series"] = [{"season": s, "gw": int(g), **{f"{v}_{m}": series.loc[(s, g), (v, m)] for v, m in series.columns}}
                     for s, g in series.index]
    # ---- calibration of P(8+)
    cal = r["calibration"].dropna()
    bins = [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 1.0001]
    cal["bin"] = pd.cut(cal["p"], bins, right=False)
    out["calibration"] = [{"p": float(g["p"].mean()), "hit": float(g["hit"].mean()), "n": int(len(g))}
                          for _, g in cal.groupby("bin", observed=True) if len(g) >= 30]
    out["brier_p8"] = float(((cal["p"] - cal["hit"]) ** 2).mean()) if len(cal) else None
    # ---- captaincy
    cap = r["captains"].copy()
    if len(cap):
        cap = cap.sort_values(["season", "gw"])
        cap["diff"] = cap["ours_pts"] - cap["bench_pts"]
        out["captains"] = {
            "gws": int(len(cap)), "ours": float(cap["ours_pts"].sum()), "bench": float(cap["bench_pts"].sum()),
            "best": float(cap["best_pts"].sum()), "fplxp": float(cap["fplxp_pts"].sum()) if "fplxp_pts" in cap else None,
            "fplxp_gws": int(cap["fplxp_pts"].notna().sum()) if "fplxp_pts" in cap else 0,
            "ours_on_fplxp_gws": float(cap.loc[cap["fplxp_pts"].notna(), "ours_pts"].sum()) if "fplxp_pts" in cap else None,
            "beat_bench": float((cap["diff"] > 0).mean()), "tie_bench": float((cap["diff"] == 0).mean()),
            "bench_kinds": cap["bench_kind"].value_counts().to_dict(),
            "by_season": [{"season": s, "gws": int(len(g)), "ours": float(g["ours_pts"].sum()), "bench": float(g["bench_pts"].sum()),
                           "best": float(g["best_pts"].sum()), "bench_kind": g["bench_kind"].mode().iat[0] if g["bench_kind"].notna().any() else None}
                          for s, g in cap.groupby("season")],
            "cumulative": [{"season": s, "gw": int(g), "diff": float(v)} for s, g, v in
                           zip(cap["season"], cap["gw"], cap["diff"].cumsum())],
        }
    # ---- team model (1X2 and clean sheets) vs bookmakers: the pre-deadline odds the model blends in, and
    # the closing odds (set at kick-off, after the deadline: a yardstick only)
    dcr = r["dc"]
    if len(dcr):
        fd = store.read("fd_results") if store.has("fd_results") else pd.DataFrame()
        cols = [c for c in ("p_home", "p_draw", "p_away", "q_home", "q_draw", "q_away") if c in fd]
        j = dcr.merge(fd[["season", "home_code", "away_code", *cols]].rename(
            columns={"p_home": "m_home", "p_draw": "m_draw", "p_away": "m_away"}),
            left_on=["season", "home", "away"], right_on=["season", "home_code", "away_code"], how="left")
        res = j["result"].to_numpy().astype(int)
        base = np.bincount(res, minlength=3) / len(res)
        onehot = np.eye(3)[res]
        forecasts = {"model": ["p_home", "p_draw", "p_away"], "dc": ["dc_home", "dc_draw", "dc_away"],
                     "market_pre": ["q_home", "q_draw", "q_away"], "market": ["m_home", "m_draw", "m_away"]}
        forecasts = {k: j[v].to_numpy(float) for k, v in forecasts.items() if set(v) <= set(j.columns)}
        has = ~np.isnan(forecasts["market"]).any(1) if "market" in forecasts else np.zeros(len(j), bool)
        if "market_pre" in forecasts:
            has &= ~np.isnan(forecasts["market_pre"]).any(1)
        forecasts["base_rates"] = np.tile(base, (len(j), 1))
        idx = np.arange(has.sum())
        out["team_model"] = {
            "matches": int(len(j)), "with_market": int(has.sum()),
            "logloss": {k: _logloss(f[has][idx, res[has]]) for k, f in forecasts.items()},
            "brier": {k: float(((f[has] - onehot[has]) ** 2).sum(1).mean()) for k, f in forecasts.items()},
        }
        cs = pd.concat([pd.DataFrame({"p": j["cs_home"], "hit": (j["ag"] == 0).astype(int)}),
                        pd.DataFrame({"p": j["cs_away"], "hit": (j["hg"] == 0).astype(int)})])
        cs["bin"] = pd.cut(cs["p"], [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1.0001], right=False)
        out["team_model"]["cs_calibration"] = [{"p": float(g["p"].mean()), "hit": float(g["hit"].mean()), "n": int(len(g))}
                                               for _, g in cs.groupby("bin", observed=True) if len(g) >= 20]
    # ---- hidden value flags vs the unflagged control group
    fl = r["flags"].dropna(subset=["trailing_ppa"]) if len(r["flags"]) else pd.DataFrame()
    if len(fl):
        fl["change"] = fl["future_ppa"] - fl["trailing_ppa"]
        grp = []
        for (flag, conf), g in fl.groupby([fl["flag"], fl["confidence"].fillna("-")]):
            grp.append({"flag": flag, "confidence": conf, "n": int(len(g)), "change": float(g["change"].mean()),
                        "future_ppa": float(g["future_ppa"].mean()), "trailing_ppa": float(g["trailing_ppa"].mean()),
                        "improved": float((g["change"] > 0).mean())})
        tot = [{"flag": f, "n": int(len(g)), "change": float(g["change"].mean()), "future_ppa": float(g["future_ppa"].mean()),
                "trailing_ppa": float(g["trailing_ppa"].mean()), "improved": float((g["change"] > 0).mean())}
               for f, g in fl.groupby("flag")]
        out["flags"] = {"by_flag": tot, "by_confidence": grp, "horizon_gws": 3}
    # ---- biggest misses (names from the season they happened)
    names = {}
    if store.has("hist_players"):
        hp = store.read("hist_players")
        names.update(dict(zip(hp["code"].astype(int), hp["web_name"])))
    names.update(dict(zip(d.players["code"].astype(int), d.players["web_name"])))
    ms = r["misses"]
    if len(ms):
        ms = ms.assign(err=ms["actual"] - ms["pred"], name=ms["code"].map(names))
        out["misses"] = {"over": records_(ms.nsmallest(12, "err")), "under": records_(ms.nlargest(12, "err"))}
    # ---- honesty: archived FPL xP leakage evidence
    out["fpl_xp_leak"] = W.xp_leak_check(d, d.season_order())
    return out


def records_(df: pd.DataFrame) -> list[dict]:
    return jsonio.records(df)


# ====================================================================== export
def reference(store, ref_dir=None) -> dict:
    """Two-way sync of the versioned pre-deadline FPL xP: files -> store, then store -> files."""
    imported = REF.load_fpl_ep(store, ref_dir)
    deadlines = {}
    try:
        d = D.load(store)
        ev = d.events[d.events["season"] == d.season]
        deadlines = {f"{d.season}:{int(g)}": dl for g, dl in zip(ev["event"], ev["deadline"])}
    except Exception as e:  # no data yet: deadlines then come from the files themselves
        log.warning("deadlines unavailable (%s): using those recorded in the reference files", e)
    res = REF.save_fpl_ep(store, ref_dir, deadlines=deadlines)
    res["imported"] = imported
    log.info("fpl_ep reference: %s", {k: len(v) for k, v in res.items()})
    return res


def export(store, out_dir=None, force_backtest: bool = False) -> dict:
    """Write the web snapshots. Backtest blocks are protected: when the store has no usable summary
    (cold cache) or a summary that covers less than the published one, the published blocks are kept,
    so a valid result is never replaced by null. Returns {"sizes": ..., "backtest": source, "preserved": [...]}."""
    from pathlib import Path

    from . import snapshots as SN

    out = Path(out_dir or config.WEB_DATA_DIR)
    live = store.get_raw("build", "live")
    if live is None:
        raise RuntimeError("Nothing built yet: run `python -m fpl_edge build` first")
    published = {n: SN.read_json(out / n) for n in ("backtest.json", "captain.json", "value.json")}
    bt, bt_source = SN.choose_backtest(store.get_raw("backtest", "summary"), published["backtest.json"],
                                       force=force_backtest)
    preserved: list[str] = [] if bt_source != "published" else ["backtest.json"]
    fresh = bt if bt_source == "store" else {}
    old_bt = published["backtest.json"] or {}
    cap_bt = SN.keep(fresh.get("captains"),
                     (published["captain.json"] or {}).get("backtest") or old_bt.get("captains"),
                     "captain.json:backtest", preserved)
    flag_bt = SN.keep(fresh.get("flags"),
                      (published["value.json"] or {}).get("backtest") or old_bt.get("flags"),
                      "value.json:backtest", preserved)

    sizes = {}
    sizes["meta"] = jsonio.write(out / "meta.json", live["meta"])
    sizes["players"] = jsonio.write(out / "players.json", live["players"])
    total = 0
    for pid, prof in live["profiles"].items():
        total += jsonio.write(out / "players" / f"{pid}.json", prof)
    sizes["profiles"] = total
    sizes["teams"] = jsonio.write(out / "teams.json", live["teams"])
    for code, det in live["team_details"].items():
        jsonio.write(out / "teams" / f"{code}.json", det)
    sizes["fixtures"] = jsonio.write(out / "fixtures.json", live["fixtures"])
    sizes["captain"] = jsonio.write(out / "captain.json", {**live["captain"], "backtest": cap_bt})
    sizes["matchups"] = jsonio.write(out / "matchups.json", live["matchups"])
    sizes["value"] = jsonio.write(out / "value.json", {**live["value"], "backtest": flag_bt})
    if bt_source == "store":  # the published backtest.json is only ever replaced by a fresh, complete summary
        sizes["backtest"] = jsonio.write(out / "backtest.json", bt)
    planner = store.get_raw("build", "planner")
    if planner:
        sizes["planner"] = jsonio.write(out / "planner.json", planner)
    log.info("exported to %s: %s", out, {k: f"{v / 1024:.0f} KB" for k, v in sizes.items()})
    if preserved:
        log.warning("kept published blocks (store had nothing better): %s", ", ".join(preserved))
    return {"sizes": sizes, "backtest": bt_source, "preserved": preserved}
