import { expect, test } from "@playwright/test";
import type { GameweekMatch, GameweekView, MatchSide } from "../src/lib/gameweek";
import { checkShown, watchErrors } from "./helpers";
import { fixtureSnapshot, snapshot } from "./team";

// The Fixtures page (lot 11) with made-up scores, served in place of the FPL API: nothing leaves the test.

const ARS = 3, LIV = 14, MCI = 43, CHE = 8, NEW = 4, AVL = 7;
const { state, horizon } = snapshot();
const side = (over: Partial<MatchSide> = {}): MatchSide => ({ goals: [], assists: [], reds: [], bonus: [], ...over });
const match = (id: number, home: number, away: number, over: Partial<GameweekMatch>): GameweekMatch => ({
  id, home, away, kickoff: "2026-12-19T15:00:00Z", state: "done", minutes: 90, score: [0, 0], sides: [side(), side()], bonusFinal: true, ...over,
});
const view: GameweekView = {
  gw: state.current, anyLive: true, nextKickoff: "2026-12-22T20:00:00Z", finished: false, updated: "2026-12-21T21:05:00Z",
  matches: [
    match(1, ARS, LIV, { score: [2, 1], sides: [
      side({ goals: [{ name: "Winger", n: 2 }], assists: [{ name: "Playmaker", n: 1 }], bonus: [{ name: "Winger", n: 3 }] }),
      side({ goals: [{ name: "Unlucky (own goal)", n: 1 }], reds: [{ name: "Hothead", n: 1 }] }),
    ] }),
    match(2, MCI, CHE, { kickoff: "2026-12-21T20:00:00Z", state: "live", minutes: 63, score: [1, 0], bonusFinal: false, sides: [side({ goals: [{ name: "Striker", n: 1 }], bonus: [{ name: "Striker", n: 3 }] }), side()] }),
    match(3, NEW, AVL, { kickoff: "2026-12-22T20:00:00Z", state: "upcoming", minutes: 0, score: null, bonusFinal: false }),
  ],
};

test("scores of the gameweek, then the predictions of the next ones", async ({ page }) => {
  const errors = watchErrors(page);
  await page.route("**/api/gameweek", (r) => r.fulfill({ json: view }));
  await page.goto("/fixtures", { waitUntil: "networkidle" });
  const weeks = page.getByRole("radiogroup", { name: "Gameweek" });
  await expect(weeks.getByRole("radio")).toHaveCount(new Set([state.current, ...horizon]).size);
  await weeks.getByRole("radio", { name: `GW${state.current}` }).click();

  const scores = page.locator("section", { has: page.locator("#scores-h") });
  const cards = scores.locator("li");
  await expect(cards).toHaveCount(3);
  // the match being played comes first
  await expect(cards.first()).toContainText("1–0");
  await expect(cards.nth(1)).toContainText("2–1");
  await expect(scores).not.toContainText("Projected goals");
  await expect(cards.first()).toContainText("Live 63'");
  await expect(cards.first()).toContainText("Bonus so far");
  await expect(cards.nth(1)).toContainText("Winger ×2");
  await expect(cards.nth(1)).toContainText("Unlucky (own goal)");
  await expect(cards.nth(1)).toContainText("Hothead");
  await expect(cards.nth(1)).not.toContainText("so far");
  await expect(cards.nth(2)).toContainText("20:00");
  await checkShown(page, "/fixtures, scores", errors);

  const next = horizon.find((gw) => gw !== state.current)!;
  await weeks.getByRole("radio", { name: `GW${next}` }).click();
  await expect(scores).toHaveCount(0);
  const predicted = page.locator("section", { has: page.locator("#predicted-h") });
  await checkShown(page, "/fixtures, projections", errors);
  const fixtures = fixtureSnapshot();
  for (const gw of horizon) {
    await weeks.getByRole("radio", { name: new RegExp(`^GW${gw}\\b`) }).click();
    await expect(predicted.getByRole("heading", { level: 2 })).toHaveText(`Gameweek ${gw} projections`);
    await expect(predicted.getByText("Projected goals", { exact: true })).toHaveCount(fixtures.filter((f) => f.gw === gw).length);
    await expect(predicted).not.toContainText(/Predicted score|Likeliest scores|\b\d+\s*–\s*\d+\b/);
  }
});

test("without FPL the predictions stay", async ({ page }) => {
  let up = false;
  await page.route("**/api/gameweek", (r) => (up ? r.fulfill({ json: view }) : r.fulfill({ status: 502, json: { error: "The FPL website did not answer." } })));
  await page.goto("/fixtures");
  const weeks = page.getByRole("radiogroup", { name: "Gameweek" });
  await weeks.getByRole("radio", { name: `GW${state.current}` }).click();
  await expect(page.locator("p[role=alert]")).toContainText("did not answer");
  await weeks.getByRole("radio", { name: `GW${horizon.at(-1)}` }).click();
  await expect(page.locator("#predicted-h")).toBeVisible();

  await weeks.getByRole("radio", { name: `GW${state.current}` }).click();
  up = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#scores-h")).toBeVisible();
  await expect(page.locator("main")).toContainText("Winger ×2");
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
});
