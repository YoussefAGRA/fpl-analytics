import { expect, test, type Page } from "@playwright/test";
import { checkShown, watchErrors } from "./helpers";

// Lot 14: the full dashboard opens like a broadcast, then shows every feature with the data of the week. The opening plays
// by itself, the rest follows the scroll; with reduced motion the page is still and complete.

const FEATURES = ["/live", "/team", "/leagues", "/fixtures", "/captain", "/planner", "/scout", "/teams", "/backtest"];

/** through the whole page, one screen at a time, as a reader would */
async function readAll(page: Page) {
  const screens = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight / window.innerHeight));
  for (let i = 1; i <= screens; i++) {
    await page.evaluate((y) => window.scrollTo({ top: y * window.innerHeight, behavior: "instant" }), i);
    await page.waitForTimeout(60);
  }
}

test("every feature is introduced, and the logos are said to be someone else's", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /Explore GW\d+ projections/ }).click();
  await page.waitForURL("**/explore");
  const links = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  for (const href of FEATURES) expect(links, `${href} is one tap away`).toContain(href);

  await expect(page.getByRole("heading", { level: 1 })).toContainText("FPL Edge");
  await expect(page.getByText("An unofficial companion to")).toBeVisible();
  for (const name of ["Fantasy", "Premier League"]) {
    const logo = page.getByRole("img", { name, exact: true });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((el: HTMLImageElement) => el.naturalWidth), `${name} logo loads`).toBeGreaterThan(0);
  }
});

test("the captain button leads to the captain pick, clear of the header", async ({ page }) => {
  await page.goto("/explore", { waitUntil: "networkidle" });
  await page.locator("main").getByRole("link", { name: "Captain pick" }).click();
  await expect(page.locator("#captain h2")).toBeInViewport();
  await page.locator("#captain").getByRole("button", { name: /^Why / }).click();
  await expect(page.getByRole("dialog")).toContainText("2 points or fewer, or 4 or fewer as captain");
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the opening ends lit, and the page read to the end is sound", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/explore", { waitUntil: "networkidle" });
    // what plays by itself stops by itself
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).length)).toBe(0);
    expect(await page.locator(".opening-cutout").first().evaluate((el) => getComputedStyle(el).filter)).toBe("none");

    const figure = page.locator("#captain .num").first();
    const value = (await figure.textContent())!;
    await readAll(page);
    // the figures that count up when seen end on the real value
    await expect(figure).toHaveText(value);
    await checkShown(page, "/explore read to the end", errors);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("nothing moves", async ({ page }) => {
    await page.goto("/explore", { waitUntil: "domcontentloaded" });
    const moving = () => page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName).filter((n) => !["topbar", "more"].includes(n)));
    expect(await moving()).toEqual([]);
    await readAll(page);
    expect(await moving()).toEqual([]);
  });
});
