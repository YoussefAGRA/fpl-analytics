"""Player-specific shot pattern versus a defence's schedule-adjusted shot mix.

The signal is descriptive. Overall scoring strength, minutes and conversion
belong in the points forecast. A high volume across *all* areas is no edge.
"""
import numpy as np
import pandas as pd

from .data import SET_PIECE

CHANNELS = ("six", "box_c", "box_l", "box_r", "edge", "outside",
            "open_header", "break", "set_header", "set_other", "direct_fk")


def channels(sh):
    head = sh.body.eq("head")
    dead = sh.situation.isin(SET_PIECE)
    return np.select([sh.situation.eq("direct_fk"), dead & head, dead,
                      sh.situation.eq("fast_break"), head],
                     ["direct_fk", "set_header", "set_other", "break", "open_header"],
                     default=sh.zone.to_numpy(object))


def _mix(a, prior, weight):
    """Equal weight for attempt share and xG share with league pseudo-counts."""
    n = a[..., 0]
    x = a[..., 1]
    return ((n + weight * prior) / (n.sum(-1, keepdims=True) + weight)
            + (x + weight * .1 * prior) / (x.sum(-1, keepdims=True) + weight * .1)) / 2


def _stats(a, i, share, reference):
    n, xg, goals, big, games = a[i, :5]
    return dict(shots=int(n), xg=round(float(xg), 2), goals=int(goals), big=int(big),
                matches=int(games), total=int(a[:, 0].sum()), mix=round(float(share), 4),
                baseline=round(float(reference), 4))


def eligible(shots):
    return (shots.situation.isin(SET_PIECE | {"open_play", "fast_break"})
            & shots.outcome.ne("own_goal") & shots.zone.isin(CHANNELS))


def pairings(shots, cutoff, pairs):
    """One record per (player, opposition). Only completed, pre-deadline data."""
    pairs = set(pairs)
    result = {pair: {"index": 50, "tactical": None} for pair in pairs}
    if not pairs or shots.empty:
        return result
    s = shots.loc[shots.kickoff.lt(cutoff) & shots.kickoff.ge(cutoff - pd.Timedelta(days=365))
                  & eligible(shots)].copy()
    if s.empty:
        return result
    s["channel"] = channels(s)
    s["goal"] = s.outcome.eq("goal")
    s["big"] = s.xg.ge(.25)
    # Kickoff uniquely identifies a match within a player or club's schedule.
    s["w"] = np.exp2(-(cutoff - s.kickoff).dt.total_seconds() / (180 * 86400))
    s["wx"] = s.w * s.xg

    def profiles(key):
        g = s.groupby([key, "channel"], observed=True).agg(
            shots=("xg", "size"), xg=("xg", "sum"), goals=("goal", "sum"),
            big=("big", "sum"), matches=("kickoff", "nunique"), w=("w", "sum"), wx=("wx", "sum"))
        return {int(k): a.droplevel(0).reindex(CHANNELS, fill_value=0).to_numpy(float)
                for k, a in g.groupby(level=0)}

    player, defence = profiles("code"), profiles("opp_code")
    league = sum(defence.values())[:, -2:]
    base = _mix(league, np.full(len(CHANNELS), 1 / len(CHANNELS)), 1)
    # Estimate the mix to expect from the sides faced, using their attempts
    # against OTHER defences. A schedule full of aerial teams can skew shares.
    history = s.groupby(["opp_code", "team_code", "channel"])[["w", "wx"]].sum()
    attacks = history.groupby(level=[1, 2]).sum()
    expected = {}
    for opp, games in history.groupby(level=0):
        games = games.droplevel(0)
        ids = pd.MultiIndex.from_product([games.index.get_level_values(0).unique(), CHANNELS])
        def matrix(frame):
            return frame.reindex(ids, fill_value=0).to_numpy().reshape(-1, len(CHANNELS), 2)
        faced = matrix(games)
        other = matrix(attacks) - faced
        expected[opp] = np.average(_mix(other, base, 80), axis=0, weights=faced[:, :, 0].sum(1))

    for c, o in pairs:
        if c not in player or o not in defence:
            continue
        p, d, norm = player[c], defence[o], expected[o]
        attack = _mix(p[:, -2:], base, 18)
        allowed = _mix(d[:, -2:], norm, 90)
        # Only channels the player actually specialises in count. A relative
        # surplus in a rare channel is bounded to limit single-shot leverage.
        effect = np.maximum(attack - base, 0) * np.clip(allowed / norm - 1, -1, 1)
        net = effect.sum()
        if abs(net) < 1e-8:
            continue
        i = int(np.argmax(effect * np.sign(net)))
        # A repeated pattern must be visible on both sides for a positive tag.
        supported = p[i, 4] >= 2 and p[:, 0].sum() >= 8 and (net < 0 or d[i, 4] >= 3)
        score = round(50 + 50 * net / (.1 + abs(net))) if supported else 50
        result[c, o] = dict(index=score, tactical=dict(
            channel=CHANNELS[i], supported=bool(supported),
            player=_stats(p, i, attack[i], base[i]), opponent=_stats(d, i, allowed[i], norm[i])))
    return result
