import { expect, test } from "@playwright/test";
import { checkShown, watchErrors } from "./helpers";

// Lot 11: four daily pages one tap away, everything else behind "More" on a phone and under them in the sidebar.

const DAILY = ["Live", "My team", "Leagues", "Fixtures"];
const TOOLS = ["/", "/explore", "/ask", "/captain", "/planner", "/scout", "/teams", "/backtest", "/guide"];

test.describe("on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "the bottom bar is for phones");

  test("the bottom bar and its More menu", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/", { waitUntil: "networkidle" });
    const bar = page.locator("nav[aria-label=Main]:visible");
    expect(await bar.getByRole("link").allInnerTexts()).toEqual(DAILY);

    const more = bar.getByRole("button", { name: "More" });
    await more.click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await expect(sheet).toBeVisible();
    // fully arrived and opaque: the page must not show through
    await expect.poll(() => sheet.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await expect.poll(() => sheet.evaluate((el) => Math.round(window.innerHeight - el.getBoundingClientRect().bottom))).toBe(0);
    expect(await sheet.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(TOOLS);
    await expect(sheet.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    await checkShown(page, "the More menu", errors);

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();

    await more.click();
    await sheet.getByRole("link", { name: "Captain" }).click();
    await page.waitForURL("**/captain");
    await expect(sheet).toBeHidden();
  });

  test("the planner and the fixture difficulty open from a tab of a daily page", async ({ page }) => {
    for (const [from, label, to, tab] of [["/team", "Planner", "/planner", "My team"], ["/teams", "Matches", "/fixtures", "Fixtures"]]) {
      await page.route("**/api/gameweek", (r) => r.fulfill({ status: 502, json: { error: "The FPL website did not answer." } }));
      await page.goto(from);
      await page.getByRole("navigation", { name: `${tab} views` }).getByRole("link", { name: label }).click();
      await page.waitForURL(`**${to}`);
      await expect(page.locator("nav[aria-label=Main]:visible").getByRole("link", { name: tab })).toHaveAttribute("aria-current", /page|true/);
    }
  });
});

test.describe("on a desktop", () => {
  test.skip(({ isMobile }) => !!isMobile, "the sidebar is for desktops");

  test("the sidebar lists every section, daily pages first", async ({ page }) => {
    await page.goto("/planner");
    const side = page.locator("nav[aria-label=Main]:visible");
    await expect(side).toHaveCount(1);
    expect(await side.getByRole("link").allInnerTexts()).toEqual([...DAILY, "Home", "Explore", "Ask", "Captain", "Planner", "Scout", "Teams", "Backtest", "Guide"]);
    await expect(side.locator('[aria-current="page"]')).toHaveText("Planner");
    await expect(page.getByRole("navigation", { name: "My team views" })).toBeHidden();
  });

  test("the header holds on one line on a small laptop", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.goto("/explore");
    const side = page.locator("nav[aria-label=Main]:visible");
    await expect(side.locator('[aria-current="page"]')).toHaveText("Explore");
    await expect(side.getByRole("link", { name: "Home" })).toBeHidden(); // the logo goes there
    // the longest countdown: "GW18 in 6d 22h 48m"
    const right = await page.locator("header time").evaluate((el) => {
      el.textContent = "6d 22h 48m";
      return Math.round(el.getBoundingClientRect().right);
    });
    expect(right).toBeLessThanOrEqual(1024 - 40);
  });
});

test("the desktop homepage keeps daily views and every tool within reach", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones use the bottom sheet");
  await page.goto("/");
  const header = page.getByRole("navigation", { name: "Main" });
  expect(await header.getByRole("link").allInnerTexts()).toEqual(DAILY);
  const more = header.getByRole("button", { name: "More" });
  await more.click();
  const menu = page.getByRole("dialog", { name: "More tools" });
  expect(await menu.getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).toEqual(TOOLS.slice(1));
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await menu.getByRole("link", { name: "Scout" }).click();
  await page.waitForURL("**/scout");
  await expect(menu).toBeHidden();
});
