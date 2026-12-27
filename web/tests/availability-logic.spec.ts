import { expect, test } from "@playwright/test";
import { flags, type Lite } from "../src/components/team/squad";

const player: Lite = {
  id: 1, team: 1, name: "Player", pos: "MID", status: "a", start: 0, price: 6,
  xp: [0], p60: 0, chance: 100, news: "", form: 0, pts: 0, own: 0, photo: null,
};

test("a blank explains zero chance of starting without a rotation warning", () => {
  const blank = { 1: { 18: [] } };
  expect(flags(player, [18], blank).map((f) => f.label)).toEqual(["Blank GW18"]);
  expect(flags({ ...player, status: "s", chance: 0 }, [18], blank).map((f) => f.label))
    .toEqual(["Suspended", "Blank GW18"]);
  const scheduled = { 1: { 18: [{ opp: 2, home: false, att: 3, def: 3 }] } };
  expect(flags({ ...player, start: 0.45 }, [18], scheduled)[0].label).toBe("Starts 45%");
});
