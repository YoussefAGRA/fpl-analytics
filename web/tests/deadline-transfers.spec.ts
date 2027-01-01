import { expect, test } from "@playwright/test";
import { gameweekTransfers, validatePicks } from "../src/lib/deadline-transfers";
import type { EntryPicks } from "../src/lib/fpl";

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "pure logic: one run is enough"));

const original = Array.from({ length: 15 }, (_, i) => i + 1);
function squad(event: number, active_chip: string | null, players = original): EntryPicks {
  return {
    active_chip,
    entry_history: { event, rank: null, points: 0, total_points: 1118, event_transfers: 0, event_transfers_cost: 0, points_on_bench: 0 },
    picks: players.map((element, i) => ({
      element, position: i + 1, multiplier: i < 11 ? 1 : 0, is_captain: !i, is_vice_captain: i === 1,
    })),
  };
}

const noLog = async () => { throw Error("Chip comparisons must never use temporary transfers"); };
const position = (id: number) => id % 10;

for (const chip of ["freehit", "wildcard"]) {
  test(`${chip} counts only nine final changes, including the bench, despite a zero official count`, async () => {
    const after = [...original.slice(0, 6).reverse(), ...original.slice(6).map(id => id + 20)];
    const moves = await gameweekTransfers(19, async week =>
      week === 19 ? squad(19, chip, after) : validatePicks(squad(18, null), week), noLog, position);
    expect(moves.map(t => t.element_out).sort((a,b) => a-b)).toEqual(original.slice(6));
    expect(moves.map(t => t.element_in).sort((a,b) => a-b)).toEqual(after.slice(6));
    expect(moves.every(t => position(t.element_in) === position(t.element_out))).toBe(true);
  });
}

test("reversed moves, captain changes and bench swaps count as zero", async () => {
  const moves = await gameweekTransfers(19, async week =>
    week === 19 ? squad(19, "freehit", original.toReversed()) : squad(18, null), noLog, position);
  expect(moves).toEqual([]);
});

test("a wildcard after Free Hit compares with the restored squad", async () => {
  const weeks = [squad(18, null), squad(19, "freehit", original.map(id => id + 20)),
    squad(20, "wildcard", [41, ...original.slice(1)])];
  expect(await gameweekTransfers(20, async week => weeks[week - 18], noLog, position))
    .toEqual([{ element_out: 1, element_in: 41 }]);
});

test("ordinary moves retain the exact transaction count after a Free Hit", async () => {
  const log = [{ event: 19, element_out: 1, element_in: 21 }, { event: 20, element_out: 1, element_in: 31 },
    { event: 20, element_out: 31, element_in: 41 }];
  expect(await gameweekTransfers(20, async week => squad(week, null), async () => log, position)).toEqual(log.slice(1));
});

test("missing, stale and incomplete squads cannot produce transfers or live scores", async () => {
  for (const team of [squad(18, null), squad(19, null, original.slice(1)), squad(19, null, [2, ...original.slice(1)])]) {
    expect(() => validatePicks(team, 19)).toThrow("invalid deadline squad");
  }
  await expect(gameweekTransfers(19, async week => week === 19 ? squad(19, "freehit") : null, noLog, position))
    .rejects.toThrow("missing previous squad");
});
