import { expect, test, type Page } from "@playwright/test";
import { ASK_OPEN } from "../src/lib/assistant/open";
import { checkPage, checkShown, watchErrors } from "./helpers";
import { makeEntry, snapshot } from "./team";

// Lot 20: the assistant's page. FPL and the optimiser are mocked: nothing leaves the test.

const gws = snapshot().horizon;
const entry = makeEntry(1234567, "Ask Me FC");

async function mock(page: Page, saved: boolean) {
  const solved: Record<string, unknown>[] = [];
  await page.route("**/api/entry/*", (r) => r.fulfill({ json: entry }));
  await page.route("**/api/optimize", async (r) => {
    solved.push(r.request().postDataJSON());
    await r.fulfill({ json: { status: "optimal", gws, plan: gws.map((gw) => ({ gw, in: [], out: [], hits: 0 })), total_xp: 300, hits: 0, seconds: 1 } });
  });
  if (saved) await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "1234567"));
  return solved;
}
const shot = (page: Page, name: string, mobile: boolean) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${mobile ? "phone" : "desktop"}.png` }) : null);

/** once the page has scrolled to the new question */
async function settled(page: Page, name: string, mobile: boolean) {
  await page.waitForTimeout(700);
  await shot(page, name, mobile);
}
/** at the end of the page, where the box no longer floats over the answer */
async function checkEnd(page: Page, what: string, errors: string[]) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await checkShown(page, what, errors);
}

test("under maintenance: a notice, other pages to go to, and no way in from My team", async ({ page, isMobile }) => {
  test.skip(ASK_OPEN, "the assistant is open");
  await checkPage(page, "/ask");
  await expect(page.getByRole("heading", { name: "Under maintenance" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  expect(await page.getByRole("main").getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["/captain", "/planner", "/scout", "/teams"]);
  await shot(page, "maintenance", isMobile);
  await mock(page, true);
  await page.goto("/team", { waitUntil: "networkidle" });
  await expect(page.getByRole("main").locator('a[href="/ask"]')).toHaveCount(0);
});

test.describe("the open assistant", () => {
test.skip(!ASK_OPEN, "under maintenance (src/lib/assistant/open.ts)");

test("a conversation with a saved team", async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  const solved = await mock(page, true);
  await page.goto("/ask", { waitUntil: "networkidle" });
  await expect(page.getByText("Ask Me FC")).toBeVisible();
  await checkShown(page, "/ask", errors);
  await shot(page, "ask-1", isMobile);

  const log = page.getByRole("log");
  const box = page.getByRole("textbox", { name: "Ask a question" });
  await page.getByRole("button", { name: "Who should I captain?" }).click();
  await expect(log.getByRole("heading", { name: /captain/i })).toBeVisible();
  await expect(log.getByRole("link").first()).toHaveAttribute("href", /\/players\/\d+/);
  await settled(page, "ask-2", isMobile);
  await checkEnd(page, "a captain answer", errors);

  // the question is answered in its own language, and the page follows it
  await box.fill("Quels transferts faire ?");
  await box.press("Enter");
  await expect(log.getByRole("heading", { name: "Garde ton transfert cette journée" })).toBeVisible();
  expect(solved).toHaveLength(1);
  expect(solved[0]).toMatchObject({ squad: entry.squad, bank: entry.bank, ft: entry.ft, max_hits: 2 });
  await expect(page.getByRole("textbox", { name: "Ask a question" })).toHaveValue("");
  await settled(page, "ask-3", isMobile);
  await checkEnd(page, "a transfer answer", errors);

  await page.getByRole("textbox").fill("quelle équipe a le meilleur calendrier ?");
  await page.keyboard.press("Enter");
  await expect(log.getByRole("heading", { name: /calendrier le plus facile/ })).toBeVisible();
  await settled(page, "ask-4", isMobile);
  // the question sits at the top of the screen, the box still within reach
  const top = await log.getByText("quelle équipe a le meilleur calendrier ?").evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(200);
  await expect(page.getByRole("textbox")).toBeInViewport();
  await checkEnd(page, "a fixtures answer", errors);
});

test("a question about the reader's team asks for the ID, then answers it", async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await mock(page, false);
  await page.goto("/ask", { waitUntil: "networkidle" });
  const box = page.getByRole("textbox", { name: "Ask a question" });
  await box.fill("Rate my team");
  await box.press("Enter");
  const log = page.getByRole("log");
  await expect(log.getByRole("heading", { name: "I need your team for that" })).toBeVisible();
  await settled(page, "ask-5", isMobile);
  await checkEnd(page, "the ID form in a conversation", errors);
  await log.getByRole("textbox", { name: "Your FPL ID" }).fill("1234567");
  await log.getByRole("button", { name: "Answer with my team" }).click();
  await expect(log.getByRole("heading", { name: /out of 20/ })).toBeVisible();
  await expect(log.getByText("Rate my team")).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("fpl-edge:entry"))).toBe("1234567");
});

test("when it hesitates it offers questions; when the optimiser is down it says so", async ({ page }) => {
  await mock(page, true);
  await page.unroute("**/api/optimize");
  await page.route("**/api/optimize", (r) => r.fulfill({ status: 500, json: { error: "The optimiser failed." } }));
  await page.goto("/ask", { waitUntil: "networkidle" });
  const log = page.getByRole("log");
  await page.getByRole("textbox").fill("est-ce que je dois paniquer");
  await page.keyboard.press("Enter");
  await expect(log.getByRole("heading", { name: "Je ne suis pas sûr d’avoir compris" })).toBeVisible();
  await log.getByRole("button").first().click();
  await expect(log.getByRole("heading")).toHaveCount(2);

  await page.getByRole("textbox").fill("What transfers should I make?");
  await page.keyboard.press("Enter");
  await expect(log.getByRole("heading", { name: "I could not work that out" })).toBeVisible();
  await expect(log.getByText("The optimiser failed.").last()).toBeVisible();
});

test.describe("a browser set to French", () => {
  test.use({ locale: "fr-FR" });
  test("the page stays in English, a French question still gets a French answer", async ({ page }) => {
    await mock(page, true);
    await page.goto("/ask", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "For example" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Who should I captain?" })).toBeVisible();
    await page.getByRole("button", { name: "Rate my team" }).click();
    await expect(page.getByRole("heading", { name: /out of 20/ })).toBeVisible();
    await page.getByRole("textbox", { name: "Ask a question" }).fill("Qui mettre capitaine ?");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /capitaine pour la journée/ })).toBeVisible();
    await expect(page.getByPlaceholder("Ask a question")).toBeVisible();
  });
});

test("My team leads to it", async ({ page }) => {
  await mock(page, true);
  await page.goto("/team");
  await page.getByRole("link", { name: /ask a question about your team/ }).click();
  await page.waitForURL("**/ask");
  await expect(page.getByRole("heading", { name: "Ask Edge" })).toBeVisible();
});
});
