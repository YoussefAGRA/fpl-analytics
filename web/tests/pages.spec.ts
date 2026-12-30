import { expect, test } from "@playwright/test";
import { captainSnapshot, fixtureSnapshot, snapshot } from "./team";
import { axeViolations, checkPage } from "./helpers";

// Every section of the site, on a phone (375 px) and a desktop: it renders, nothing overflows sideways, every target
// is at least 44 px, axe finds no WCAG 2.2 AA problem and the console stays clean.

const SECTIONS = ["/", "/explore", "/live", "/leagues", "/captain", "/planner", "/scout", "/teams", "/backtest", "/team", "/guide"];

for (const path of SECTIONS) {
  test(`section ${path}`, async ({ page }) => {
    await checkPage(page, path);
  });
}

test("a club page and a player page", async ({ page }) => {
  await page.goto("/teams");
  const club = await page.locator('main a[href^="/teams/"]').first().getAttribute("href");
  await page.goto("/explore");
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
  await page.goto("/explore", { waitUntil: "networkidle" });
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

test("blank risk uses doubled points for captains and single points for players", async ({ page }) => {
  const { candidates } = captainSnapshot();
  await page.goto("/captain");
  for (const c of candidates.slice(0, 3)) {
    const card = page.locator("main ol > li").filter({ has: page.locator(`a[href="/players/${c.id}"]`) });
    const risk = card.getByText("Blank risk", { exact: true }).locator("..");
    await expect(risk).toContainText("4 pts or fewer");
    await expect(risk).toContainText(`${(c.pblank * 100).toFixed(0)}%`);
    // The rounded histogram buckets 0, 1 and 2 become 0, 2 and 4 with the armband.
    const blank = c.hist.slice(0, 3).reduce((sum, p) => sum + p, 0);
    // Each of the three buckets and the published probability is rounded to 0.001.
    expect(Math.abs(c.pblank - blank)).toBeLessThanOrEqual(4 * 0.0005 + Number.EPSILON);
  }
  const chart = page.locator("main ol figure").first();
  await chart.locator("svg g").first().click();
  await expect(chart).toContainText("≤0 pts");
  await expect(page.locator("#all").getByRole("columnheader", { name: "4 pts or fewer" })).toBeVisible();
  await page.goto(`/players/${candidates[0].id}`);
  await expect(page.getByText("Blank (≤2)", { exact: true })).toBeVisible();
});

test("captain columns sort percentages numerically and reverse from the keyboard", async ({page}) => {
  await page.goto("/captain", {waitUntil:"networkidle"});
  const table = page.locator("#all table");
  const owned = table.getByRole("button", {name:"Owned",exact:true});
  const values = async () => (await table.locator("tbody td:nth-child(6)").allTextContents()).map(s=>Number.parseFloat(s));
  await owned.press("Enter");
  await expect(table.locator('[aria-sort="descending"]')).toHaveText("Owned");
  const descending = await values();
  expect(descending).toEqual(descending.toSorted((a,b)=>b-a));
  await owned.press("Space");
  expect(await values()).toEqual(descending.toReversed());
});
