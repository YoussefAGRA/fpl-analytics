import { expect, test } from "@playwright/test";
import {
  appearance,
  bonusAwarded,
  bonusFromBps,
  liveTotal,
  liveDefcon,
  finalDefcon,
  seasonTotal,
  transferDifference,
  matchState,
  playerState,
  provisionalBonus,
  scoreTeam,
  type FplFixture,
  type FplPick,
  type Lines,
  type PlayerLive,
  type PlayerState,
  type Pos,
} from "../src/lib/live";

// Live scoring rules (lot 8), without a browser: run once, in the desktop project.
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "pure logic: one run is enough"));

const LINES: Lines = { GKP: { min: 1, max: 1 }, DEF: { min: 3, max: 5 }, MID: { min: 2, max: 5 }, FWD: { min: 1, max: 3 } };

function fixture(over: Partial<FplFixture> = {}): FplFixture {
  return { id: 1, event: 16, kickoff_time: null, team_h: 1, team_a: 2, team_h_score: 0, team_a_score: 0, started: true, finished: false,
    finished_provisional: false, minutes: 60, stats: [], ...over };
}
const bps = (rows: [number, number][]) => rows.map(([element, value]) => ({ element, value }));

test.describe("live defensive contributions", () => {
  const rules = { defcon: { DEF: 2, MID: 2, FWD: 2 }, defcon_threshold: { DEF: 10, MID: 12, FWD: 12 } };
  const player = (count?: number) => ({ id: 334, explain: [],
    stats: { minutes: 6, total_points: 1, bonus: 0, defensive_contribution: count } });
  const match = fixture({ stats: [{ identifier: "defensive_contribution", h: bps([[334, 2]]), a: bps([[239, 4]]) }] });

  test("GW19 fixture actions arrive before the gameweek feed or scoring breakdown", () => {
    expect(liveDefcon([match], player(0), "DEF", rules)).toEqual({ count: 2, target: 10, reward: 2 });
    expect(liveDefcon([match], { ...player(0), id: 239 }, "MID", rules)).toEqual({ count: 4, target: 12, reward: 2 });
    expect(liveDefcon([fixture()], player(13), "FWD", rules)?.count).toBe(13);
    expect(liveDefcon([fixture()], player(0), "DEF", rules)?.count).toBe(0);
    expect(liveDefcon([fixture()], player(), "DEF", rules)).toBeUndefined();
    expect(liveDefcon([fixture()], player(2), "GKP", rules)).toBeUndefined();
    expect(liveDefcon([fixture({ started: false })], player(2), "DEF", rules)).toBeUndefined();
  });

  test("full time keeps unscored counts, including zero, without inventing an appearance", () => {
    const done = fixture({ finished_provisional: true });
    expect(liveDefcon([done], player(9), "DEF", rules)).toBeUndefined();
    expect(finalDefcon([done], player(9), "DEF", rules)).toEqual([{ fixture: 1, count: 9, target: 10, points: 0 }]);
    expect(finalDefcon([done], player(0), "MID", rules)[0]).toMatchObject({ count: 0, target: 12 });
    expect(finalDefcon([done], player(), "DEF", rules)).toEqual([]);
    expect(finalDefcon([done], player(2), "GKP", rules)).toEqual([]);
    expect(finalDefcon([match], player(2), "DEF", rules)).toEqual([]);
    const unused = player(0);
    unused.stats.minutes = 0;
    expect(finalDefcon([done], unused, "DEF", rules)).toEqual([]);
  });

  test("completed double fixtures keep their own counts and only FPL-awarded points", () => {
    const first = { ...match, finished: true };
    const second = fixture({ id: 2, finished: true });
    const p = { ...player(15), explain: [{ fixture: 2, stats: [{ identifier: "defensive_contribution", value: 13, points: 2 }] }] };
    expect(finalDefcon([first, second], p, "DEF", rules)).toEqual([
      { fixture: 1, count: 2, target: 10, points: 0 }, { fixture: 2, count: 13, target: 10, points: 2 },
    ]);
  });

  test("the second match starts from zero and never inherits actions from the first", () => {
    const first = fixture({ id: 2, finished: true });
    expect(liveDefcon([first, match], player(14), "DEF", rules)?.count).toBe(2);
    expect(liveDefcon([first, match], { ...player(12), id: 99 }, "DEF", rules)?.count).toBe(0);
    expect(liveDefcon([first, fixture()], player(12), "DEF", rules)).toBeUndefined();
  });
});

test.describe("bonus", () => {
  test("FPL's tie rules", () => {
    const award = (rows: [number, number][]) => Object.fromEntries(bonusFromBps(bps(rows)));
    expect(award([[1, 40], [2, 30], [3, 20], [4, 10]])).toEqual({ 1: 3, 2: 2, 3: 1 });
    expect(award([[1, 40], [2, 40], [3, 20], [4, 10]])).toEqual({ 1: 3, 2: 3, 3: 1 });
    expect(award([[1, 40], [2, 40], [3, 40], [4, 10]])).toEqual({ 1: 3, 2: 3, 3: 3 });
    expect(award([[1, 40], [2, 30], [3, 30], [4, 10]])).toEqual({ 1: 3, 2: 2, 3: 2 });
    expect(award([[1, 40], [2, 30], [3, 20], [4, 20]])).toEqual({ 1: 3, 2: 2, 3: 1, 4: 1 });
  });

  test("a kickoff tie adds nothing before 20 minutes, including on the bench", () => {
    const rows = { identifier: "bps", h: bps([[10, 3], [11, 3]]), a: bps([[20, 3], [21, 3]]) };
    const at = (minutes: number) => fixture({ minutes, stats: [rows] });
    for (const minute of [0, 2, 19]) {
      const bonus = provisionalBonus([at(minute)], new Set());
      expect(bonus.size).toBe(0);
      expect(1 + (bonus.get(10) ?? 0)).toBe(1);
    }
    expect(provisionalBonus([at(20)], new Set()).get(10)).toBe(3);
    expect(provisionalBonus([at(20)], new Set([1])).size).toBe(0);
    // A second fixture just kicking off must not affect the bonus from the first.
    const first = fixture({ id: 2, finished_provisional: true, minutes: 0, stats: [rows] });
    expect(provisionalBonus([first, at(2)], new Set()).get(10)).toBe(3);
  });

  test("provisional only where FPL has not added it yet", () => {
    const rows = { identifier: "bps", h: bps([[10, 50], [11, 20]]), a: bps([[20, 35], [21, 5]]) };
    const live = fixture({ id: 1, stats: [rows] });
    const confirmed = fixture({ id: 2, finished: true, stats: [{ ...rows, h: bps([[30, 60]]), a: [] }] });
    const waiting = fixture({ id: 3, finished_provisional: true, stats: [{ identifier: "bonus", h: [], a: [] }, { identifier: "bps", h: bps([[10, 30]]), a: [] }] });
    const notStarted = fixture({ id: 4, started: false, minutes: 0, stats: [{ identifier: "bps", h: bps([[40, 99]]), a: [] }] });
    const got = provisionalBonus([live, confirmed, waiting, notStarted], new Set([2]));
    // player 10 plays twice (a double gameweek): 3 from the live match, 3 from the one waiting for its bonus
    expect(Object.fromEntries(got)).toEqual({ 10: 6, 20: 2, 11: 1 });
  });

  test("counted once when the fixtures and the points were read at different moments", () => {
    const el = (id: number, match: number, stats: [string, number][]) => ({ id, explain: [{ fixture: match, stats: stats.map(([identifier, points]) => ({ identifier, points, value: 1 })) }] });
    const rows = { identifier: "bps", h: bps([[10, 50]]), a: bps([[20, 35]]) };
    const older = fixture({ id: 1, stats: [{ identifier: "bonus", h: [], a: [] }, rows] });
    const newer = fixture({ id: 1, stats: [{ identifier: "bonus", h: bps([[10, 3]]), a: bps([[20, 2]]) }, rows] });
    const without = [el(10, 1, [["minutes", 1]]), el(20, 1, [["minutes", 1]])];
    const withBonus = [el(10, 1, [["minutes", 1], ["bonus", 3]]), el(20, 1, [["minutes", 1], ["bonus", 2]])];
    // points already hold the bonus, whatever the fixtures say: nothing to add
    expect(provisionalBonus([older], bonusAwarded(withBonus)).size).toBe(0);
    expect(provisionalBonus([newer], bonusAwarded(withBonus)).size).toBe(0);
    // points do not hold it yet, even if the fixtures already list it: still ours to add
    expect(Object.fromEntries(provisionalBonus([newer], bonusAwarded(without)))).toEqual({ 10: 3, 20: 2 });
  });
});

test("match and player states", () => {
  expect(matchState({ started: false, finished: false, finished_provisional: false })).toBe("upcoming");
  expect(matchState({ started: true, finished: false, finished_provisional: false })).toBe("live");
  expect(matchState({ started: true, finished: false, finished_provisional: true })).toBe("done");
  expect(playerState([])).toBe("blank");
  expect(playerState([fixture({ finished: true }), fixture({ started: false })])).toBe("upcoming");
  expect(playerState([fixture({ finished: true }), fixture()])).toBe("live");
  expect(playerState([fixture({ finished: true })])).toBe("done");
});

// A 4-4-2: 1 keeper, 2-5 defenders, 6-9 midfielders, 10-11 forwards; bench 12 keeper, 13 defender, 14 midfielder, 15 forward.
const SHEET: Pos[] = ["GKP", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD", "GKP", "DEF", "MID", "FWD"];
function team(over: Record<number, Partial<PlayerLive>> = {}, sheet = SHEET) {
  const players = new Map<number, PlayerLive>();
  sheet.forEach((pos, i) => {
    const id = i + 1;
    players.set(id, { id, pos, minutes: 90, points: 2, state: "done" as PlayerState, ...over[id] });
  });
  const picks: FplPick[] = sheet.map((_, i) => ({ element: i + 1, position: i + 1, multiplier: i < 11 ? 1 : 0, is_captain: i === 9, is_vice_captain: i === 5 }));
  return { players, picks };
}
const out = { minutes: 0, points: 0, state: "done" as PlayerState };
const toCome = { minutes: 0, points: 0, state: "upcoming" as PlayerState };

test.describe("automatic substitutions", () => {
  test("a starter who did not play makes way for the first bench player who did", () => {
    const { players, picks } = team({ 3: out });
    const r = scoreTeam(picks, null, players, LINES);
    expect(r.subs).toEqual([{ out: 3, in: 13 }]);
    expect(r.counting).toContain(13);
    expect(r.bench).toEqual([12, 14, 15]);
    expect(r.pending).toBe(false);
  });

  test("a bench player who may still play holds the queue", () => {
    const { players, picks } = team({ 3: out, 13: toCome });
    const r = scoreTeam(picks, null, players, LINES);
    expect(r.subs).toEqual([]);
    expect(r.pending).toBe(true);
    expect(r.counting).toContain(3);
  });

  test("a bench player who cannot play any more is passed over", () => {
    const { players, picks } = team({ 3: out, 13: out });
    expect(scoreTeam(picks, null, players, LINES).subs).toEqual([{ out: 3, in: 14 }]);
  });

  test("the formation stays valid", () => {
    // a 3-5-2 (bench: keeper, midfielder, defender, forward): a defender who did not play can only go for the defender
    const sheet: Pos[] = ["GKP", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "MID", "FWD", "FWD", "GKP", "MID", "DEF", "FWD"];
    const { players, picks } = team({ 2: out }, sheet);
    expect(scoreTeam(picks, null, players, LINES).subs).toEqual([{ out: 2, in: 14 }]);
  });

  test("keepers only swap with keepers", () => {
    const { players, picks } = team({ 1: out });
    expect(scoreTeam(picks, null, players, LINES).subs).toEqual([{ out: 1, in: 12 }]);
    const both = team({ 1: out, 12: out });
    expect(scoreTeam(both.picks, null, both.players, LINES).subs).toEqual([]);
  });

  test("Bench Boost counts all fifteen, without substitutions", () => {
    const { players, picks } = team({ 3: out });
    const r = scoreTeam(picks, "bboost", players, LINES);
    expect(r.counting).toHaveLength(15);
    expect(r.subs).toEqual([]);
    expect(r.points).toBe(14 * 2 + 2); // the captain's 2 points count twice
  });
});

test.describe("captaincy and points", () => {
  test("the captain's points count twice, three times with Triple Captain", () => {
    const { players, picks } = team({ 10: { points: 10 } });
    expect(scoreTeam(picks, null, players, LINES).points).toBe(10 * 2 + 10 * 2);
    expect(scoreTeam(picks, "3xc", players, LINES).points).toBe(10 * 3 + 10 * 2);
  });

  test("a captain who did not play passes the armband to the vice-captain", () => {
    const { players, picks } = team({ 10: out, 6: { points: 7 } });
    const r = scoreTeam(picks, null, players, LINES);
    expect(r.captain).toBe(6);
    expect(r.multiplier.get(6)).toBe(2);
    // the first bench player who played and keeps a valid formation comes on: the defender
    expect(r.subs).toEqual([{ out: 10, in: 13 }]);
  });

  test("a captain still to play keeps it; without captain nor vice, nobody doubles", () => {
    const later = team({ 10: toCome });
    expect(scoreTeam(later.picks, null, later.players, LINES).captain).toBe(10);
    const neither = team({ 10: out, 6: out, 14: out, 15: out });
    expect(scoreTeam(neither.picks, null, neither.players, LINES).captain).toBeNull();
  });

  test("players done, playing and still to play", () => {
    const { players, picks } = team({ 2: { state: "live", minutes: 30 }, 7: toCome, 8: { state: "blank", minutes: 0, points: 0 } });
    // 8 has no match: he goes off for the first bench outfielder, the defender (13)
    expect(scoreTeam(picks, null, players, LINES).counts).toEqual({ done: 9, live: 1, upcoming: 1 });
  });

  test("the season total swaps FPL's week for ours", () => {
    // FPL's week is gross and its total net of the hit: 100 before the week, 61 points, a 4-point hit
    expect(liveTotal(157, 61, 65)).toBe(100 + 65 - 4);
  });
});

test("transfer comparisons deduct the hit once and keep missing scores pending", () => {
  const player = (points: number | null) => ({ points, name: "Player", photo: "" });
  expect(transferDifference([{ out: player(3), in: player(-1) }, { out: player(0), in: player(7) }], 4)).toBe(-1);
  expect(transferDifference([{ out: player(null), in: player(3) }], 4)).toBeNull();
});

test("a live hit counts once across closed history, pending picks and a published zero", () => {
  const pending = { event: 17, points: 0, total_points: 981, rank: null, event_transfers: 3, event_transfers_cost: 4, points_on_bench: 0 };
  expect(seasonTotal(pending, 15, 981)).toBe(992);
  expect(seasonTotal(pending, 16)).toBe(993);
  expect(seasonTotal(pending, 15)).toBe(992);
  expect(seasonTotal({ ...pending, rank: 42, total_points: 977 }, 0)).toBe(977);
  expect(seasonTotal({ ...pending, rank: 42, total_points: 992, points: 15 }, 16)).toBe(993);
});

test("the fixture clock never replaces an individual's minutes", () => {
  const match = fixture({ minutes: 85 });
  const player = (minutes: number, starts = 1) => ({
    id: 10, stats: { minutes, starts, total_points: 2, bonus: 0 }, explain: [],
  });
  expect(appearance([match], player(65))).toEqual({ minutes: 65, active: false });
  expect(appearance([match], player(0, 0))).toEqual({ minutes: 0, active: false });
  expect(appearance([match], player(18, 0))).toEqual({ minutes: 18, active: true });
  expect(appearance([match], player(84))).toEqual({ minutes: 84, active: true });
  const sentOff = { ...player(85), explain: [{ fixture: 1, stats: [{ identifier: "red_cards", value: 1, points: -3 }] }] };
  expect(appearance([match], sentOff)?.active).toBe(false);
  const double = [fixture({ id: 2, finished: true }), match];
  expect(appearance(double, player(90))).toEqual({ minutes: 0, active: false });
  const minutes = (value: number) => [{ identifier: "minutes", value, points: 2 }];
  expect(appearance(double, { ...player(155), explain: [
    { fixture: 2, stats: minutes(90) }, { fixture: 1, stats: minutes(65) },
  ] })).toEqual({ minutes: 65, active: false });
});

test("playing count excludes withdrawn and unused players without early autosubs", () => {
  const { players, picks } = team({
    2: { state: "live", minutes: 65, appearance: { minutes: 65, active: false } },
    3: { state: "live", minutes: 0, points: 0, appearance: { minutes: 0, active: false } },
    4: { state: "live", minutes: 12, appearance: { minutes: 12, active: true } },
  });
  const scored = scoreTeam(picks, null, players, LINES);
  expect(scored.counts).toEqual({ done: 9, live: 1, upcoming: 1 });
  expect(scored.subs).toEqual([]);
});
