import { readFileSync } from "node:fs";
import path from "node:path";
import type { CaptainData, EntryData, Fixture, Meta, PlayerRow } from "../src/lib/types";

// A made-up FPL team built from the snapshot under test, as /api/entry/[id] would return it: nothing leaves the test.

const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(process.env.FPL_EDGE_DATA_DIR ?? path.join(__dirname, "..", "data"), file), "utf8")) as T;
export const captainSnapshot = () => read<CaptainData>("captain.json");
export const fixtureSnapshot = () => read<Fixture[]>("fixtures.json");
export const snapshot = () => read<Meta>("meta.json");

const NEED = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
type Profile = { hist?: number[]; projection: { gw: number; fixtures: { opp: number; home: boolean }[]; avail: number | null; p_play: number; p60: number; p10: number; p25: number; p50: number; p75: number; p90: number; p10plus: number; pblank: number }[] };

export function makeEntry(id: number, team: string): EntryData {
  const meta = snapshot();
  const left: Record<string, number> = { ...NEED };
  const clubs = new Map<number, number>();
  const picked: PlayerRow[] = [];
  for (const p of read<PlayerRow[]>("players.json").toSorted((a, b) => (b.xp6 ?? 0) - (a.xp6 ?? 0))) {
    if (!left[p.pos] || (clubs.get(p.team) ?? 0) >= 3) continue;
    left[p.pos] -= 1;
    clubs.set(p.team, (clubs.get(p.team) ?? 0) + 1);
    picked.push(p);
  }
  const by = (pos: string) => picked.filter((p) => p.pos === pos).map((p) => p.id);
  const [g, d, m, f] = [by("GKP"), by("DEF"), by("MID"), by("FWD")];
  const order = [g[0], ...d.slice(0, 4), ...m.slice(0, 4), ...f.slice(0, 2), g[1], d[4], m[4], f[2]];
  const weeks = [1, 2, 3].map((n) => meta.state.next - 4 + n).filter((gw) => gw > 0);
  return {
    id, team, manager: "Test Manager", gw: meta.state.next, picks_event: meta.state.next - 1, squad: order, unknown: [], bank: 0.8, ft: 2,
    sell: Object.fromEntries(picked.map((p) => [p.id, p.price])),
    chips_available: ["wildcard", "bboost"], chips_left: [{ name: "wildcard", start: 1, stop: meta.state.n_events }], chips_used: [],
    people: Object.fromEntries(picked.map((p) => [p.id, { name: p.name, team: p.team, pos: p.pos, price: p.price, photo: p.photo, xp: p.xp ?? [] }])),
    summary: { points: 959, rank: 1234567, rankGw: weeks.at(-1) ?? null, gwRank: 234567, rankCheckedAt: "2026-12-21T20:00:00Z", value: 103.3 },
    history: weeks.map((gw, i) => ({ gw, points: 50 + i, total: 900 + 50 * i, rank: 1500000 - i, gw_rank: 2000000, value: 103, bank: 0.8, transfers: 1, cost: 0, bench: 4, chip: null })),
    picks: { gw: meta.state.next - 1, order, captain: order[5], vice: order[6], chip: null },
    detail: Object.fromEntries(
      order.map((el) => {
        const prof = read<Profile>(`players/${el}.json`);
        return [el, { hist: prof.hist ?? [], weeks: prof.projection.map((w) => ({ gw: w.gw, fixtures: w.fixtures, avail: w.avail, p_play: w.p_play, p60: w.p60, q: [w.p10, w.p25, w.p50, w.p75, w.p90], p10plus: w.p10plus, pblank: w.pblank })) }];
      }),
    ) as EntryData["detail"],
  };
}
