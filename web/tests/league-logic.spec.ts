import { expect, test } from "@playwright/test";
import { leagueScores, matchPlayers, ownership, rankTeams, swing, totalBefore } from "../src/lib/league";
import type { Pos } from "../src/lib/live";

// Mini-league rules (lot 9), without a browser: run once, in the desktop project.
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "pure logic: one run is enough"));

test("the live table: highest total first, equal totals share a position in FPL's order", () => {
  const got = rankTeams([
    { id: "a", total: 900, rank: 1 },
    { id: "b", total: 950, rank: 4 },
    { id: "c", total: 910, rank: 3 },
    { id: "d", total: 910, rank: 2 },
  ]);
  expect(got.map((t) => [t.id, t.liveRank])).toEqual([["b", 1], ["d", 2], ["c", 2], ["a", 4]]);
});

const opening = { event: 19, points: 0, total_points: 1118, rank: null, event_transfers: 0, event_transfers_cost: 0, points_on_bench: 0 };

test("GW19 rollover retains GW18, starts January and counts hits once before and after publication", () => {
  const old = { total: 1118, week: 84 };
  expect(leagueScores(opening, 0, 0, old, 19)).toEqual({ total: 1118, monthTotal: 0 });
  expect(leagueScores(opening, 7, 0, old, 19)).toEqual({ total: 1125, monthTotal: 7 });
  const hit = { ...opening, total_points: 1068, event_transfers: 2, event_transfers_cost: 4 };
  expect(leagueScores(hit, 0, 0, { total: 1068, week: 70 }, 19)).toEqual({ total: 1064, monthTotal: 0 });
  const published = { ...hit, rank: 234, points: 11, total_points: 1075 };
  expect(leagueScores(published, 12, 0, { total: 1075, week: 11 }, 19)).toEqual({ total: 1076, monthTotal: 12 });
});

test("stale GW18 scores cannot reverse the GW19 leaderboard or break a live tie", () => {
  const table = (points: number) => rankTeams([
    { id: "ours", rank: 1, ...leagueScores(opening, 0, 0, { total: 1118, week: 84 }, 19) },
    { id: "rival", rank: 2, ...leagueScores({ ...opening, total_points: 1116, event_transfers_cost: 4 },
      points, 0, { total: 1116, week: 12 }, 19) },
  ]).map(t => [t.id, t.total, t.liveRank]);
  expect(table(0)).toEqual([["ours", 1118, 1], ["rival", 1112, 2]]);
  expect(table(6)).toEqual([["ours", 1118, 1], ["rival", 1118, 1]]);
  expect(table(7)).toEqual([["rival", 1119, 1], ["ours", 1118, 2]]);
});

test("a month in progress uses the same offset on either side of a standings refresh", () => {
  const gw20 = { ...opening, event: 20, total_points: 1200, event_transfers_cost: 4 };
  const expected = { total: 1206, monthTotal: 88 };
  expect(leagueScores(gw20, 10, 0, { total: 1200, week: 82 }, 19, {total: 82, week: 82})).toEqual(expected);
  expect(leagueScores(gw20, 10, 0, { total: 1205, week: 9 }, 19, {total: 87, week: 9})).toEqual(expected);
  expect(leagueScores(gw20, 10, 0, { total: 1200, week: 82 }, 19, {total: 87, week: 9}).monthTotal).toBeNull();
});

test("the league total counts from the league's first gameweek", () => {
  const totals = [{ gw: 1, total: 60 }, { gw: 5, total: 300 }, { gw: 6, total: 350 }];
  expect(totalBefore(totals, 6)).toBe(300);
  expect(totalBefore(totals, 1)).toBe(0);
  // a team that began playing after the league did loses nothing
  expect(totalBefore([{ gw: 8, total: 40 }], 6)).toBe(0);
  // 1,000 before the week once a 4-point hit is off, 300 of them before the league began, 55 this week
  const row = { ...opening, total_points: 1004, event_transfers_cost: 4 };
  expect(leagueScores(row, 55, 300, { total: 704, week: 45 }).total).toBe(755);
  expect(leagueScores(row, 55, 300, null).total).toBe(755);
});

test("effective ownership: captains count twice, the bench not at all", () => {
  const teams = [new Map([[1, 2], [2, 1]]), new Map([[1, 1], [2, 0]]), new Map([[1, 3]]), new Map([[3, 1]])];
  const got = ownership(teams);
  expect(got.get(1)).toBeCloseTo(6 / 4);
  expect(got.get(2)).toBeCloseTo(1 / 4);
  expect(got.get(3)).toBeCloseTo(1 / 4);
  expect(ownership([]).size).toBe(0);
});

test("a player's swing: owning him gains what the league does not have, not owning him costs what it has", () => {
  expect(swing({ points: 10, mine: 1, owned: 0.25 })).toBeCloseTo(7.5);
  expect(swing({ points: 10, mine: 0, owned: 0.25 })).toBeCloseTo(-2.5);
  expect(swing({ points: 10, mine: 2, owned: 1.5 })).toBeCloseTo(5);
  expect(swing({ points: -2, mine: 1, owned: 0 })).toBeCloseTo(-2);
});

const el = (id: number, rows: [number, [string, number, number][]][]) => ({
  id,
  explain: rows.map(([fixture, stats]) => ({ fixture, stats: stats.map(([identifier, value, points]) => ({ identifier, value, points })) })),
});
const info = (id: number) => ({ name: `P${id}`, pos: "MID" as Pos, team: 1 });

test("a match lists the league's players who scored points, and every goal or assist", () => {
  const live = [
    el(1, [[7, [["minutes", 90, 2], ["goals_scored", 1, 5]]]]), // the reader's captain
    el(2, [[7, [["minutes", 90, 2]]]]), // half the league has him
    el(3, [[7, [["minutes", 90, 2]]]]), // nobody has him and he did nothing
    el(4, [[7, [["minutes", 90, 2], ["assists", 1, 3]]]]), // nobody has him, but an assist
    el(5, [[7, [["minutes", 0, 0]]]]), // owned, did not play
    el(6, [[8, [["minutes", 90, 2], ["goals_scored", 1, 4]]]]), // another match
  ];
  const owned = new Map([[1, 1], [2, 0.5], [5, 1], [6, 1]]);
  const mine = new Map([[1, 2], [5, 1]]);
  const got = matchPlayers(7, live, new Map([[1, 3]]), owned, mine, info);
  expect(got.map((p) => p.id)).toEqual([1, 2, 4]);
  expect(got[0]).toMatchObject({ points: 10, bonus: 3, mine: 2, owned: 1, events: [{ stat: "minutes", value: 90, points: 2 }, { stat: "goals_scored", value: 1, points: 5 }] });
  expect(got.map(swing)).toEqual([10, -1, 0]);
  // without a team of one's own: most points first
  expect(matchPlayers(7, live, new Map([[1, 3]]), owned, null, info).map((p) => p.id)).toEqual([1, 4, 2]);
});

test("a double gameweek: each match keeps its own points", () => {
  const live = [el(1, [[7, [["minutes", 90, 2], ["goals_scored", 1, 5]]], [8, [["minutes", 60, 2]]]])];
  const owned = new Map([[1, 1]]);
  expect(matchPlayers(7, live, new Map(), owned, null, info)[0].points).toBe(7);
  expect(matchPlayers(8, live, new Map([[1, 2]]), owned, null, info)[0].points).toBe(4);
});

test("over all matches the swings add up to the reader's points minus the league's average", () => {
  const live = [
    el(1, [[7, [["minutes", 90, 2], ["goals_scored", 2, 10]]]]),
    el(2, [[7, [["minutes", 90, 2], ["yellow_cards", 1, -1]]]]),
    el(3, [[8, [["minutes", 90, 2], ["own_goals", 1, -2], ["yellow_cards", 1, -1]]]]),
  ];
  const points = new Map([[1, 12 + 3], [2, 1], [3, -1]]);
  const teams = [new Map([[1, 2], [2, 1]]), new Map([[1, 1], [3, 2]]), new Map([[2, 2], [3, 1]])];
  const score = (t: Map<number, number>) => [...t].reduce((s, [id, m]) => s + points.get(id)! * m, 0);
  const average = teams.reduce((s, t) => s + score(t), 0) / teams.length;
  const owned = ownership(teams);
  for (const mine of teams) {
    const all = [...matchPlayers(7, live, new Map([[1, 3]]), owned, mine, info), ...matchPlayers(8, live, new Map(), owned, mine, info)];
    expect(all.reduce((s, p) => s + swing(p), 0)).toBeCloseTo(score(mine) - average);
  }
});
