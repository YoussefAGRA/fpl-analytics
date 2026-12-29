import type { EntryData, PlayerRow, SquadRules } from "./types";

export type PickInfo = Pick<PlayerRow, "id" | "name" | "team" | "price" | "pos" | "xp" | "status"> & { photo: string | null };
export type Market = Record<number, PickInfo>;
export type Calendar = {
  season: string;
  weeks: number[];
  deadlines: Record<string, string>;
  rules: SquadRules;
  fixtures: Record<number, Record<number, string>>;
  players: Market;
};

// Slots stay with the position when players change. A lineup edit in a later
// week can therefore survive an earlier transfer without resurrecting a sale.
export type Lineup = { order: number[]; captain: number; vice: number };
export type Edit = { buys?: Record<number, number>; lineup?: Lineup; chip?: string };
export type Draft = { edits: Record<number, Edit>; cash?: number; ft?: number; sales?: Record<number, number> };
export type Week = Lineup & {
  gw: number; index: number; ids: number[]; start: number[]; soldFor: number[];
  ft: number; hits: number; bank: number; moves: number[]; chip?: string; score: number; value: number;
};
export const chipNames: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
export const cost = (price: number) => Math.round(price * 10);
export const money = (tenths: number) => "£" + (tenths / 10).toFixed(1) + "m";
export const unlimited = (chip?: string) => chip === "wildcard" || chip === "freehit";
export function nextFree(ft: number, moves: number, chip?: string, limit = 5) {
  return unlimited(chip) ? ft : Math.min(limit, Math.max(0, ft - moves) + 1);
}

export function formation(order: number[], ids: number[], cal: Calendar) {
  const { rules, players } = cal;
  const xi = order.slice(0, rules.xi);
  return order.length === 15 && new Set(order).size === 15 && order.every(s => Number.isInteger(s) && ids[s] != null)
    && players[ids[order[11]]]?.pos === "GKP"
    && Object.entries(rules.positions).every(([pos, line]) => {
      const count = xi.filter(s => players[ids[s]].pos === pos).length;
      return count >= line.min && count <= line.max;
    });
}

export function swap(w: Week, from: number, to: number, cal: Calendar): Lineup | null {
  const a = w.order.indexOf(from), b = w.order.indexOf(to);
  if (a < 0 || b < 0 || a === b || (a < 11 && b < 11)) return null;
  const order = w.order.slice();
  [order[a], order[b]] = [to, from];
  if (!formation(order, w.ids, cal)) return null;
  const keepBand = (s: number) => order[w.order.indexOf(s)];
  return { order, captain: keepBand(w.captain), vice: keepBand(w.vice) };
}

export function bestXI(w: Week, cal: Calendar): Lineup {
  const player = (s: number) => cal.players[w.ids[s]];
  const xp = (s: number) => player(s).xp[w.index] ?? 0;
  const sorted = w.order.toSorted((a, b) => xp(b) - xp(a));
  const xi = Object.entries(cal.rules.positions).flatMap(([pos, r]) => sorted.filter(s => player(s).pos === pos).slice(0, r.min));
  for (const s of sorted) {
    const pos = player(s).pos;
    if (xi.length === 11) break;
    if (!xi.includes(s) && xi.filter(i => player(i).pos === pos).length < cal.rules.positions[pos].max) xi.push(s);
  }
  const bench = sorted.filter(s => !xi.includes(s)).sort((a,b) => Number(player(b).pos === "GKP") - Number(player(a).pos === "GKP"));
  const [captain, vice] = sorted.filter(s => xi.includes(s));
  return { order: [...xi, ...bench], captain, vice };
}

export function chipBlock(name: string, gw: number, e: EntryData, cal: Calendar, draft: Draft) {
  const window = cal.rules.chips.find(c => c.name === name && c.start <= gw && gw <= c.stop);
  if (!window) return "Unavailable";
  const played = [...e.chips_used, ...Object.entries(draft.edits).filter(([week]) => Number(week) !== gw).map(([week, edit]) => ({ event: Number(week), name: edit.chip }))];
  const used = played.find(c => c.name === name && c.event >= window.start && c.event <= window.stop);
  if (used) return "Used GW" + used.event;
  if (name === "freehit" && played.some(c => c.name === name && Math.abs(c.event - gw) === 1)) return "No consecutive Free Hits";
  return "";
}

export function schedule(e: EntryData, cal: Calendar, draft: Draft, first: number): Week[] {
  const { players, rules } = cal;
  const base = e.picks?.order ?? e.squad;
  let ids = base.slice();
  let bank = draft.cash ?? cost(e.bank), ft = draft.ft ?? e.ft;
  // Saved overrides must never let a falling player sell above market.
  let sale = ids.map(id => Math.min(cost(players[id].price), draft.sales?.[id] ?? cost(e.sell[id] ?? players[id].price)));
  let lineup: Lineup = { order: ids.map((_, i) => i), captain: ids.indexOf(e.picks?.captain ?? -1), vice: ids.indexOf(e.picks?.vice ?? -1) };
  if (lineup.captain < 0 || lineup.captain > 10) lineup.captain = 0;
  if (lineup.vice < 0 || lineup.vice > 10 || lineup.vice === lineup.captain) lineup.vice = lineup.captain === 1 ? 0 : 1;
  if (!Number.isInteger(bank) || bank < 0 || !Number.isInteger(ft) || ft < 0 || ft > rules.max_extra_ft + 1) throw Error("Check your bank and free transfers.");
  const result: Week[] = [];
  for (const [index, gw] of cal.weeks.entries()) {
    if (gw < first) continue;
    const { chip, buys = {}, lineup: chosen } = draft.edits[gw] ?? {};
    const fail = (message: string) => { throw Error(`GW${gw} · ${message}`); };
    const blocked = chip && chipBlock(chip, gw, e, cal, draft);
    if (blocked) fail(blocked);
    const next = ids.map((id, slot) => buys[slot] ?? id);
    const moves = ids.map((_, s) => s).filter(s => next[s] !== ids[s]);
    if (new Set(next).size !== 15) fail("A player can only appear once.");
    const soldFor = [...sale];
    let cash = bank;
    for (const s of moves) {
      const p = players[next[s]];
      if (!p || p.pos !== players[ids[s]].pos || ids.includes(next[s])) fail("Check the replacement in your later plan.");
      cash += sale[s] - cost(p.price);
      soldFor[s] = cost(p.price);
    }
    if (cash < 0) fail(`You need ${money(-cash)} more.`);
    if (moves.length && next.some(id => next.filter(x => players[x].team === players[id].team).length > rules.club_limit))
      fail(`Maximum ${rules.club_limit} players per club.`);
    const line = chosen ?? lineup;
    if (!formation(line.order, next, cal) || line.captain === line.vice ||
        ![line.captain, line.vice].every(s => line.order.slice(0,11).includes(s))) fail("Check the formation and captains.");
    const hits = unlimited(chip) ? 0 : 4 * Math.max(0, moves.length - ft);
    const xp = (s: number) => players[next[s]].xp[index] ?? 0;
    const score = line.order.slice(0, chip === "bboost" ? 15 : 11).reduce((sum,s) => sum + xp(s), 0)
      + xp(line.captain) * (chip === "3xc" ? 2 : 1) - hits;
    result.push({ ...line, gw, index, ids: next, start: ids, soldFor: sale, ft, hits, moves, bank: cash, chip, score,
      value: soldFor.reduce((a,b) => a+b, 0) });
    ft = nextFree(ft, moves.length, chip, rules.max_extra_ft + 1);
    if (chip !== "freehit") { bank = cash; ids = next; sale = soldFor; lineup = line; }
  }
  return result;
}

// At a deadline, retain future instructions only if the real 15 match the
// expected permanent squad. Re-key every instruction to FPL's new pick order.
export function resume(carry: { ids: number[]; edits: Draft["edits"]; lineup: Lineup }, base: number[], first: number): Draft | null {
  const slots = carry.ids.map(id => base.indexOf(id));
  if (slots.length !== 15 || slots.includes(-1)) return null;
  const edits: Draft["edits"] = {};
  for (const [key, edit] of Object.entries({ ...carry.edits, [first]: { ...carry.edits[first], lineup: carry.lineup } })) {
    if (Number(key) < first) continue;
    const l = edit.lineup;
    edits[Number(key)] = {
      chip: edit.chip,
      buys: Object.fromEntries(Object.entries(edit.buys ?? {}).map(([slot,id]) => [slots[Number(slot)],id])),
      lineup: l && { order: l.order.map(s => slots[s]), captain: slots[l.captain], vice: slots[l.vice] },
    };
  }
  return { edits };
}
