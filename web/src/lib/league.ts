// Mini-leagues, live (lot 9): the table by live totals, how much of the league owns a player, and what each match is
// worth to one team against the league's average. Pure functions, tested in tests/league-logic.spec.ts. No framework
// imports here.
import type { EntryHistory } from "./fpl";
import { seasonTotal } from "./live";
import type { ImpactPlayer } from "./impact";
import type { FplLiveElement, LiveMatch, Pos } from "./live";

export const LEAGUE_KEY = "fpl-edge:league";

export type LeagueTeam = {
  id: number;
  team: string;
  manager: string;
  /** FPL's own table: position now, and at the end of the last gameweek (0 for a newcomer) */
  rank: number | null;
  lastRank: number;
  /** position by live total among the teams shown; null for a team outside them */
  liveRank: number | null;
  /** the week's points before the hit, then after it */
  points: number;
  hits: number;
  net: number;
  /** the league total as it stands */
  total: number;
  monthTotal?: number | null;
  chip: string | null;
  captain: { name: string; mult: number; points: number; moved: boolean; upcoming?: boolean } | null;
  counts: { done: number; live: number; upcoming: number };
  /** false when the team's picks could not be read: FPL's own figures are shown instead */
  read: boolean;
};

/** One player in one match: what he scored there, and how much of him the league and the reader's team have. */
export type SwingPlayer = {
  id: number;
  name: string;
  pos: Pos;
  team: number;
  /** points in this match, provisional bonus included, before any captaincy */
  points: number;
  bonus: number;
  events: { stat: string; value: number; points: number }[];
  /** the league's effective ownership: the average multiplier over its teams (1 = everyone has him, 2 = everyone captains him) */
  owned: number;
  /** the multiplier in the reader's team: 0 not counting, 1, 2 captain, 3 triple captain */
  mine: number;
};
export type SwingMatch = LiveMatch & { players: SwingPlayer[] };

export type LeagueView = {
  month?: string;
  gw: number;
  id: number;
  name: string;
  /** the league has more teams than the fifty read here */
  more: boolean;
  /** the gameweek the league counts from */
  start: number;
  teams: LeagueTeam[];
  /** the reader's team when it plays in the league but stands outside the teams shown */
  outside: LeagueTeam | null;
  me: number | null;
  /** the average of the week's points, before hits, over the teams that could be read */
  average: number | null;
  matches: SwingMatch[];
  impact?: ImpactPlayer[];
  anyLive: boolean;
  nextKickoff: string | null;
  finished: boolean;
  updated: string;
};

export type LeagueList = { id: number; team: string; manager: string; leagues: { id: number; name: string; open: boolean; rank: number | null; teams: number | null }[] };

/** Highest live total first; equal totals share a position, and keep the order of FPL's own table. */
export function rankTeams<T extends { total: number; rank: number | null }>(teams: T[]): (T & { liveRank: number })[] {
  return teams
    .toSorted((a, b) => b.total - a.total || (a.rank ?? Infinity) - (b.rank ?? Infinity))
    .map((t) => ({ ...t, liveRank: 1 + teams.filter((o) => o.total > t.total).length }));
}

/** The standings event score is not dated. At rollover it belongs to the
 * previous week and cannot be subtracted from the cumulative season score.
 * When both standings cover the same results, their difference is the fixed
 * pre-month offset, even if both tables are still on last week's results. */
export function leagueScores(
  eh: EntryHistory, points: number, offset: number,
  official: { total: number; week: number } | null,
  monthStart?: number, month?: { total: number; week: number },
) {
  const total = seasonTotal(eh, points) - offset;
  // Transfer costs incurred before the first deadline of a phase are excluded.
  const monthTotal = monthStart === eh.event ? points
    : month && official && month.week === official.week ? total - (official.total - month.total)
    : null;
  return { total, monthTotal };
}

/** a team's season total at the end of the gameweek before the league began (0 if it had not started playing) */
export const totalBefore = (totals: { gw: number; total: number }[], start: number) =>
  totals.filter((t) => t.gw < start).toSorted((a, b) => b.gw - a.gw)[0]?.total ?? 0;

/** effective ownership: each player's average multiplier over the teams, substitutions and captaincy as they stand */
export function ownership(teams: Map<number, number>[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const t of teams) for (const [el, m] of t) if (m > 0) out.set(el, (out.get(el) ?? 0) + m / teams.length);
  return out;
}

/** What a player's match is worth to the reader against the league's average team. Over every player and every match,
 * these add up to the reader's points minus the league's average. */
export const swing = (p: Pick<SwingPlayer, "points" | "owned" | "mine">) => (p.mine - p.owned) * p.points;

/** The players of one match who matter to the league: those somebody has and who scored points, and every goal or
 * assist, whoever has the player. Biggest swings first when the reader has a team, else most points first. */
export function matchPlayers(
  match: number,
  live: Iterable<Pick<FplLiveElement, "id" | "explain">>,
  bonus: Map<number, number>,
  owned: Map<number, number>,
  mine: Map<number, number> | null,
  info: (id: number) => { name: string; pos: Pos; team: number },
): SwingPlayer[] {
  const out: SwingPlayer[] = [];
  for (const e of live) {
    const rows = e.explain.filter((x) => x.fixture === match).flatMap((x) => x.stats);
    if (rows.length === 0) continue;
    const events = rows.filter((s) => s.points !== 0).map((s) => ({ stat: s.identifier, value: s.value, points: s.points }));
    const extra = bonus.get(e.id) ?? 0;
    const points = events.reduce((t, s) => t + s.points, extra);
    const o = owned.get(e.id) ?? 0;
    const m = mine?.get(e.id) ?? 0;
    const scored = rows.some((s) => (s.identifier === "goals_scored" || s.identifier === "assists") && s.value > 0);
    if (!scored && (points === 0 || (o === 0 && m === 0))) continue;
    out.push({ id: e.id, ...info(e.id), points, bonus: extra, events, owned: o, mine: m });
  }
  const weight = (p: SwingPlayer) => (mine ? Math.abs(swing(p)) : 0);
  return out.toSorted((a, b) => weight(b) - weight(a) || b.points - a.points || a.id - b.id);
}
