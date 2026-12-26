import { expect, test } from "@playwright/test";
import { fixtureSnapshot, snapshot } from "./team";
import { axeViolations, checkPage } from "./helpers";

// Every section of the site, on a phone (375 px) and a desktop: it renders, nothing overflows sideways, every target
// is at least 44 px, axe finds no WCAG 2.2 AA problem and the console stays clean.

const SECTIONS = ["/", "/live", "/leagues", "/captain", "/planner", "/scout", "/teams", "/backtest", "/team", "/guide"];

for (const path of SECTIONS) {
  test(`section ${path}`, async ({ page }) => {
    await checkPage(page, path);
  });
}

test("a club page and a player page", async ({ page }) => {
  await page.goto("/teams");
  const club = await page.locator('main a[href^="/teams/"]').first().getAttribute("href");
  await page.goto("/");
  const player = await page.locator('main a[href^="/players/"]').first().getAttribute("href");
  expect(club).toBeTruthy();
  expect(player).toBeTruthy();
  await checkPage(page, club!);
  await checkPage(page, player!);
});

test("an unknown address gives the 404 page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  expect(await axeViolations(page)).toEqual([]);
});

test("each match shows the projected goals for the right teams", async ({ page }) => {
  const { state, teams } = snapshot();
  const names = new Map(teams.map((t) => [t.code, t.name]));
  const fixtures = fixtureSnapshot().filter((f) => f.gw === state.next);
  await page.goto("/", { waitUntil: "networkidle" });
  const board = page.locator("#fixtures");
  await expect(board.locator("li")).toHaveCount(fixtures.length);
  await expect(board).not.toContainText(/Predicted score|Likeliest scores|\b\d+\s*–\s*\d+\b/);
  for (const f of fixtures) {
    const card = board.locator(`li[data-fixture="${f.id}"]`);
    const goals = card.locator("dl").filter({ hasText: "Projected goals" });
    await expect(goals.locator("dt")).toBeVisible();
    await expect(goals.locator("dd")).toHaveText([
      `${names.get(f.home)} ${f.xg_home.toFixed(2)}`,
      `${names.get(f.away)} ${f.xg_away.toFixed(2)}`,
    ]);
  }
});
