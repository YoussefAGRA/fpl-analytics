import "server-only";
import { getBacktest, getMeta, getPlayers, teamMap } from "./data";
import type { Agg, FdrFx, PlayerRow, Pos } from "./types";

/** Fixtures of a club in one gameweek (empty for a blank). */
export function teamFixtures(team: number, gw: number): FdrFx[] {
  return teamMap().get(team)?.fdr.find((f) => f.gw === gw)?.fixtures ?? [];
}

/** Likely to play: fit, or flagged with at least a 75% chance. */
export const available = (p: PlayerRow) => p.status === "a" || (p.chance ?? 0) >= 75;

export function bestByPosition(n = 5, gwIndex = 0): Record<Pos, PlayerRow[]> {
  const out = { GKP: [], DEF: [], MID: [], FWD: [] } as Record<Pos, PlayerRow[]>;
  const sorted = getPlayers()
    .filter(available)
    .toSorted((a, b) => (b.xp[gwIndex] ?? 0) - (a.xp[gwIndex] ?? 0));
  for (const p of sorted) if (out[p.pos].length < n) out[p.pos].push(p);
  return out;
}

/** Headline backtest numbers on the rows where FPL published an expected-points figure. */
export function backtestHeadline(): { model: Agg; fpl: Agg; seasons: string[]; gws: number } | null {
  const b = getBacktest();
  const sub = b?.overall.fpl_available ?? b?.overall.all;
  if (!b || !sub?.model || !sub?.fpl_xp) return null;
  return { model: sub.model, fpl: sub.fpl_xp, seasons: b.seasons ?? Object.keys(b.by_season), gws: sub.model.gws };
}

export function nextGw() {
  return getMeta().state.next;
}
