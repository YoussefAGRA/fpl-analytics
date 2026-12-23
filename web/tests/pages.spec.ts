import { expect, test } from "@playwright/test";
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

test("each match shows a predicted score, and it belongs to the picked result", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const cards = await page.locator("#fixtures li").evaluateAll((lis) =>
    lis.map((li) => {
      const m = (li.textContent ?? "").match(/Predicted score\s*(\d+)\s*–\s*(\d+)/);
      return { pick: li.getAttribute("data-pick"), score: m ? [Number(m[1]), Number(m[2])] : null, top: (li.textContent ?? "").includes("Likeliest scores") };
    }),
  );
  expect(cards.length).toBeGreaterThan(0);
  for (const c of cards) {
    expect(c.score, "a predicted score on every match").not.toBeNull();
    // snapshots from before lot 7 have no pick: then only the score is shown
    if (c.pick) {
      const [h, a] = c.score!;
      expect(h > a ? "home" : h === a ? "draw" : "away", "the score belongs to the picked result").toBe(c.pick);
      expect(c.top, "the likeliest exact scores are listed").toBe(true);
    }
  }
});
