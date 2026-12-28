import { test, expect } from "@playwright/test";
import { advanceFeed, changes, importance, playerImpact, rankScenarios, type ImpactPlayer } from "../src/lib/impact";
import type { LeagueView } from "../src/lib/league";
import type { FplFixture, LiveMatch } from "../src/lib/live";

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "pure logic"));

const goal = { fixture: 1, stat: "goals_scored", points: 4 };
const bonus = { fixture: 1, stat: "bonus", points: 3, provisional: true };
const player: ImpactPlayer = { id: 1, team: 7, name: "Forward", mine: 2, rivals: 0.5, events: [goal], remaining: [] };

test("importance compares only readable rivals, accounts for captaincy and both fixtures", () => {
  const squad = (id: number, n: number) => ({ team: { id, total: 100 }, multiplier: new Map([[1, n], [2, id === 1 ? 0 : 3]]) });
  const reader = squad(1, 2);
  const others = [squad(2, 1), squad(3, 1), squad(4, 0), squad(5, 0), { team: { id: 6, total: 100 }, multiplier: null }];
  const game = {
    bonus: new Map([[1, 3]]),
    matches: [{ id: 1, state: "live", home: 7, away: 2 }, { id: 2, state: "upcoming", home: 3, away: 7 }] as LiveMatch[],
    fixtures: [{ id: 1, started: true, minutes: 80 }, { id: 2, started: false }] as FplFixture[],
    live: new Map([[1, { id: 1, stats: { minutes: 65, total_points: 4, bonus: 0 },
      explain: [{ fixture: 1, stats: [{ identifier: "minutes", value: 65, points: 0 }, { identifier: "goals_scored", value: 1, points: 4 }] }] }]]),
  };
  const build = (shown: Parameters<typeof playerImpact>[1]) =>
    playerImpact(reader, shown, game, new Map([[1, new Map([[1, 3]])]]), () => ({ ...player, goal: 4, assist: 3 }));
  const result = build([reader, ...others]);
  expect(build(others)).toEqual(result);
  expect(build([reader])).toEqual([]);
  expect(importance(result[0])).toBe(1.5);
  expect(importance(result[1])).toBe(-3);
  expect(result[0].remaining).toEqual([{ state: "upcoming", home: false, opponent: 3 }]);
  expect(result[1].remaining[0].state).toBe("waiting");
  expect(changes(result).map(r => r.change)).toEqual([6, 4.5]);
});

test("a correction, double gameweek and bonus confirmation each reconcile once", () => {
  const clean = { fixture: 1, stat: "clean_sheets", points: 4 };
  const before = [{ ...player, events: [clean, bonus, goal] }];
  const after = [{ ...player, events: [{ ...bonus, provisional: false }, goal, { ...goal, fixture: 2 }] }];
  expect(changes(after, before).map(r => [r.fixture, r.change])).toEqual([[1, -6], [2, 6]]);
  expect(changes(after, after)).toEqual([]);
  expect(changes([{ ...player, mine: 0 }], [player])[0]).toMatchObject({ stat: "lineup", change: -8 });
  expect(changes([{ ...player, mine: 0, rivals: 1 }])[0].change).toBe(-4);
  expect(changes([{ ...player, events: [goal, bonus] }], [{ ...player, mine: 0, rivals: 0 }])
    .map(r => [r.stat, r.change])).toEqual([["lineup", 6], ["bonus", 4.5]]);
});

test("a changing rival sample resets the feed instead of manufacturing gains", () => {
  const view = (id: number, impact: ImpactPlayer[]) => ({ id: 3, gw: 16, me: 1, teams: [{ id, read: true }], impact }) as LeagueView;
  const first = advanceFeed(null, view(2, [player]));
  const next = advanceFeed(first, view(2, [{ ...player, events: [] }]));
  expect(next.updates[0].rows[0].change).toBe(-6);
  expect(advanceFeed(next, next.data).updates).toHaveLength(1);
  expect(advanceFeed(next, view(3, [player])).updates).toHaveLength(0);
});

test("rank scenarios use each rival's gap and captain, including ties and cancelling moves", () => {
  const team = (total: number, mult: number) => ({ team: { id: total, total }, multiplier: new Map([[1, mult]]) });
  const scoring = { goal: 4, assist: 3 };
  const result = rankScenarios(1, 4, scoring, team(100, 2), [team(108, 0), team(103, 1), team(97, 0)]);
  expect(result).toEqual({ current: 3, points: 4, without: 4, goal: 1, assist: 2, ten: 1, next: { points: 3, rank: 2 } });
  const risk = rankScenarios(1, 0, scoring, team(100, 0), [team(94, 2)]);
  expect(risk.next).toEqual({ points: 4, rank: 2 });
  expect(risk.assist).toBe(1);
  expect(rankScenarios(1, 6, scoring, team(100, 1), [team(98, 2)]).goal).toBe(2);
  const mixed = rankScenarios(1, 0, scoring, team(100, 1), [team(103, 0), team(98, 2), team(95, 2)]);
  expect(mixed.next).toEqual({ points: 6, rank: 3 });
});
