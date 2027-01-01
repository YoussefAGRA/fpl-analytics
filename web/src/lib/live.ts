// Live gameweek scoring (lot 8): provisional bonus from the bonus points system, projected automatic
// substitutions, captaincy and chips. Pure functions over the shapes of the public FPL API, shared by the live
// route and the mini-leagues (lib/league.ts), and tested in tests/live-logic.spec.ts. No framework imports here.

import type { EntryHistory } from "./fpl";
import type { EntryHistoryRow, OfficialRanks } from "./types";

export type Pos = "GKP" | "DEF" | "MID" | "FWD";
export const POS_OF_TYPE: Record<number, Pos> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };

export type BpsRow = { value: number; element: number };
export type FplFixture = {
  id: number;
  event: number | null;
  kickoff_time: string | null;
  team_h: number;
  team_a: number;
  team_h_difficulty?: number | null;
  team_a_difficulty?: number | null;
  team_h_score: number | null;
  team_a_score: number | null;
  started: boolean | null;
  finished: boolean;
  finished_provisional: boolean;
  minutes: number;
  stats: { identifier: string; h: BpsRow[]; a: BpsRow[] }[];
};
export type FplLiveElement = {
  id: number;
  stats: { minutes: number; total_points: number; bonus: number; [k: string]: unknown };
  explain: { fixture: number; stats: { identifier: string; points: number; value: number }[] }[];
};
export type FplPick = { element: number; position: number; multiplier: number; is_captain: boolean; is_vice_captain: boolean };
export type Lines = Record<Pos, { min: number; max: number }>;

export type MatchState = "done" | "live" | "upcoming";
/** a player's gameweek: every match of his team finished, one being played, one still to come, or no match at all */
export type PlayerState = MatchState | "blank";

/** A match counts as done once FPL marks it provisionally finished; bonus may still be confirmed later. */
export function matchState(f: Pick<FplFixture, "started" | "finished" | "finished_provisional">): MatchState {
  if (f.finished || f.finished_provisional) return "done";
  return f.started ? "live" : "upcoming";
}

/** FPL's bonus from one match's BPS: 3, 2 and 1 for the top three; tied players share the higher award and the
 * next award is skipped (two tied first: 3, 3, then 1; two tied second: 3, 2, 2, nobody gets 1). */
export function bonusFromBps(rows: BpsRow[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of rows) {
    const rank = 1 + rows.filter((o) => o.value > r.value).length;
    const pts = rank === 1 ? 3 : rank === 2 ? 2 : rank === 3 ? 1 : 0;
    if (pts > 0) out.set(r.element, (out.get(r.element) ?? 0) + pts);
  }
  return out;
}

/** The matches whose bonus is already in FPL's points. Read from the points themselves, not from the fixtures: the
 * two answers are fetched apart, and around the moment FPL adds the bonus (during the match, lot 8) one can be
 * older than the other, which would count the bonus twice or not at all. */
export function bonusAwarded(live: Iterable<Pick<FplLiveElement, "explain">>): Set<number> {
  const out = new Set<number>();
  for (const e of live) for (const x of e.explain) if (x.stats.some((s) => s.identifier === "bonus" && s.points > 0)) out.add(x.fixture);
  return out;
}

// https://fantasy.premierleague.com/help/new — the opening BPS totals are often tied across both XIs.
const BONUS_START_MINUTE = 20;

/** Bonus not yet in FPL's points, match by match: matches under way, or finished before FPL adds the bonus. Once
 * FPL adds it (`awarded`), it is part of the player's total_points and nothing is added here. */
export function bonusByMatch(fixtures: FplFixture[], awarded: Set<number>): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  for (const f of fixtures) {
    const state = matchState(f);
    if (state === "upcoming" || awarded.has(f.id)) continue;
    if (state === "live" && !(f.minutes >= BONUS_START_MINUTE)) continue;
    const bps = f.stats.find((s) => s.identifier === "bps");
    if (bps) out.set(f.id, bonusFromBps([...bps.h, ...bps.a]));
  }
  return out;
}

/** The same, summed over a player's matches (two in a double gameweek). */
export function provisionalBonus(fixtures: FplFixture[], awarded: Set<number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const match of bonusByMatch(fixtures, awarded).values()) for (const [el, pts] of match) out.set(el, (out.get(el) ?? 0) + pts);
  return out;
}

/** A player's state over his team's matches this gameweek (two in a double gameweek). */
export function playerState(teamFixtures: FplFixture[]): PlayerState {
  if (teamFixtures.length === 0) return "blank";
  const states = teamFixtures.map(matchState);
  if (states.includes("live")) return "live";
  if (states.includes("upcoming")) return "upcoming";
  return "done";
}

/** Keep the player's current appearance separate from the fixture clock and GW total. */
export type Appearance = { minutes: number; active: boolean };

export function appearance(fixtures: FplFixture[], player?: FplLiveElement): Appearance | undefined {
  const live = fixtures.find((f) => matchState(f) === "live");
  if (!live) return;
  const events = player?.explain.find((e) => e.fixture === live.id)?.stats;
  const single = fixtures.length === 1;
  // In a double, the gameweek total can belong entirely to the first match.
  const minutes = single ? player?.stats.minutes ?? 0 : events?.find((s) => s.identifier === "minutes")?.value ?? 0;
  const sentOff = events?.some((s) => s.identifier === "red_cards" && s.value > 0)
    || (single && Number(player?.stats.red_cards) > 0);
  // A substitute's minutes start from zero. A starter's count can trail the match
  // feed by a couple of minutes. Never extrapolate any player's minutes.
  const cameOn = single && player?.stats.starts === 0;
  return { minutes, active: minutes > 0 && !sentOff && (cameOn || live.minutes <= minutes + 2) };
}

type DefconProgress = { count: number; target: number; reward: number };

/** Progress is per fixture. Never pool defensive actions across a double gameweek. */
export function liveDefcon(
  fixtures: FplFixture[], player: FplLiveElement | undefined, pos: Pos, rules: Record<string, unknown>,
): DefconProgress | undefined {
  const match = fixtures.find(f => matchState(f) === "live");
  if (match && player) return matchDefcon(match, fixtures.length === 1, player, pos, rules);
}

function matchDefcon(match: FplFixture, single: boolean, player: FplLiveElement, pos: Pos, rules: Record<string, unknown>) {
  if (pos === "GKP") return;
  const target = (rules.defcon_threshold as Record<Pos, number> | undefined)?.[pos];
  const reward = (rules.defcon as Record<Pos, number> | undefined)?.[pos];
  if (!target || !reward) return;

  const stat = "defensive_contribution";
  const fixtureStat = match.stats.find(s => s.identifier === stat);
  const perMatch = fixtureStat && [...fixtureStat.h, ...fixtureStat.a].find(r => r.element === player.id)?.value;
  const explained = player.explain.find(e => e.fixture === match.id)?.stats.find(s => s.identifier === stat)?.value;
  // The fixture feed can already have actions while the GW feed still reports
  // zero. Fixture lists omit zeroes, and "explain" often omits unscored stats.
  const total = single ? player.stats[stat] : undefined;
  const count = perMatch ?? (typeof total === "number" ? total : undefined) ?? explained ?? (fixtureStat ? 0 : undefined);
  if (count == null || !Number.isInteger(count) || count < 0) return;
  return { count, target, reward };
}

/** Use the final fixture count even when FPL awarded no points. In a double,
 * include only matches the player actually appeared in. */
export function finalDefcon(
  fixtures: FplFixture[], player: FplLiveElement | undefined, pos: Pos, rules: Record<string, unknown>,
) {
  if (!player || pos === "GKP") return [];
  const single = fixtures.length === 1;
  return fixtures.flatMap(match => {
    if (matchState(match) !== "done") return [];
    const result = matchDefcon(match, single, player, pos, rules);
    if (!result) return [];
    const stats = player.explain.find(e => e.fixture === match.id)?.stats;
    const minutes = single ? player.stats.minutes : stats?.find(s => s.identifier === "minutes")?.value;
    if (!minutes && !result.count) return [];
    const points = stats?.find(s => s.identifier === "defensive_contribution")?.points ?? 0;
    return [{ fixture: match.id, count: result.count, target: result.target, points }];
  });
}

export type PlayerLive = { id: number; pos: Pos; minutes: number; points: number; state: PlayerState; appearance?: Appearance };

/** Certain not to play: every match of his team is over (or he has none) and he has not played a minute. */
export const isOut = (p: PlayerLive | undefined) => !p || (p.minutes === 0 && (p.state === "done" || p.state === "blank"));
const hasPlayed = (p: PlayerLive | undefined) => (p?.minutes ?? 0) > 0;

function validLineup(ids: number[], players: Map<number, PlayerLive>, lines: Lines): boolean {
  const n: Record<Pos, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const id of ids) {
    const p = players.get(id);
    if (p) n[p.pos] += 1;
  }
  return (Object.keys(n) as Pos[]).every((k) => n[k] >= lines[k].min && n[k] <= lines[k].max);
}

export type TeamLive = {
  /** the players whose points count, in team-sheet order, after the projected substitutions */
  counting: number[];
  /** the players left on the bench, in bench order */
  bench: number[];
  subs: { out: number; in: number }[];
  /** a substitution still depends on a bench player who has not played yet but still can */
  pending: boolean;
  captain: number | null;
  multiplier: Map<number, number>;
  points: number;
  benchPoints: number;
  counts: { done: number; live: number; upcoming: number };
};

/**
 * The gameweek as it stands, with FPL's end-of-week rules applied early where the outcome is already certain:
 * - a starter certain not to play is replaced by the first bench player, in bench order, who has played and keeps
 *   a valid formation (the goalkeeper only by the bench goalkeeper);
 * - a bench player who may still play holds the queue: the substitution waits (`pending`);
 * - a captain certain not to play passes the armband to the vice-captain, unless he is certain not to play too;
 * - Bench Boost counts all fifteen, without substitutions; Triple Captain triples the captain.
 */
export function scoreTeam(picks: FplPick[], chip: string | null, players: Map<number, PlayerLive>, lines: Lines, xiSize = 11): TeamLive {
  const sheet = picks.toSorted((a, b) => a.position - b.position);
  let xi = sheet.filter((p) => p.position <= xiSize).map((p) => p.element);
  const reserves = sheet.filter((p) => p.position > xiSize).map((p) => p.element);
  const subs: { out: number; in: number }[] = [];
  let pending = false;

  if (chip !== "bboost") {
    const used = new Set<number>();
    let outfieldHeld = false;
    for (const starter of [...xi]) {
      const sp = players.get(starter);
      if (!isOut(sp)) continue;
      const keeper = sp?.pos === "GKP";
      if (!keeper && outfieldHeld) continue;
      for (const cand of reserves) {
        const cp = players.get(cand);
        if (used.has(cand) || !cp || (cp.pos === "GKP") !== keeper) continue;
        if (hasPlayed(cp)) {
          const next = xi.map((e) => (e === starter ? cand : e));
          if (!validLineup(next, players, lines)) continue;
          xi = next;
          used.add(cand);
          subs.push({ out: starter, in: cand });
          break;
        }
        if (isOut(cp)) continue;
        // this bench player may still come on: until he has, nobody behind him can be sent on
        pending = true;
        if (!keeper) outfieldHeld = true;
        break;
      }
    }
  }

  const counting = chip === "bboost" ? sheet.map((p) => p.element) : xi;
  const bench = chip === "bboost" ? [] : reserves.filter((e) => !xi.includes(e));
  const capMult = chip === "3xc" ? 3 : 2;
  const cap = sheet.find((p) => p.is_captain)?.element ?? null;
  const vice = sheet.find((p) => p.is_vice_captain)?.element ?? null;
  let captain: number | null = cap;
  if (cap != null && (isOut(players.get(cap)) || !counting.includes(cap))) {
    captain = vice != null && counting.includes(vice) && !isOut(players.get(vice)) ? vice : null;
  }

  const multiplier = new Map<number, number>();
  let points = 0;
  const counts = { done: 0, live: 0, upcoming: 0 };
  for (const id of counting) {
    const m = id === captain ? capMult : 1;
    multiplier.set(id, m);
    const p = players.get(id);
    points += (p?.points ?? 0) * m;
    const s = p?.state ?? "blank";
    if (s === "live" && p?.appearance && !p.appearance.active) {
      counts[p.appearance.minutes ? "done" : "upcoming"] += 1;
    } else {
      counts[s === "blank" ? "done" : s] += 1;
    }
  }
  for (const id of bench) multiplier.set(id, 0);
  const benchPoints = bench.reduce((t, id) => t + (players.get(id)?.points ?? 0), 0);
  return { counting, bench, subs, pending, captain, multiplier, points, benchPoints, counts };
}

/** The season total as it stands. FPL's total already holds FPL's own figure for this week (its week is gross, its
 * total net of any hit), so that week is swapped for ours. */
export const liveTotal = (fplTotal: number, fplWeek: number, ourWeek: number) => fplTotal - fplWeek + ourWeek;

/** Use the event-specific picks row, never the undated event score in the
 * entry summary or the standings. Both can still show the last GW at rollover.
 * Before the first points update, picks carry the closed total before hits.
 * Published totals already include the hit, even for a ranked zero score. */
export function seasonTotal(eh: EntryHistory, points: number, previous?: number) {
  const hit = eh.event_transfers_cost ?? 0;
  if (previous != null) return previous + points - hit;
  if (eh.rank == null && eh.points === 0) return eh.total_points + points - hit;
  return liveTotal(eh.total_points, eh.points, points);
}

// ------------------------------------------------------------------ what the live route sends to the browser

export type LiveMatch = {
  id: number;
  /** club codes, as in the snapshots */
  home: number;
  away: number;
  homeDifficulty?: number | null;
  awayDifficulty?: number | null;
  kickoff: string | null;
  state: MatchState;
  minutes: number;
  score: [number, number] | null;
};

export type LivePlayer = {
  id: number;
  name: string;
  pos: Pos;
  team: number;
  photo: string;
  /** 1 to 11 the starting XI as picked, 12 to 15 the bench in order */
  position: number;
  counting: boolean;
  mult: number;
  captain: boolean;
  vice: boolean;
  /** this week's points before the multiplier, provisional bonus included */
  points: number;
  bonus: number;
  minutes: number;
  state: PlayerState;
  appearance?: Appearance;
  sub: "in" | "out" | null;
  defcon?: DefconProgress;
  finalDefcon?: { fixture: number; count: number; target: number; points: number; opponent?: string }[];
  /** FPL's own breakdown, summed over the player's matches: one row per scoring statistic */
  breakdown: { stat: string; value: number; points: number }[];
  matches: number[];
};

export type SeasonWeek = Pick<EntryHistoryRow, "gw" | "rank" | "gw_rank" | "points" | "transfers" | "cost" | "chip">;
export type TransferPlayer = { name: string; photo: string; points: number | null };
export type TransferPair = { out: TransferPlayer; in: TransferPlayer };

// FPL excludes Wildcard and Free Hit moves from the chargeable transfer count.
export function unlimitedTransfers(chip: SeasonWeek["chip"]) {
  return chip === "wildcard" || chip === "freehit";
}

export function transferDifference(pairs: TransferPair[], cost: number) {
  let difference = -cost;
  for (const pair of pairs) {
    if (pair.in.points == null || pair.out.points == null) return null;
    difference += pair.in.points - pair.out.points;
  }
  return difference;
}

export type LiveView = OfficialRanks & {
  transfers: number;
  history: SeasonWeek[] | null;
  leaguesUnavailable?: boolean;
  leagues: { id: number; name: string }[];
  gw: number;
  id: number;
  team: string;
  manager: string;
  chip: string | null;
  hits: number;
  /** the week's points before the hit, then after it */
  points: number;
  net: number;
  benchPoints: number;
  total: number;
  counts: { done: number; live: number; upcoming: number };
  pending: boolean;
  players: LivePlayer[];
  matches: LiveMatch[];
  anyLive: boolean;
  nextKickoff: string | null;
  finished: boolean;
  updated: string;
};
