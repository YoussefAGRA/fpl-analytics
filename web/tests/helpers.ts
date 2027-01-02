import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

// Checks shared by the interface tests: every page renders, nothing overflows sideways, every target is at least
// 44 px, axe finds no WCAG 2.2 AA problem and the console stays clean.

const AXE = require.resolve("axe-core/axe.min.js");

/** console errors and uncaught exceptions while the page is open */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    // badges and player photos come from the Premier League's servers (photos through the image optimiser): their
    // outages are not ours
    const url = m.location().url;
    // the Web Analytics script only exists on Vercel: a local production server answers 404
    if (url.endsWith("/_vercel/insights/script.js")) return;
    if (m.type() === "error" && !url.includes("/_next/image") && !url.startsWith("https://resources.premierleague.com/")) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** interactive elements smaller than 44 px; links inside running text are exempt, as in WCAG 2.5.8 */
export function smallTargets(page: Page) {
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

export async function axeViolations(page: Page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join(", ")}`);
  });
}

export async function checkPage(page: Page, path: string) {
  const errors = watchErrors(page);
  const res = await page.goto(path, { waitUntil: "networkidle" });
  expect(res?.status(), `${path} status`).toBe(200);
  await expect(page.locator("h1").first()).toBeAttached();
  await checkShown(page, path, errors);
}

/** the checks of checkPage on a page already open and filled in (no overflow, 44 px targets, axe, clean console) */
export async function checkShown(page: Page, path: string, errors: string[]) {
  // against the screen itself, not innerWidth: a phone zooms out to fit what overflows, and innerWidth grows with it
  const screen = page.viewportSize()!.width;
  const overflow = (await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth))) - screen;
  expect(overflow, `${path} overflows sideways by ${overflow}px`).toBeLessThanOrEqual(0);
  expect(await smallTargets(page), `${path} targets under 44 px`).toEqual([]);
  expect(await axeViolations(page), `${path} accessibility`).toEqual([]);
  expect(errors, `${path} console errors`).toEqual([]);
}

/** sets the browser's clock to when the header's countdown is at its longest, "6d 22h 48m"; call it before opening a page */
export async function longestCountdown(page: Page) {
  const meta = JSON.parse(readFileSync(join(__dirname, "../data/meta.json"), "utf8"));
  const deadline = meta.deadlines[String(meta.state.next)] ?? meta.state.next_deadline;
  await page.clock.setFixedTime(new Date(deadline).getTime() - ((6 * 24 + 22) * 60 + 48) * 60_000);
}
