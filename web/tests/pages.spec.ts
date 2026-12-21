import { expect, test, type Page } from "@playwright/test";

// Every section of the site, on a phone (375 px) and a desktop: it renders, nothing overflows sideways, every target
// is at least 44 px, axe finds no WCAG 2.2 AA problem and the console stays clean.

const SECTIONS = ["/", "/captain", "/planner", "/scout", "/teams", "/backtest", "/team"];
const AXE = require.resolve("axe-core/axe.min.js");

/** console errors and uncaught exceptions while the page is open */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    // badges and player photos come from the Premier League's servers (photos through the image optimiser): their
    // outages are not ours
    const url = m.location().url;
    if (m.type() === "error" && !url.includes("/_next/image") && !url.startsWith("https://resources.premierleague.com/")) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** interactive elements smaller than 44 px; links inside running text are exempt, as in WCAG 2.5.8 */
function smallTargets(page: Page) {
  return page.evaluate(() => {
    const sel = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=radio], [role=tab], [role=checkbox], [role=switch]";
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // not shown, or visually hidden for screen readers
      if (el.matches("input[type=radio], input[type=checkbox]") && el.closest("label")) continue; // the label is the target
      const inline = getComputedStyle(el).display === "inline" && el.closest("p, li, dd, figcaption");
      if (inline) continue;
      if (r.height < 44 || r.width < 44) {
        const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
        out.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return out;
  });
}

async function axeViolations(page: Page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join(", ")}`);
  });
}

async function checkPage(page: Page, path: string) {
  const errors = watchErrors(page);
  const res = await page.goto(path, { waitUntil: "networkidle" });
  expect(res?.status(), `${path} status`).toBe(200);
  await expect(page.locator("h1").first()).toBeAttached();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${path} overflows sideways by ${overflow}px`).toBeLessThanOrEqual(0);
  expect(await smallTargets(page), `${path} targets under 44 px`).toEqual([]);
  expect(await axeViolations(page), `${path} accessibility`).toEqual([]);
  expect(errors, `${path} console errors`).toEqual([]);
}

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
