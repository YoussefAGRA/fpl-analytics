// Squad arithmetic for the "My team" page (lot 4). Pure functions, run in the browser on the published snapshot:
// nothing here calls a server. Kept free of imports so it can be tested on its own.

export type Pos = "GKP" | "DEF" | "MID" | "FWD";
export const POSITIONS: Pos[] = ["GKP", "DEF", "MID", "FWD"];

/** one player as the page sends it to the browser: enough to pick a team, swap and compare */
export type Lite = {
  id: number;
  name: string;
  team: number;
  pos: Pos;
  price: number;
  /** projected points for each gameweek of the horizon */
  xp: number[];
  status: string;
  chance: number | null;
  news: string;
  start: number | null;
  p60: number | null;
  own: number;
  form: number;
  pts: number;
  photo: string | null;
};

/** how many of each position may start (FPL: one goalkeeper, 3-5 defenders, 2-5 midfielders, 1-3 forwards) */
export type Lines = Record<Pos, { min: number; max: number }>;

/** a club's fixtures in one gameweek, with the difficulty ratings of the fixture board (1 easy to 5 hard) */
export type FixtureLite = { opp: number; home: boolean; att: number; def: number };
export type Fixtures = Record<number, Record<number, FixtureLite[]>>;

export type Lineup = { xi: Lite[]; bench: Lite[]; captain: Lite | null; vice: Lite | null; points: number };

const byXp = (w: number) => (a: Lite, b: Lite) => (b.xp[w] ?? 0) - (a.xp[w] ?? 0) || b.price - a.price || a.id - b.id;

/**
 * The best starting XI from a squad for gameweek index `w`, with the captain's points doubled.
 * Within a position the best players always start, so only the number per position matters: take each position's
 * minimum, then the best of the rest while a position has room. Each extra player of a position is worth no more
 * than the one before, so this greedy choice is optimal.
 * Bench: the spare goalkeeper first (FPL only swaps him for the goalkeeper), then outfield players by projection.
 */
export function bestXI(squad: Lite[], w: number, lines: Lines, size = 11): Lineup {
  const sorted = [...squad].sort(byXp(w));
  const xi: Lite[] = [];
  const count: Record<Pos, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const pos of POSITIONS) {
    for (const p of sorted.filter((q) => q.pos === pos).slice(0, lines[pos].min)) {
      xi.push(p);
      count[pos] += 1;
    }
  }
  for (const p of sorted) {
    if (xi.length >= size) break;
    if (xi.includes(p) || count[p.pos] >= lines[p.pos].max) continue;
    xi.push(p);
    count[p.pos] += 1;
  }
  const bench = [...sorted.filter((p) => !xi.includes(p) && p.pos === "GKP"), ...sorted.filter((p) => !xi.includes(p) && p.pos !== "GKP")];
  const ranked = [...xi].sort(byXp(w));
  const captain = ranked[0] ?? null;
  const vice = ranked[1] ?? null;
  const points = xi.reduce((s, p) => s + (p.xp[w] ?? 0), 0) + (captain?.xp[w] ?? 0);
  xi.sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || byXp(w)(a, b));
  return { xi, bench, captain, vice, points };
}

/** points of a given XI and captain in gameweek index `w` (the captain counts twice) */
export function lineupPoints(xi: Lite[], captain: Lite | null, w: number) {
  return xi.reduce((s, p) => s + (p.xp[w] ?? 0), 0) + (captain && xi.includes(captain) ? (captain.xp[w] ?? 0) : 0);
}

/** projected points over every gameweek of the horizon, picking the best XI and captain each week, no transfers */
export function horizonPoints(squad: Lite[], weeks: number, lines: Lines) {
  let total = 0;
  for (let w = 0; w < weeks; w++) total += bestXI(squad, w, lines).points;
  return total;
}

export type Swap = { out: number; in: number };

/** FPL keeps a seller's price, not the market price, for players bought cheaper: `sell` holds those prices */
export function budgetAfter(bank: number, swaps: Swap[], byId: Map<number, Lite>, sell: Record<string, number>) {
  let left = bank;
  for (const s of swaps) {
    left += sell[String(s.out)] ?? byId.get(s.out)?.price ?? 0;
    left -= byId.get(s.in)?.price ?? 0;
  }
  return Math.round(left * 10) / 10;
}

export function applySwaps(squad: number[], swaps: Swap[]) {
  let ids = [...squad];
  for (const s of swaps) ids = ids.map((i) => (i === s.out ? s.in : i));
  return ids;
}

/**
 * Players who could replace `out`: same position, not in the squad, affordable with the bank and his selling price,
 * and within the club limit once he has left.
 */
export function replacements(out: Lite, squad: Lite[], pool: Lite[], money: number, clubLimit: number) {
  const ids = new Set(squad.map((p) => p.id));
  const clubs = new Map<number, number>();
  for (const p of squad) if (p.id !== out.id) clubs.set(p.team, (clubs.get(p.team) ?? 0) + 1);
  return pool.filter((p) => p.pos === out.pos && !ids.has(p.id) && p.price <= money + 1e-9 && (clubs.get(p.team) ?? 0) < clubLimit);
}

export type Flag = { label: string; tone: "good" | "bad"; detail?: string };

const STATUS: Record<string, string> = { i: "Injured", d: "Doubtful", s: "Suspended", u: "Unavailable", n: "Not available" };

/**
 * Warnings and good news for one player over the horizon: availability, likely rotation, blanks and doubles, and the
 * difficulty of his club's next three gameweeks (attack ratings for midfielders and forwards, defence for the rest).
 */
export function flags(p: Lite, gws: number[], fixtures: Fixtures): Flag[] {
  const out: Flag[] = [];
  const club = fixtures[p.team] ?? {};
  if (p.status !== "a") {
    const name = STATUS[p.status] ?? "Unavailable";
    out.push({ label: p.status === "d" && p.chance != null ? `${name}, ${p.chance}%` : name, tone: "bad", detail: p.news || undefined });
  } else if (p.start != null && p.start < 0.6 && club[gws[0]]?.length !== 0) {
    out.push({ label: `Starts ${Math.round(p.start * 100)}%`, tone: "bad", detail: "Likely to be rotated or used from the bench." });
  }
  for (const g of gws) {
    // a week the snapshot does not cover is unknown, not a blank
    if (!(g in club)) continue;
    const n = club[g].length;
    if (n === 0) out.push({ label: `Blank GW${g}`, tone: "bad", detail: `${p.name}'s club has no match in gameweek ${g}.` });
    else if (n > 1) out.push({ label: `Double GW${g}`, tone: "good", detail: `${p.name}'s club plays ${n} matches in gameweek ${g}.` });
  }
  const ratings = gws
    .slice(0, 3)
    .flatMap((g) => club[g] ?? [])
    .map((f) => (p.pos === "MID" || p.pos === "FWD" ? f.att : f.def));
  if (ratings.length >= 3) {
    const mean = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    // only the clearest runs: about a quarter of clubs at either end
    if (mean >= 4) out.push({ label: "Hard fixtures", tone: "bad", detail: `Average difficulty ${mean.toFixed(1)} of 5 over the next three gameweeks.` });
    else if (mean <= 5 / 3 + 1e-9) out.push({ label: "Kind fixtures", tone: "good", detail: `Average difficulty ${mean.toFixed(1)} of 5 over the next three gameweeks.` });
  }
  return out;
}
