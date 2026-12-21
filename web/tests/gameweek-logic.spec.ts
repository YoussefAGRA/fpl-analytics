import { expect, test } from "@playwright/test";
import { matchSides, openingWeek } from "../src/lib/gameweek";

// Lot 11: the scores of the Fixtures page, worked out from FPL's fixture statistics.

const name = (id: number) => `P${id}`;
const team = (id: number) => (id < 10 ? 1 : 2); // players 1-9 at home, 10 and up away
const row = (element: number, value: number) => ({ element, value });
const match = (stats: Record<string, [ReturnType<typeof row>[], ReturnType<typeof row>[]]>) => ({
  team_h: 1,
  team_a: 2,
  stats: Object.entries(stats).map(([identifier, [h, a]]) => ({ identifier, h, a })),
});

test("goals, assists, red cards and FPL's own bonus, side by side", () => {
  const [h, a] = matchSides(match({ goals_scored: [[row(1, 1), row(2, 2)], [row(10, 1)]], assists: [[row(3, 1)], []], red_cards: [[], [row(11, 1)]], bonus: [[row(2, 3), row(1, 2)], [row(10, 1)]] }), name, team, undefined);
  expect(h.goals).toEqual([{ name: "P2", n: 2 }, { name: "P1", n: 1 }]);
  expect(h.assists).toEqual([{ name: "P3", n: 1 }]);
  expect(h.bonus).toEqual([{ name: "P2", n: 3 }, { name: "P1", n: 2 }]);
  expect(a).toEqual({ goals: [{ name: "P10", n: 1 }], assists: [], reds: [{ name: "P11", n: 1 }], bonus: [{ name: "P10", n: 1 }] });
});

test("an own goal counts for the other side", () => {
  const [h, a] = matchSides(match({ goals_scored: [[row(1, 1)], []], own_goals: [[row(4, 1)], [row(12, 1)]] }), name, team, undefined);
  expect(h.goals).toEqual([{ name: "P1", n: 1 }, { name: "P12 (own goal)", n: 1 }]);
  expect(a.goals).toEqual([{ name: "P4 (own goal)", n: 1 }]);
});

test("the provisional bonus goes to each player's side, best first", () => {
  const [h, a] = matchSides(match({}), name, team, new Map([[1, 1], [10, 3], [2, 2]]));
  expect(h.bonus).toEqual([{ name: "P2", n: 2 }, { name: "P1", n: 1 }]);
  expect(a.bonus).toEqual([{ name: "P10", n: 3 }]);
});

test("the page opens on the gameweek being played, otherwise on the next one", () => {
  const weeks = [17, 18, 19];
  expect(openingWeek(16, false, weeks, null)).toBe(16);
  expect(openingWeek(16, true, weeks, null)).toBe(17);
  expect(openingWeek(16, true, weeks, { gw: 16, finished: true })).toBe(17);
  // FPL has moved on since the last snapshot
  expect(openingWeek(16, true, weeks, { gw: 17, finished: false })).toBe(17);
  expect(openingWeek(16, false, weeks, { gw: 17, finished: false })).toBe(17);
  // before the season, and after it
  expect(openingWeek(null, false, [1, 2], null)).toBe(1);
  expect(openingWeek(38, true, [], null)).toBe(38);
});
