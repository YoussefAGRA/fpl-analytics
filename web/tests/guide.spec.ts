import { expect, test, type Page } from "@playwright/test";
import { checkShown, watchErrors } from "./helpers";

// Lot 17: the guide is a walk through a 3D stadium. The camera follows the scroll, labels hang in the stadium and open
// a pop-up; without WebGL, or with reduced motion, the same steps and words are all there.

// the scene never stops moving: a film of it would weigh more than the test, the page's own snapshots are enough
test.use({ trace: { mode: "retain-on-failure", screenshots: false } });

const STEPS = ["team", "captain", "transfers", "deadline", "live"];
const tour = (page: Page) => page.locator(".tour");

/** once what opens or closes a pop-up has played */
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));

/** once the page has stopped scrolling */
const stopped = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let [y, n] = [scrollY, 0];
        const look = () => {
          n = scrollY === y ? n + 1 : 0;
          y = scrollY;
          if (n > 15) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );

/** the labels of a step, once the camera has arrived */
async function arrive(page: Page, step: string) {
  const at = page.locator(`#${step}[data-arrived]`);
  await expect(at).toHaveCount(1, { timeout: 20_000 });
  return at.locator(".tour-word");
}

/** the three labels of a step are whole on the screen, clear of its text and of one another */
async function checkLabels(page: Page, step: string) {
  const { width, height } = page.viewportSize()!;
  const text = (await page.locator(`#${step} [data-text]`).boundingBox())!;
  const boxes = await page.locator(`#${step} .tour-word`).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes).toHaveLength(3);
  const over = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  for (const [k, b] of boxes.entries()) {
    const what = `${step}, label ${k + 1}`;
    expect(b.left, what).toBeGreaterThanOrEqual(0);
    expect(b.right, what).toBeLessThanOrEqual(width);
    expect(b.top, what).toBeGreaterThanOrEqual(0);
    expect(b.bottom, what).toBeLessThanOrEqual(height);
    expect(over(b, text), `${what} covers the text`).toBe(false);
    for (const other of boxes.slice(k + 1)) expect(over(b, other), `${what} covers another label`).toBe(false);
  }
}

test("five steps, each with its page, its way on and three words", async ({ page, request }) => {
  await page.goto("/guide");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your week in five steps");
  const pages: string[] = [];
  for (const [i, id] of STEPS.entries()) {
    const step = page.locator(`#${id}`);
    await expect(step.getByRole("heading", { level: 2 })).toBeAttached();
    const [open, on] = await step.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    pages.push(open);
    expect(on).toBe(`#${STEPS[i + 1] ?? "words"}`);
    await expect(step.locator(".tour-word")).toHaveCount(3);
  }
  for (const url of pages) expect((await request.get(url)).status(), url).toBe(200);
});

test("every word opens a card with a figure, and leads to the next one", async ({ page, request }) => {
  test.slow(); // fifteen cards, one after the other, on a machine without a graphics card
  const errors = watchErrors(page);
  await page.goto("/guide");
  const list = page.locator("#words").getByRole("button");
  const names = await list.allInnerTexts();
  expect(names).toHaveLength(15);
  await list.first().click();
  const card = page.getByRole("dialog");
  const links = new Set<string>();
  for (const [i, name] of names.entries()) {
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(name);
    expect((await card.locator(".word-figure").innerHTML()).length, `${name} has a figure`).toBeGreaterThan(80);
    links.add((await card.getByRole("link").first().getAttribute("href"))!);
    if (i === 0) {
      await settled(page);
      await checkShown(page, "the first word", errors);
    }
    if (i < names.length - 1) await card.getByRole("button", { name: `Next: ${names[i + 1]}` }).click();
  }
  await expect(card.getByRole("button", { name: /^Next/ })).toHaveCount(0);
  for (const url of links) expect((await request.get(url)).status(), url).toBe(200);
  // closed, the reader is back where the first card was opened
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(list.first()).toBeFocused();
});

test.describe("with motion", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the camera follows from step to step, and its labels stay on the screen, clear of the text", async ({ page }) => {
    test.slow();
    const errors = watchErrors(page);
    await page.goto("/guide");
    await expect(tour(page)).toHaveAttribute("data-mode", "3d", { timeout: 20_000 });
    await page.getByRole("link", { name: "Start the tour" }).click();
    for (const [i, step] of STEPS.entries()) {
      const labels = await arrive(page, step);
      await expect(page.locator('.tour-rail [aria-current="step"]')).toHaveAttribute("href", `#${step}`);
      // the labels glide to their place
      await page.waitForTimeout(600);
      await checkLabels(page, step);
      if (i === 1) {
        await labels.first().click();
        await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Captain points");
        await page.keyboard.press("Escape");
        await expect(labels.first()).toBeFocused();
      }
      if (i < STEPS.length - 1) await page.locator(`#${step}`).getByRole("link", { name: /^Next/ }).click();
    }
    await page.getByRole("button", { name: "Shoot again" }).click();
    await stopped(page);
    await checkShown(page, "the last step", errors);
    // the steps leave with the stadium: nothing of them lies over the list of words
    await page.locator("#live").getByRole("link", { name: "All the words" }).click();
    await stopped(page);
    const rail = (await page.locator(".tour-rail > div").boundingBox())!;
    const list = (await page.locator("#words").boundingBox())!;
    expect(rail.y + rail.height).toBeLessThanOrEqual(list.y);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the camera cuts from one still view to the next", async ({ page }) => {
    await page.goto("/guide");
    await expect(tour(page)).toHaveAttribute("data-mode", "still", { timeout: 20_000 });
    await page.getByRole("link", { name: "Start the tour" }).click();
    const labels = await arrive(page, "team");
    const where = () => labels.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().x)));
    const before = await where();
    await page.waitForTimeout(800);
    expect(await where(), "nothing sways").toEqual(before);
    await expect(page.getByRole("button", { name: "Shoot again" })).toHaveCount(0);
  });
});

test.describe("on a phone on its side", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 844, height: 390 } });

  test("the stadium stands beside the text, and a pop-up fits the screen", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a computer is never that short");
    await page.goto("/guide");
    await expect(tour(page)).toHaveAttribute("data-mode", "still", { timeout: 20_000 });
    await page.getByRole("link", { name: "Start the tour" }).click();
    for (const [i, step] of STEPS.entries()) {
      await arrive(page, step);
      await page.waitForTimeout(300);
      await checkLabels(page, step);
      if (i < STEPS.length - 1) await page.locator(`#${step}`).getByRole("link", { name: /^Next/ }).click();
    }
    await page.locator("#live .tour-word").first().click();
    await settled(page);
    const card = (await page.locator(".word-card").boundingBox())!;
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.height).toBeLessThanOrEqual(390);
  });
});

test("without 3D the guide is a plain page with the same words", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof get;
  });
  const errors = watchErrors(page);
  await page.goto("/guide");
  await expect(tour(page)).toHaveAttribute("data-mode", "flat");
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("link", { name: "Start the tour" }).click();
  await stopped(page);
  await page.locator("#team").getByRole("button", { name: "FPL ID" }).click();
  await expect(page.getByRole("dialog")).toContainText("1234567");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await stopped(page);
  await checkShown(page, "the plain guide", errors);
});
