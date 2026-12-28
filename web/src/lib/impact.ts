import { ownership, type LeagueView } from "./league";
import { appearance, type FplFixture, type FplLiveElement, type LiveMatch } from "./live";

type Points = { fixture: number; stat: string; points: number; provisional?: boolean };
export type ImpactPlayer = {
  id: number;
  name: string;
  team: number;
  mine: number;
  rivals: number;
  events: Points[];
  places?: Places;
  bench?: boolean;
  remaining: { opponent: number; home: boolean; state: "live" | "waiting" | "upcoming" }[];
};

type Squad = { team: { id: number; total: number }; multiplier: Map<number, number> | null };
type Scoring = { goal: number; assist: number };
type Places = {
  current: number;
  points: number;
  without: number;
  goal: number;
  assist: number;
  ten: number;
  next: { points: number; rank: number } | null;
};

/** Re-score the same player for everyone, keeping other returns and lineups fixed.
 * As in rankTeams, tied point totals share a place. A single average multiplier
 * cannot tell us which teams actually pass the reader. */
export function rankScenarios(id: number, points: number, scoring: Scoring, reader: Squad, others: Squad[]): Places {
  const mine = reader.multiplier!.get(id) ?? 0;
  const gaps = others.map(r => ({
    lead: r.team.total - reader.team.total,
    rate: (r.multiplier!.get(id) ?? 0) - mine,
  }));
  const rank = (delta: number) => 1 + gaps.filter(g => g.lead + delta * g.rate > 0).length;
  const current = rank(0);
  // A rival ahead stops counting at equality. A rival behind has to pass us.
  const crossings = gaps.flatMap(({ lead, rate }) => {
    if (lead > 0 && rate < 0) return [Math.ceil(lead / -rate)];
    if (lead <= 0 && rate > 0) return [Math.floor(-lead / rate) + 1];
    return [];
  });
  const first = crossings.sort((a, b) => a - b).find(n => rank(n) !== current);
  return { current, points, without: rank(-points), goal: rank(scoring.goal), assist: rank(scoring.assist),
    ten: rank(10), next: first ? { points: first, rank: rank(first) } : null };
}

type Game = {
  matches: LiveMatch[];
  fixtures: FplFixture[];
  bonus: Map<number, number>;
  live: Map<number, FplLiveElement>;
};

/** Reuse the league's scored picks. The comparison excludes the reader even in a two-team league. */
export function playerImpact(
  reader: Squad, shown: Squad[], game: Game, bonus: Map<number, Map<number, number>>,
  info: (id: number) => { team: number; name: string } & Scoring,
): ImpactPlayer[] {
  const mine = reader.multiplier;
  const rivalsRead = shown.filter(r => r.team.id !== reader.team.id && r.multiplier);
  const others = rivalsRead.map(r => r.multiplier!);
  if (!mine || !others.length) return [];
  const rivals = ownership(others);
  const players: ImpactPlayer[] = [];
  // Keep bench events too, so an automatic sub can be separated from a new goal.
  for (const id of new Set([...mine.keys(), ...others.flatMap(t => [...t.keys()])])) {
    const mult = mine.get(id) ?? 0;
    const avg = rivals.get(id) ?? 0;
    const details = info(id);
    const { name, team } = details;
    const live = game.live.get(id);
    const events: Points[] = [];
    for (const { fixture, stats } of live?.explain ?? []) {
      for (const s of stats) if (s.points) events.push({ fixture, stat: s.identifier, points: s.points });
    }
    for (const [fixture, awards] of bonus) {
      const points = awards.get(id);
      if (points) events.push({ fixture, stat: "bonus", points, provisional: true });
    }
    const remaining: ImpactPlayer["remaining"] = [];
    const games = game.matches.filter(m => m.home === team || m.away === team);
    for (const m of games) {
      if (m.state === "done") continue;
      const home = m.home === team;
      const opponent = home ? m.away : m.home;
      if (m.state === "upcoming") remaining.push({ opponent, home, state: "upcoming" });
      else {
        const playing = appearance(game.fixtures.filter(f => games.some(g => g.id === f.id)), live);
        if (playing?.active) remaining.push({ opponent, home, state: "live" });
        else if (!playing?.minutes) remaining.push({ opponent, home, state: "waiting" });
      }
    }
    const points = (live?.stats.total_points ?? 0) + (game.bonus.get(id) ?? 0);
    const places = rankScenarios(id, points, details, reader, rivalsRead);
    players.push({ id, name, team, mine: mult, rivals: avg, events, remaining, places, bench: mine.has(id) && mult === 0 });
  }
  return players;
}

export const importance = (p: ImpactPlayer) => p.mine - p.rivals;
export type ImpactRow = { id: number; name: string; team: number; stat: string; fixture: number; points: number; change: number; provisional?: boolean };

const eventKey = (e: Points) => `${e.fixture}/${e.stat}`;
const index = (players: ImpactPlayer[]) => new Map(players.map(p => [p.id, p]));

/** Without a previous read this describes current contributions, never invented event times.
 * Split each change into a weight change on existing points and new points at the new weight.
 * Keep provisional and confirmed bonus under one key so confirmation alone creates no event. */
export function changes(now: ImpactPlayer[], before: ImpactPlayer[] = []): ImpactRow[] {
  const latest = index(now);
  const previous = index(before);
  const rows: ImpactRow[] = [];
  for (const id of new Set([...latest.keys(), ...previous.keys()])) {
    const curr = latest.get(id);
    const prev = previous.get(id);
    const { name, team } = (curr ?? prev)!;
    const weight = curr ? importance(curr) : 0;
    const old = new Map(prev?.events.map(e => [eventKey(e), e]));
    const next = new Map(curr?.events.map(e => [eventKey(e), e]));
    const total = prev?.events.reduce((sum, e) => sum + e.points, 0) ?? 0;
    const reweighted = prev ? total * (weight - importance(prev)) : 0;
    if (Math.abs(reweighted) > 1e-8) rows.push({ id, name, team, fixture: 0, stat: "lineup", points: 0, change: reweighted });
    for (const key of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(key);
      const b = next.get(key);
      const { stat, fixture } = (b ?? a)!;
      const points = (b?.points ?? 0) - (a?.points ?? 0);
      if (Math.abs(points * weight) > 1e-8) {
        rows.push({ id, name, team, fixture, stat, points, change: points * weight, provisional: b?.provisional });
      }
    }
  }
  return rows.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

type Update = { at: string; rows: ImpactRow[]; movement?: { from: number; to: number } };
export type Feed = { data: LeagueView; updates: Update[] };

function position(v: LeagueView) {
  return !v.more && v.teams.every(t => t.read) ? v.teams.find(t => t.id === v.me)?.liveRank : null;
}

/** Reset the baseline if even one rival drops out. A different sample isn't a scoring event. */
export function advanceFeed(prev: Feed | null, data: LeagueView): Feed {
  const group = (v: LeagueView) => v.teams.filter(t => t.read).map(t => t.id).sort((a, b) => a - b).join(",");
  if (!prev?.data.impact?.length || !data.impact?.length || data.me !== prev.data.me || data.id !== prev.data.id
    || data.gw !== prev.data.gw || group(prev.data) !== group(data)) return { data, updates: [] };
  const rows = changes(data.impact, prev.data.impact);
  // Attribute movement to the whole refresh. Several matches can change in the same poll.
  const from = position(prev.data);
  const to = position(data);
  const movement = from && to && from !== to ? { from, to } : undefined;
  const updates = rows.length || movement ? [{ at: data.updated, rows, movement }, ...prev.updates].slice(0, 30) : prev.updates;
  return { data, updates };
}
