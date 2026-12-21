import { expect, test, type Page } from "@playwright/test";

// Lot 5.1: the first page of a visit shows at once; a page opened from a link rises in block by block and its
// numerals count up; with reduced motion nothing moves.

/** the link shown at this size outside the page itself: the bottom bar or the header on a phone, the sidebar on a desktop */
const tab = (page: Page, href: string) => page.locator(`:is(nav, header, aside) a[href="${href}"]:visible`).first();

const shown = (page: Page) =>
  page.evaluate(() => {
    const w = [...document.querySelector("main")!.children].find((e) => getComputedStyle(e).display !== "none")!;
    return { entering: w.classList.contains("page-enter"), opacity: +getComputedStyle(w.children[0]).opacity };
  });

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("first page at once, then an entrance on each page opened from a link", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    expect(await shown(page)).toEqual({ entering: false, opacity: 1 });
    const value = (await page.locator("main .num").first().textContent())!;

    await tab(page, "/leagues").click();
    await page.waitForURL("**/leagues");
    expect((await shown(page)).entering).toBe(true);
    await expect.poll(async () => (await shown(page)).opacity).toBe(1);

    // back to the first page, kept alive by the router: it plays the entrance this time and ends on the same value
    await tab(page, "/").click();
    await page.waitForURL((u) => u.pathname === "/");
    expect((await shown(page)).entering).toBe(true);
    await expect(page.locator("main .num").first()).toHaveText(value);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("nothing moves", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const value = (await page.locator("main .num").first().textContent())!;
    await tab(page, "/leagues").click();
    await page.waitForURL("**/leagues");
    expect(await shown(page)).toEqual({ entering: false, opacity: 1 });
    await tab(page, "/").click();
    await page.waitForURL((u) => u.pathname === "/");
    expect(await shown(page)).toEqual({ entering: false, opacity: 1 });
    expect(await page.locator("main .num").first().textContent()).toBe(value);
  });
});
