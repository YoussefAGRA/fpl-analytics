import "server-only";
import type { OfficialRanks } from "./types";
import type { FplFixture, FplLiveElement, FplPick } from "./live";

// Read-through cache for the public FPL API (lot 8). Live views share requests. Each server instance asks FPL at
// most once per key and time-to-live, and concurrent requests share one call. Nothing is written anywhere.
const FPL = "https://fantasy.premierleague.com/api";
const HEADERS = { "User-Agent": "FPL Edge (live scores)", Accept: "application/json" };
const memo = new Map<string, { at: number; until: number; pending: boolean; value: Promise<unknown> }>();
const MAX_KEYS = 3000;

export class FplError extends Error {
  constructor(public status: number) {
    super(`FPL ${status}`);
  }
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${FPL}${path}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new FplError(r.status);
  return r.json() as Promise<T>;
}

/** The answer under `key` if it is younger than `maxAge` seconds, or a new one. Readers may ask for different ages:
 * a mini-league can use older team details than Live and My Team. */
export function cached<T>(key: string, maxAge: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && (hit.pending || now - hit.at < maxAge * 1000)) return hit.value as Promise<T>;
  if (memo.size >= MAX_KEYS) prune(now);
  const value = load();
  const slot = { at: now, until: now + maxAge * 1000, pending: true, value };
  memo.delete(key); // so that the newest answers are last
  memo.set(key, slot);
  value.then(() => { slot.pending = false; }, () => memo.get(key) === slot && memo.delete(key)); // a failed call is not remembered
  return value;
}

/** drop what has expired, then the oldest answers if that is not enough */
function prune(now: number) {
  for (const [k, v] of memo) if (!v.pending && v.until <= now) memo.delete(k);
  for (const k of memo.keys()) {
    if (memo.size < MAX_KEYS * 0.8) break;
    memo.delete(k);
  }
}

/** `fn` over `items`, at most `limit` at a time, results in order: a league is up to fifty calls to FPL */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** null instead of an error when FPL answers that there is nothing there */
const orNull = <T>(p: Promise<T>) =>
  p.catch((e) => {
    if (e instanceof FplError && e.status === 404) return null;
    throw e;
  });

type Phase = { id: number; name: string; start_event: number; stop_event: number };
export type Boot = {
  phases: Phase[];
  /** the gameweek being played or last played; null before the season starts */
  gw: number | null;
  elements: Map<number, { id: number; code: number; name: string; type: number; team: number; price: number; status: string }>;
  teams: Map<number, { id: number; code: number; short: string; name: string }>;
};

type RawBoot = {
  phases?: Phase[];
  events: { id: number; is_current: boolean }[];
  elements: { id: number; code: number; web_name: string; now_cost: number; status: string; element_type: number; team: number }[];
  teams: { id: number; code: number; short_name: string; name: string }[];
};

/** bootstrap-static is 1.8 MB: only the few fields the live views need are kept, for five minutes */
export const bootstrap = () =>
  cached<Boot>("bootstrap", 300, async () => {
    const b = await get<RawBoot>("/bootstrap-static/");
    return {
      phases: b.phases ?? [],
      gw: b.events.find((e) => e.is_current)?.id ?? null,
      elements: new Map(b.elements.map((e) => [e.id, { id: e.id, code: e.code, name: e.web_name, type: e.element_type, team: e.team, price: e.now_cost, status: e.status }])),
      teams: new Map(b.teams.map((t) => [t.id, { id: t.id, code: t.code, short: t.short_name, name: t.name }])),
    };
  });

const LIVE_TTL = 10;
export const gwFixtures = (gw: number, maxAge = LIVE_TTL) => cached(`fixtures:${gw}`, maxAge, () => get<FplFixture[]>(`/fixtures/?event=${gw}`));

export const gwLive = (gw: number, maxAge = LIVE_TTL) =>
  cached(`live:${gw}`, maxAge, async () => {
    const r = await get<{ elements: FplLiveElement[] }>(`/event/${gw}/live/`);
    return new Map(r.elements.map((e) => [e.id, e]));
  });

export type EntryHistory = { event: number; rank: number | null; points: number; total_points: number; event_transfers: number; event_transfers_cost: number; points_on_bench: number };
export type EntryPicks = { active_chip: string | null; picks: FplPick[]; entry_history: EntryHistory };

/** A team's picks, null if it has none this gameweek. Ranks in this response can be days behind the entry summary. */
export const entryPicks = (id: number, gw: number, maxAge = 300) =>
  cached(`picks:${id}:${gw}`, maxAge, () => orNull(get<EntryPicks>(`/entry/${id}/event/${gw}/picks/`)));

type RawLeague = { short_name?: string; id: number; name: string; league_type: string; entry_rank: number | null; entry_last_rank: number | null; rank_count: number | null };
type RawEntry = {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  started_event: number;
  current_event: number | null;
  summary_overall_points: number | null;
  summary_overall_rank: number | null;
  summary_event_points: number | null;
  summary_event_rank: number | null;
  leagues?: { classic?: RawLeague[] };
};
/** a classic league a team plays in; `open` for FPL's own (overall, country, club), against those created by managers */
export type EntryLeague = { overall?: boolean; id: number; name: string; open: boolean; rank: number | null; lastRank: number | null; teams: number | null };
export type Entry = {
  id: number;
  name: string;
  manager: string;
  leagues: EntryLeague[];
  startedEvent: number;
  points: number | null;
  eventPoints: number | null;
  ranks: OfficialRanks;
};

/** Live and My Team share the same rank source and freshness window. */
export const entry = (id: number, maxAge = LIVE_TTL) =>
  cached<Entry>(`entry:${id}`, maxAge, async () => {
    const e = await get<RawEntry>(`/entry/${id}/`);
    return {
      id: e.id,
      name: e.name,
      manager: `${e.player_first_name} ${e.player_last_name}`.trim(),
      startedEvent: e.started_event,
      points: e.summary_overall_points,
      eventPoints: e.summary_event_points,
      ranks: {
        rank: e.summary_overall_rank ?? null,
        gwRank: e.summary_event_rank ?? null,
        rankGw: e.current_event,
        rankCheckedAt: new Date().toISOString(),
      },
      leagues: (e.leagues?.classic ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        overall: l.short_name === "overall",
        open: l.league_type !== "x",
        rank: l.entry_rank,
        lastRank: l.entry_last_rank,
        teams: l.rank_count,
      })),
    };
  });

/** Closed weeks only. The active history row can still show zero points and last week's rank. */
export const previousWeeks = (id: number, gw: number) =>
  cached(`history:${id}:${gw}`, 300, async () => {
    const h = await get<{
      current: (EntryHistory & { overall_rank: number | null })[];
      chips: { name: string; event: number }[];
    }>(`/entry/${id}/history/`);
    const chips = new Map(h.chips.map((c) => [c.event, c.name]));
    return h.current.filter((c) => c.event < gw).map((c) => ({
      gw: c.event, total: c.total_points, points: c.points, rank: c.overall_rank, gw_rank: c.rank,
      transfers: c.event_transfers, cost: c.event_transfers_cost, chip: chips.get(c.event) ?? null,
    })).sort((a, b) => a.gw - b.gw);
  });

export const entryTransfers = (id: number, current: number) =>
  cached(`transfers:${id}:${current}`, 300, () =>
    get<{ event: number; element_in: number; element_out: number }[]>(`/entry/${id}/transfers/`));

type RawStandings = {
  league: { id: number; name: string; start_event: number };
  standings: { has_next: boolean; results: { entry: number; entry_name: string; player_name: string; rank: number; last_rank: number; total: number; event_total: number }[] };
};
export type LeagueTable = {
  id: number;
  name: string;
  /** the gameweek the league counts from */
  start: number;
  /** the league has more teams than this first page of fifty */
  more: boolean;
  rows: { id: number; team: string; manager: string; rank: number; lastRank: number; total: number; week: number }[];
};
export const leagueTable = (id: number, phase = 1) =>
  cached<LeagueTable>(`league:${id}:${phase}`, 60, async () => {
    const s = await get<RawStandings>(`/leagues-classic/${id}/standings/?page_standings=1${phase === 1 ? "" : `&phase=${phase}`}`);
    return {
      id: s.league.id,
      name: s.league.name,
      start: s.league.start_event,
      more: s.standings.has_next,
      rows: s.standings.results.map((r) => ({
        id: r.entry,
        team: r.entry_name,
        manager: r.player_name,
        rank: r.rank,
        lastRank: r.last_rank,
        total: r.total,
        week: r.event_total,
      })),
    };
  });

/** A small, shared slice of the official worldwide standings. Discard identities other than the pick lookup key. */
export const overallPage = (league: number, page: number) =>
  cached(`world:${league}:${page}`, 120, async () => {
    const { standings } = await get<RawStandings>(`/leagues-classic/${league}/standings/?page_standings=${page}`);
    return standings.results.map(({ entry, total }) => ({ entry, total }));
  });
