import { ASK_OPEN } from "../src/lib/assistant/open";
import { expect, test, type Page } from "@playwright/test";
import { checkShown, watchErrors } from "./helpers";
import { makeEntry } from "./team";

// Lot 11: the FPL ID is asked once and kept on the device; every page about the reader's team uses it.

const KEY = "fpl-edge:entry";
const saved = (page: Page) => page.evaluate((k) => window.localStorage.getItem(k), KEY);

/** /api/entry answers for the teams 123 and 456 only; returns the addresses asked for */
async function serve(page: Page) {
  const asked: string[] = [];
  const teams: Record<string, string> = { "123": "Test XI", "456": "Second XI" };
  await page.route(/\/api\/(entry|live|optimize|leagues)\b/, (r) => {
    const url = new URL(r.request().url()).pathname;
    asked.push(url);
    const id = url.split("/").pop()!;
    if (url.startsWith("/api/live/") && teams[id]) return r.fulfill({ json: {
      id: Number(id), team: teams[id], manager: "Manager", gw: 16, net: 46, points: 46, total: 1000,
      players: makeEntry(Number(id), teams[id]).squad.map((element, index) => ({
        id: element, name: "Player " + element, team: 1, pos: index === 0 ? "GKP" : index <= 4 ? "DEF" : index <= 8 ? "MID" : "FWD",
        points: 0, minutes: 0, bonus: 0, position: index + 1, counting: index < 11, mult: 1, state: "done", matches: [], breakdown: [],
      })), matches: [], history: [], leagues: [], counts: { done: 0, live: 0, upcoming: 0 },
      anyLive: false, finished: true, nextKickoff: null, updated: "2026-12-21T20:03:00Z",
    } });
    if (url.startsWith("/api/live/")) return r.fulfill({ status: 404, json: { error: "No FPL team with that ID." } });
    if (url.startsWith("/api/entry/") && teams[id]) return r.fulfill({ json: makeEntry(Number(id), teams[id]) });
    if (url.startsWith("/api/entry/")) return r.fulfill({ status: 404, json: { error: "No FPL team with that ID." } });
    return r.fulfill({ status: 502, json: { error: "Not part of this test." } });
  });
  return asked;
}

test("the ID form cannot submit before hydration", async ({ page }) => {
  let release!: () => void;
  const scripts = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/_next\/static\/.*\.js(?:\?|$)/, async (route) => {
    await scripts;
    await route.continue();
  });
  const field = page.getByLabel("Your FPL ID");
  const open = page.getByRole("button", { name: "View live score" });
  try {
    await page.goto("/", { waitUntil: "commit" });
    await expect(field).toBeDisabled();
    await expect(open).toBeDisabled();
  } finally {
    release();
  }
  await expect(field).toBeEnabled();
  await expect(open).toBeEnabled();
});

test("a first visit gives the ID on the home page, once", async ({ page }) => {
  const asked = await serve(page);
  await page.goto("/", { waitUntil: "networkidle" });
  const open = page.getByRole("button", { name: "View live score" });
  await expect(open).toBeInViewport({ratio: 1});
  await expect(page.locator("#captain")).toHaveCount(0);
  await page.getByRole("button", { name: "Where’s my ID?" }).click();
  await expect(page.getByText(/Paste your FPL Points/)).toBeVisible();
  const field = page.getByLabel("Your FPL ID");
  const alert = page.locator("p[role=alert]");

  await field.fill("my team");
  await open.click();
  await expect(alert).toContainText("Enter the number");
  expect(asked).toEqual([]);

  // a number FPL does not know is not remembered
  await field.fill("999");
  await open.click();
  await expect(alert).toContainText("No FPL team with that ID");
  expect(await saved(page)).toBeNull();

  await field.fill("123");
  await open.click();
  await page.waitForURL("**/live");
  expect(await saved(page)).toBe("123");
  await expect(page.locator("#live-team")).toHaveText("Test XI");
  expect(asked).toEqual(["/api/live/999", "/api/live/123"]);

  // Reopen in the same browser profile, without seeding an ID on the new page.
  const context = page.context();
  const { start_url } = await (await page.request.get("/manifest.webmanifest")).json();
  await page.close();
  const reopened = await context.newPage();
  const reads = await serve(reopened);
  await reopened.goto(start_url, { waitUntil: "commit" });
  await reopened.waitForURL("**/live");
  await expect(reopened.locator("#live-team")).toHaveText("Test XI");
  await expect(reopened.getByLabel("Your FPL ID")).toHaveCount(0);
  expect(reads).toEqual(["/api/live/123"]);
});

test("a non-team value in storage keeps onboarding available", async ({ page }) => {
  const asked = await serve(page);
  await page.addInitScript((k) => localStorage.setItem(k, "0"), KEY);
  await page.goto("/");
  await expect(page.getByLabel("Your FPL ID")).toBeVisible();
  expect(asked).toEqual([]);
});

test("a suspended standalone app resumes Live from Home unless changing teams", async ({ page }) => {
  await serve(page);
  await page.addInitScript((k) => {
    localStorage.setItem(k, "123");
    Object.defineProperty(navigator, "standalone", { value: true });
  }, KEY);
  await page.goto("/live");
  await expect(page.locator("#live-team")).toHaveText("Test XI");
  await page.getByRole("banner").getByRole("link", { name: /FPL Edge/ }).click();
  await expect(page.getByRole("link", { name: "View live score" })).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForURL("**/live");
  await page.getByRole("banner").getByRole("link", { name: /FPL Edge/ }).click();
  await page.getByRole("button", { name: "Change FPL ID" }).click();
  const input = page.getByLabel("Your FPL ID");
  await input.fill("456");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("link", { name: "View live score" })).toBeVisible();
  expect(await saved(page)).toBe("123");
});

test("the saved shortcut, changing teams and pasting an FPL Points link", async ({ page }) => {
  await serve(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, "123"), KEY);
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("#live-team")).toHaveText("Test XI");
  await page.getByRole("banner").getByRole("link", { name: /FPL Edge/ }).click();
  await page.getByRole("link", { name: "View live score" }).click();
  await page.waitForURL("**/live");
  await page.goBack();
  await page.getByRole("button", { name: "Change FPL ID" }).click();
  const field = page.getByLabel("Your FPL ID");
  await field.fill("999");
  await field.press("Enter");
  await expect(page.locator("p[role=alert]")).toContainText("No FPL team");
  expect(await saved(page)).toBe("123");
  await field.fill("https://fantasy.premierleague.com/entry/456/event/16");
  await field.press("Enter");
  await page.waitForURL("**/live");
  await expect(page.locator("#live-team")).toHaveText("Second XI");
  expect(await saved(page)).toBe("456");
});

test("leaving a slow lookup cancels the request without changing the saved team", async ({ page }) => {
  await page.route("**/api/live/123", () => {});
  await page.goto("/");
  const request = page.waitForRequest("**/api/live/123");
  await page.getByLabel("Your FPL ID").fill("123");
  await page.getByRole("button", { name: "View live score" }).click();
  const started = await request;
  const aborted = page.waitForEvent("requestfailed", { predicate: (r) => r === started, timeout: 5000 });
  await page.getByRole("link", { name: /Explore GW/ }).click();
  await page.waitForURL("**/explore");
  await aborted;
  expect(await saved(page)).toBeNull();
});

for (const path of ["/team", "/planner"]) {
  test(`${path} opens on the saved team`, async ({ page }) => {
    const errors = watchErrors(page);
    const asked = await serve(page);
    await page.addInitScript((k) => window.localStorage.setItem(k, "123"), KEY);
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Test XI" })).toBeVisible();
    await expect(page.getByLabel("Your FPL ID")).toHaveCount(0);
    expect(asked, "the slow transfer plan waits to be asked for").toEqual(["/api/entry/123"]);
    const pitch = page.locator(".turf").first().locator("..");
    if (path === "/planner") {
      await expect(pitch.locator("button[data-slot] [data-pitch-card]")).toHaveCount(15);
      await expect(pitch.getByRole("button", { name: /projected points, captain/ })).toHaveCount(1);
    } else {
      await expect(pitch.locator("a[href^='/players/'] [data-pitch-card]")).toHaveCount(15);
      await expect(pitch.getByRole("link", { name: /projected points, captain/ })).toHaveCount(1);
    }
    await checkShown(page, `${path} with a team`, errors);
  });
}

test("My team uses the captain threshold for each armband option", async ({ page }) => {
  const entry = makeEntry(123, "Test XI");
  // Supply a known probability independently of the rounded chart data.
  for (const player of Object.values(entry.detail!)) {
    for (const w of player.weeks) w.pblank = 0.465;
  }
  await page.route("**/api/entry/123", (r) => r.fulfill({ json: entry }));
  await page.addInitScript((k) => window.localStorage.setItem(k, "123"), KEY);
  await page.goto("/team");
  const options = page.getByRole("radiogroup", { name: "Captain" }).getByRole("radio");
  await expect(options).toHaveCount(4);
  await expect(options.filter({ hasText: "4 pts or fewer 47%" })).toHaveCount(4);
});

test("My team with a swap and two players compared", async ({ page }) => {
  const errors = watchErrors(page);
  await serve(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, "123"), KEY);
  await page.goto("/team", { waitUntil: "networkidle" });
  for (const n of [0, 1]) await page.getByRole("button", { name: "Compare", exact: true }).nth(n).click();
  await page.getByRole("button", { name: "Swap", exact: true }).first().click();
  await checkShown(page, "/team, choosing a replacement", errors);
  await page.locator("#swap-picker li button").first().click();
  await expect(page.locator("main")).toContainText("What if");
  await checkShown(page, "/team after a swap", errors);

  // a look at another page does not undo the swap
  await page.locator('nav a[href="/leagues"]:visible').first().click();
  await page.waitForURL("**/leagues");
  await page.locator('nav a[href="/team"]:visible').first().click();
  await page.waitForURL("**/team");
  await expect(page.getByRole("button", { name: "Undo all" })).toBeVisible();
});

test("a change of ID on one page is known on the others", async ({ page }) => {
  await serve(page);
  await page.goto("/team");
  await page.getByLabel("Your FPL ID").fill("123");
  await page.getByRole("button", { name: "Load my team" }).click();
  await expect(page.getByRole("heading", { name: "Test XI" })).toBeVisible();

  // the planner knows the team already
  const go = (href: string) => page.locator(`nav a[href="${href}"]:visible`).first().click();
  await go("/planner");
  await page.waitForURL("**/planner");
  const main = page.locator("main");
  await expect(main.getByRole("heading", { name: "Test XI" }).filter({ visible: true })).toBeVisible();

  const change = main.getByRole("button", { name: "Change FPL ID" }).filter({ visible: true });
  await change.click();
  await main.getByRole("button", { name: "Cancel" }).filter({ visible: true }).click();
  await change.click();
  await main.getByLabel("Your FPL ID").filter({ visible: true }).fill("456");
  await main.getByRole("button", { name: "Load my team" }).filter({ visible: true }).click();
  await expect(main.getByRole("heading", { name: "Second XI" }).filter({ visible: true })).toBeVisible();
  expect(await saved(page)).toBe("456");

  // back on My team, kept alive by the router: it follows
  await go("/team");
  await page.waitForURL("**/team");
  await expect(main.getByRole("heading", { name: "Second XI" }).filter({ visible: true }).first()).toBeVisible();
});

for (const path of ["/team", "/planner", ...(ASK_OPEN ? ["/ask"] : [])]) {
  test(`${path} opens a saved squad during an outage and recovers without changing ID`, async ({ page }) => {
    const data = makeEntry(123, "Cached XI");
    await page.clock.install({time: new Date("2027-01-01T20:00:00Z")});
    await page.addInitScript(({key, data}) => {
      localStorage.setItem(key, "123");
      localStorage.setItem("fpl-edge:team:last:v1", JSON.stringify({data, at:Date.now()}));
    }, {key: KEY, data});
    let requests = 0;
    await page.route("**/api/entry/123", r => ++requests === 1
      ? r.fulfill({status:502, json:{error:"Temporary outage"}})
      : r.fulfill({json:{...data, team:"Updated XI"}}));
    await page.goto(path);
    await expect(page.locator("main")).toContainText("Cached XI");
    await expect(page.locator("main")).toContainText("Retrying automatically");
    await page.clock.fastForward(5100);
    await expect(page.locator("main")).toContainText("Updated XI");
    await expect(page.locator("main")).not.toContainText("Retrying automatically");
    expect(await saved(page)).toBe("123");
    expect(requests).toBe(2);
  });
}

test("incomplete data cannot overwrite a valid squad or restore it past the deadline", async ({page}) => {
  const data = makeEntry(123, "Verified XI");
  await page.addInitScript(({key, data}) => {
    localStorage.setItem(key, "123");
    localStorage.setItem("fpl-edge:team:last:v1", JSON.stringify({data:{...data,validUntil:new Date(Date.now()-1000).toISOString()},at:Date.now()}));
  }, {key: KEY, data});
  await page.route("**/api/entry/123", r => r.fulfill({json:{ ...data, team:"Incomplete XI", squad:data.squad.slice(1) }}));
  await page.goto("/team");
  await expect(page.locator("main")).toContainText("Retrying automatically");
  await expect(page.locator("main")).not.toContainText("Verified XI");
  await expect(page.locator("main")).not.toContainText("Incomplete XI");
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("fpl-edge:team:last:v1")!).data.squad.length)).toBe(15);
});

test("a late My Team response cannot replace a different saved ID", async ({page}) => {
  await serve(page);
  await page.addInitScript(k => localStorage.setItem(k,"123"),KEY);
  let release = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/entry/123", async r => { await hold; await r.fulfill({json:makeEntry(123,"Slow XI")}); });
  const started = page.waitForRequest("**/api/entry/123");
  await page.goto("/team");
  await started;
  await page.evaluate(k => { localStorage.setItem(k,"456"); window.dispatchEvent(new Event("storage")); },KEY);
  await expect(page.locator("main")).toContainText("Second XI");
  const late = page.waitForResponse("**/api/entry/123");
  release();
  await late;
  await expect(page.locator("main")).not.toContainText("Slow XI");
  expect(await saved(page)).toBe("456");
});
