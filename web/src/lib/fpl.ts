import "server-only";
import type { FplFixture, FplLiveElement, FplPick } from "./live";

// Read-through cache for the public FPL API (lot 8). Live views poll every minute: each server instance asks FPL at
// most once per key and time-to-live, and concurrent requests share one call. Nothing is written anywhere.
const FPL = "https://fantasy.premierleague.com/api";
const HEADERS = { "User-Agent": "FPL Edge (live scores)", Accept: "application/json" };
const memo = new Map<string, { until: number; value: Promise<unknown> }>();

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

export function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = memo.get(key);
  if (hit && hit.until > now) return hit.value as Promise<T>;
  if (memo.size > 2000) for (const [k, v] of memo) if (v.until <= now) memo.delete(k);
  const value = load();
  memo.set(key, { until: now + ttlSeconds * 1000, value });
  value.catch(() => memo.delete(key)); // a failed call is not remembered
  return value;
}

export type Boot = {
  /** the gameweek being played or last played; null before the season starts */
  gw: number | null;
  elements: Map<number, { id: number; code: number; name: string; type: number; team: number }>;
  teams: Map<number, { id: number; code: number; short: string; name: string }>;
};

type RawBoot = {
  events: { id: number; is_current: boolean }[];
  elements: { id: number; code: number; web_name: string; element_type: number; team: number }[];
  teams: { id: number; code: number; short_name: string; name: string }[];
};

/** bootstrap-static is 1.8 MB: only the few fields the live views need are kept, for five minutes */
export const bootstrap = () =>
  cached<Boot>("bootstrap", 300, async () => {
    const b = await get<RawBoot>("/bootstrap-static/");
    return {
      gw: b.events.find((e) => e.is_current)?.id ?? null,
      elements: new Map(b.elements.map((e) => [e.id, { id: e.id, code: e.code, name: e.web_name, type: e.element_type, team: e.team }])),
      teams: new Map(b.teams.map((t) => [t.id, { id: t.id, code: t.code, short: t.short_name, name: t.name }])),
    };
  });

export const gwFixtures = (gw: number) => cached(`fixtures:${gw}`, 30, () => get<FplFixture[]>(`/fixtures/?event=${gw}`));

export const gwLive = (gw: number) =>
  cached(`live:${gw}`, 30, async () => {
    const r = await get<{ elements: FplLiveElement[] }>(`/event/${gw}/live/`);
    return new Map(r.elements.map((e) => [e.id, e]));
  });

export type EntryHistory = { event: number; points: number; total_points: number; rank: number | null; overall_rank: number | null; event_transfers_cost: number; points_on_bench: number };
export type EntryPicks = { active_chip: string | null; picks: FplPick[]; entry_history: EntryHistory };

/** a team's picks do not change once the deadline has passed: five minutes is plenty */
export const entryPicks = (id: number, gw: number) => cached(`picks:${id}:${gw}`, 300, () => get<EntryPicks>(`/entry/${id}/event/${gw}/picks/`));

export type Entry = { id: number; name: string; player_first_name: string; player_last_name: string };
export const entry = (id: number) => cached(`entry:${id}`, 600, () => get<Entry>(`/entry/${id}/`));
