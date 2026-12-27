import { expect, test, type Page } from "@playwright/test";
import { watchErrors } from "./helpers";

// Lot 23: going from page to page with the mouse, nothing moves but the page itself.
// Headless browsers hide the scrollbar; a visitor on Windows has one, and it takes room.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });
test.skip(({ isMobile }) => !!isMobile, "the header menu is for wide screens");

const LINKS = ["Live", "My team", "Leagues", "Fixtures", "Home", "Explore", "Ask", "Captain", "Planner", "Scout", "Teams", "Backtest", "Guide"];

/** where the logo, each link and the countdown stand, in pixels */
const places = (page: Page) =>
  page.locator("header").evaluate((h) =>
    [...h.querySelectorAll("img, nav a, p")]
      .filter((e) => (e as HTMLElement).offsetWidth)
      // the countdown is held by its right edge: its text changes every minute
      .map((e) => `${e.getAttribute("data-label") ?? e.tagName} ${Math.round(e.getBoundingClientRect()[e.tagName === "P" ? "right" : "left"] * 10) / 10}`),
  );

for (const width of [1024, 1280, 1536]) {
  test(`the header stays put from page to page at ${width} px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.route("**/api/**", (r) => r.fulfill({ status: 502, json: { error: "The FPL website did not answer." } }));
    await page.setViewportSize({ width, height: 730 });
    await page.goto("/explore", { waitUntil: "networkidle" });
    const header = page.locator("header");
    const seen = LINKS.filter((l) => l !== "Home" || width >= 1280); // on a small laptop the logo is the way home
    const first = await places(page);
    // the countdown, at its longest, ends where the page's own content ends
    const over = await header.evaluate((h) => {
      const row = h.firstElementChild!;
      const time = h.querySelector("time")!;
      const now = time.textContent;
      time.textContent = "6d 22h 48m";
      const right = h.querySelector("p")!.getBoundingClientRect().right;
      time.textContent = now;
      return right - (row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight));
    });
    expect(over).toBeLessThanOrEqual(1);
    for (const path of ["/", "/leagues", "/planner", "/", "/ask"]) {
      await header.locator(`a[href="${path}"]:visible`).last().click();
      await page.waitForURL(`**${path}`);
      await expect(header.locator("nav a:visible")).toHaveText(seen);
      if (path !== "/" || width >= 1280) await expect(header.locator("nav a[aria-current=page]")).toHaveAttribute("href", path);
      expect(await places(page), path).toEqual(first);
    }
    expect(errors.filter((e) => !e.includes("502"))).toEqual([]);
  });
}

test("a page opened from the menu never starts from a black screen", async ({ page }) => {
  await page.goto("/explore", { waitUntil: "networkidle" });
  for (const path of ["/captain", "/"]) {
    await page.locator(`header nav a[href="${path}"]`).click();
    await page.waitForURL(`**${path}`);
    const title = page.locator("h1:visible");
    await expect(title).toHaveCount(1);
    // no animation that fades the title or what holds it, whatever its progress
    const fades = await title.evaluate((h) =>
      document.getAnimations().filter((a) => {
        const effect = a.effect as KeyframeEffect;
        return effect.target?.contains(h) && effect.getKeyframes().some((k) => "opacity" in k);
      }).length,
    );
    expect(fades, path).toBe(0);
  }
  // and the home page still fits its screen: no scrollbar flashing by
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
});
