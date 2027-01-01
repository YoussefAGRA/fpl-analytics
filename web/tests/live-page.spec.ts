import { expect, test } from "@playwright/test";
import type { LivePlayer, LiveView } from "../src/lib/live";
import { checkShown, watchErrors } from "./helpers";
import { makeEntry } from "./team";

// The Live page (lot 8) with a made-up team, served in place of the FPL API: nothing leaves the test.

test.beforeEach(async ({ page }) => {
  await page.route("**/api/ranks/*", route => route.fulfill({ json: {} }));
});

const ARS = 3, LIV = 14, MCI = 43, CHE = 8, NEW = 4, AVL = 7;
const M = { ars_liv: 1, mci_che: 2, new_avl: 3 };
const at = (team: number) => (team === ARS || team === LIV ? [M.ars_liv] : team === MCI || team === CHE ? [M.mci_che] : [M.new_avl]);

function player(position: number, name: string, pos: LivePlayer["pos"], team: number, over: Partial<LivePlayer> = {}): LivePlayer {
  const state = team === ARS || team === LIV ? "done" : team === MCI || team === CHE ? "live" : "upcoming";
  return { id: position, name, pos, team, photo: "", position, counting: position <= 11, mult: position <= 11 ? 1 : 0, captain: false, vice: false,
    points: 0, bonus: 0, minutes: state === "upcoming" ? 0 : 90, state, sub: null, breakdown: [], matches: at(team), ...over };
}

const players: LivePlayer[] = [
  player(1, "Keeper A", "GKP", ARS, { points: 6, breakdown: [{ stat: "minutes", value: 90, points: 2 }, { stat: "clean_sheets", value: 1, points: 4 }] }),
  player(2, "Back A", "DEF", ARS, { points: 6 }),
  player(3, "Back B", "DEF", LIV, { minutes: 0, counting: false, mult: 0, sub: "out" }),
  player(4, "Back C", "DEF", MCI, { points: 2, minutes: 63 }),
  player(5, "Mid A", "MID", CHE, { points: 1, minutes: 63, bonus: 1 }),
  player(6, "Mid B", "MID", ARS, { points: 13, vice: true, breakdown: [{ stat: "goals_scored", value: 1, points: 5 }, { stat: "assists", value: 1, points: 3 }] }),
  player(7, "Mid C", "MID", NEW),
  player(8, "Mid D", "MID", AVL),
  player(9, "Fwd A", "FWD", MCI, { points: 9, minutes: 63, captain: true, mult: 2, bonus: 3 }),
  player(10, "Fwd B", "FWD", LIV, { points: 2 }),
  player(11, "Fwd C", "FWD", NEW),
  player(12, "Keeper B", "GKP", AVL),
  player(13, "Back D", "DEF", CHE, { points: 2, minutes: 63, counting: true, mult: 1, sub: "in" }),
  player(14, "Mid E", "MID", LIV, { points: 1, minutes: 12 }),
  player(15, "Fwd D", "FWD", MCI, { points: 1, minutes: 20 }),
];

const view: LiveView = {
  transfers: 3, leagues: [], history: [{ gw: 15, rank: 120000, gw_rank: 76543, transfers: 1, cost: 0, points: 52, chip: "bboost" }],
  gw: 16, id: 123, team: "Test XI", manager: "Test Manager", chip: null, hits: 4, points: 50, net: 46, benchPoints: 2, total: 1046,
  rank: 123456, gwRank: 98765, rankGw: 16, rankCheckedAt: "2026-12-21T20:02:00Z", counts: { done: 4, live: 4, upcoming: 3 }, pending: false, players,
  matches: [
    { id: M.ars_liv, home: ARS, away: LIV, kickoff: "2026-12-19T12:30:00Z", state: "done", minutes: 90, score: [2, 1] },
    { id: M.mci_che, home: MCI, away: CHE, kickoff: "2026-12-21T19:00:00Z", state: "live", minutes: 63, score: [1, 0] },
    { id: M.new_avl, home: NEW, away: AVL, homeDifficulty: 2, awayDifficulty: 4, kickoff: "2026-12-21T21:00:00Z", state: "upcoming", minutes: 0, score: null },
  ],
  anyLive: true, nextKickoff: "2026-12-21T21:00:00Z", finished: false, updated: "2026-12-21T20:03:00Z",
};

test("a team's live gameweek", async ({ page }) => {
  const errors = watchErrors(page);
  await page.route("**/api/live/*", (r) => r.fulfill({ json: view }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live", { waitUntil: "networkidle" });
  const head = page.locator("section", { has: page.locator("#live-team") });
  await expect(head).toContainText("Test XI");
  await expect(head).toContainText("46");
  await expect(head).toContainText("after a 4-point hit (50 before it)");
  await expect(head).toContainText("4 played");
  await expect(head).toContainText("4 playing now");
  await expect(head).toContainText("3 still to play");
  await expect(page.getByRole("region", { name: "Points table" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Fwd A.*captain.*18 points/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Back D.*came on/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Back B.*went off/ })).toBeVisible();
  await expect(page.locator("#live-matches")).toContainText("Live 63'");
  const cards = page.locator("[data-pitch-card]");
  await expect(cards).toHaveCount(15);
  const captain = cards.filter({ hasText: "Fwd A" });
  await expect(captain.getByText("18", { exact: true })).toBeVisible();
  await expect(captain.getByText("Live 63'", { exact: true })).toBeVisible();
  await expect(cards.filter({ hasText: "Back D" }).getByText("On", { exact: true })).toBeVisible();
  await expect(cards.filter({ hasText: "Back B" }).getByText("Off", { exact: true })).toBeVisible();
  await expect(cards.filter({ hasText: "Mid C" }).locator('[data-difficulty="2"]')).toHaveText("AVL (H)");
  await expect(cards.filter({ hasText: "Keeper B" }).locator('[data-difficulty="4"]')).toHaveText("NEW (A)");
  await expect(captain.locator("[data-difficulty]")).toHaveCount(0);
  await expect(captain.locator('[data-event="bonus"][data-provisional]')).toHaveText("3");
  await expect(cards.filter({ hasText: "Mid A" }).locator('[data-event="bonus"]')).toHaveText("1");
  await expect(cards.locator('[data-event="clean_sheets"]')).toHaveCount(1);
  await checkShown(page, "/live with a team", errors);
  await captain.click();
  const details = page.getByRole("dialog", { name: "Fwd A" });
  await expect(details).toContainText("Bonus (provisional)");
  await expect(details).toContainText("9 × 2");
  await checkShown(page, "Live player details", errors);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
});

test("an FPL error is shown, not swallowed", async ({ page }) => {
  await page.route("**/api/live/*", (r) => r.fulfill({ status: 404, json: { error: "No FPL team with that ID, or it has no team for this gameweek." } }));
  await page.goto("/live");
  await page.getByLabel("Your FPL ID").fill("999");
  await page.getByRole("button", { name: "Show live points" }).click();
  // (Next's route announcer is an alert too)
  await expect(page.locator("p[role=alert]")).toContainText("No FPL team with that ID");
});

test("one refusal from FPL does not end the updates", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/live/*", (r) => {
    calls += 1;
    if (calls === 2) return r.fulfill({ status: 502, json: { error: "The FPL website did not answer." } });
    return r.fulfill({ json: { ...view, points: calls === 1 ? 50 : 55, net: calls === 1 ? 46 : 51 } });
  });
  await page.clock.install({ time: new Date(view.updated) });
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  await page.clock.runFor(1000);
  const head = page.locator("section", { has: page.locator("#live-team") });
  await expect(head).toContainText("46");
  await page.clock.runFor(16_000);
  await expect(page.locator("p[role=alert]")).toContainText(/Showing GW16 scores saved .*Retrying automatically/);
  await expect(head).toContainText("46"); // the last figures stay
  await page.clock.runFor(16_000);
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
  await page.clock.runFor(2000); // the figures count up
  await expect(head).toContainText("51");
});

test("the newest official ranks follow the same team between My Team and Live", async ({ page }) => {
  const team = makeEntry(123, "Test XI");
  const gw = team.history!.at(-1)!.gw;
  const old = { ...team.summary!, rank: 3373216, gwRank: 5067367, points: 904 };
  const fresh = { ...view, gw, rankGw: gw, rank: 3373205, gwRank: 5067296, total: 904 };
  await page.route("**/api/entry/123", (r) => r.fulfill({ json: { ...team, summary: old } }));
  await page.route("**/api/live/123", (r) => r.fulfill({ json: fresh }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/team");
  const panel = page.locator('section[aria-labelledby="team-h"]:visible');
  await expect(panel).toContainText("3,373,216");
  const nav = page.locator('nav[aria-label="Main"]:visible');
  await nav.getByRole("link", { name: "Live" }).click();
  const live = page.locator('section[aria-labelledby="live-team"]:visible');
  await expect(live).toContainText("3,373,205");
  await expect(live).toContainText("5,067,296");
  await live.locator("summary").click();
  const checked = await live.getByText(/FPL · checked/).first().innerText();
  await nav.getByRole("link", { name: "My team" }).click();
  await expect(panel).toContainText("3,373,205");
  await expect(panel).toContainText(checked);
  await panel.getByRole("button", { name: /Overall rank/ }).click();
  await expect(page.getByRole("dialog")).toContainText("3,373,205");
  await page.keyboard.press("Escape");
  await expect(page.locator("#season tbody tr").first()).toContainText("5,067,296");
  await expect(page.locator("#season tbody tr").first()).toContainText("3,373,205");
  // An older server response must not roll the displayed rank back.
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reload", exact: true })).toBeEnabled();
  await expect(panel).toContainText("3,373,205");
});

test("an unpublished rank stays pending instead of showing a past gameweek", async ({ page }) => {
  const team = makeEntry(123, "Test XI");
  team.summary!.rank = null;
  await page.route("**/api/entry/123", (r) => r.fulfill({ json: team }));
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, rank: null, rankGw: view.gw - 1 } }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/team");
  await expect(page.locator('section[aria-labelledby="team-h"]')).toContainText("Awaiting FPL");
  await page.locator('nav[aria-label="Main"]:visible').getByRole("link", { name: "Live" }).click();
  const live = page.locator('section[aria-labelledby="live-team"]:visible');
  await expect(live.getByText("Awaiting FPL")).toHaveCount(2);
  await expect(live).not.toContainText("98,765");
});

test("rank history, transfer comparisons and live league selection", async ({ page }) => {
  const errors = watchErrors(page);
  const leagues = [{ id: 7, name: "Friends" }, { id: 8, name: "Family" }];
  const team = {
    ...view, read: true, lastRank: 2, liveRank: 1, monthTotal: 230, chip: "3xc",
    captain: { name: "Fwd A", upcoming: true },
  };
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, leagues } }));
  await page.route("**/api/league/*", (r) => r.fulfill({ json: {
    gw: view.gw, name: "Friends", month: "December", teams: r.request().url().includes("/7?") ? [team] : [{ ...team, monthTotal: 190 }],
  } }));
  const pair = (a: number, b: number) => ({ out: { name: "Sold", points: a, photo: "" }, in: { name: "Bought", points: b, photo: "" } });
  await page.route("**/api/live/123/transfers?gw=16", (r) => r.fulfill({ json: [pair(2, 0), pair(3, 1), pair(9, 0)] }));
  await page.route("**/api/live/123/transfers?gw=15", (r) => r.fulfill({ json: [pair(1, 7)] }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const me = page.locator("tr[data-mine]");
  await expect(me).toContainText("230");
  await expect(me).toContainText("TC");
  await expect(me).toContainText("Fwd A");
  await checkShown(page, "live standings", errors);
  await page.getByRole("combobox", { name: "Mini-league" }).selectOption("8");
  await expect(me).toContainText("190");
  await expect(page.evaluate(() => localStorage.getItem("fpl-edge:league"))).resolves.toBe("8");
  await page.getByRole("button", { name: /Overall rank/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("3,456");
  await expect(dialog).toContainText("BB");
  await checkShown(page, "season history", errors);
  await dialog.getByRole("button", { name: /GW15 transfers/ }).click();
  await expect(dialog).toContainText("+6 pts");
  await dialog.getByRole("button", { name: "Back to history" }).click();
  await expect(dialog).toContainText("Season history");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Transfers/ }).click();
  await expect(dialog).toContainText("-17 pts");
  await checkShown(page, "transfers", errors);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

test("a partial transfer feed never produces a misleading difference", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, history: null } }));
  await page.route("**/api/live/123/transfers?gw=16", (r) => r.fulfill({ json: [] }));
  await page.goto("/live");
  await page.getByRole("button", { name: /^Transfers/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Retry");
  await expect(page.getByText("Net difference")).toHaveCount(0);
});

test("Free Hit shows final changes even when the official transfer count is zero", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, hits: 0, transfers: 0, chip: "freehit" } }));
  await page.route("**/api/live/123/transfers?gw=16", (r) => r.fulfill({ json: [{
    out: { name: "Sold", points: 2, photo: "" }, in: { name: "Bought", points: 8, photo: "" },
  }] }));
  await page.goto("/live");
  await page.getByRole("button", { name: /^Transfers/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Free Hit · 1 move");
  await expect(page.getByRole("dialog")).toContainText("GW15 to GW16 · GW16 points");
  await expect(page.getByRole("dialog")).toContainText("+6 pts");
});

test("chips stay under GW net and a league squad opens without switching the saved team", async ({ page }) => {
  const errors = watchErrors(page);
  const own = { ...view, leagues: [{ id: 7, name: "Friends" }] };
  const rival = {
    ...view, id: 456, team: "Away XI", manager: "Away Manager", chip: "wildcard",
    transfers: 0, hits: 0, rank: 43210, total: 1054,
    players: players.map((p) => p.captain ? { ...p, name: "Away Forward" } : p),
  };
  const row = { read: true, lastRank: 2, liveRank: 1, monthTotal: 230, captain: { name: "Fwd A", upcoming: true } };
  let reads = 0;
  await page.route("**/api/live/123", (r) => r.fulfill({ json: own }));
  await page.route("**/api/league/*", (r) => r.fulfill({ json: {
    gw: view.gw, name: "Friends", teams: [
      { ...own, ...row },
      { ...rival, ...row, liveRank: 2, captain: { name: "Away Forward", upcoming: true } },
    ],
  } }));
  await page.route("**/api/live/456", (r) => { reads++; return r.fulfill({ json: rival }); });
  await page.route("**/api/live/456/transfers?gw=16", (r) => r.fulfill({ json: [{
    out: { name: "Sold", points: 2, photo: "" }, in: { name: "Bought", points: 7, photo: "" },
  }] }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const table = page.getByRole("table", { name: /Friends live standings/ });
  const button = table.getByRole("button", { name: /Away XI/ });
  await expect(button).toBeVisible();
  await expect(table.locator("tbody tr").last().locator("td").nth(3)).toContainText("WC");
  const bands = await table.getByLabel("Captain still to start").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
  expect(bands).toHaveLength(2);
  expect(bands[0]).toBe(bands[1]);
  expect(reads).toBe(0);
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const desktop = page.viewportSize()!.width >= 1024;
  const squad = page.getByRole(desktop ? "region" : "dialog", { name: "Away XI" });
  await expect(squad.locator("[data-pitch-card]")).toHaveCount(15);
  await squad.locator("[data-pitch-card]").first().click();
  await page.getByRole("button", { name: "Close player details" }).click();
  await expect(squad).toBeVisible();
  await expect(squad.getByRole("img", { name: /Away Forward.*18 points/ })).toBeVisible();
  await expect(squad).toContainText("1,054");
  if (desktop) {
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(table).toBeHidden();
    const home = page.getByRole("region", { name: "Test XI" });
    const left = (await home.locator(".turf").boundingBox())!;
    const right = (await squad.locator(".turf").boundingBox())!;
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(left.y).toBeCloseTo(right.y, 0);
    expect(left.width).toBeCloseTo(right.width, 0);
    await expect(home.locator("[data-pitch-card]")).toHaveCount(15);
    await home.getByRole("button", { name: /Overall rank/ }).click();
    await expect(page.getByRole("dialog", { name: "Season history" })).toContainText("123,456");
    await page.keyboard.press("Escape");
  }
  await checkShown(page, "mini-league squad", errors);
  await squad.getByRole("button", { name: /Overall rank/ }).click();
  await expect(page.getByRole("dialog", { name: "Season history" })).toContainText("43,210");
  await page.keyboard.press("Escape");
  await squad.getByRole("button", { name: /^Transfers/ }).click();
  await expect(page.getByRole("dialog", { name: /GW16 transfers/ })).toContainText("+5 pts");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  if (desktop) {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("dialog", { name: "Away XI" })).toBeVisible();
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(squad).toBeVisible();
    await expect(squad.locator("[data-pitch-card]").last()).toBeInViewport();
  }
  await squad.getByRole("button", { name: desktop ? "Standings" : "Close squad" }).click();
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport();
  expect(await page.evaluate(() => localStorage.getItem("fpl-edge:entry"))).toBe("123");
  await expect(page.locator("#live-team")).toHaveText("Test XI");
  // The whole row is a target, even the total. Own squad reuses the current data.
  const ownRow = table.locator("tr[data-mine]");
  const { width, height } = (await ownRow.boundingBox())!;
  await ownRow.click({ position: { x: width - 15, y: height / 2 } });
  await expect(page.getByRole("dialog", { name: "Test XI" })).toContainText("1,046");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(reads).toBe(1);
});

test("a failed squad load can be retried without losing the standings", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "123"));
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, leagues: [{ id: 7, name: "Friends" }] } }));
  const rival = { ...view, id: 456, team: "Visitors", chip: "freehit" };
  await page.route("**/api/league/*", (r) => r.fulfill({ json: { gw: view.gw, teams: [{ ...rival, read: true }] } }));
  await page.route("**/api/live/456", (r) => r.fulfill({ json: rival }));
  await page.route("**/api/live/456", (r) => r.fulfill({ status: 502, json: {} }), { times: 1 });
  await page.goto("/live");
  await page.getByRole("button", { name: /Visitors/ }).click();
  const panel = page.getByRole(page.viewportSize()!.width >= 1024 ? "region" : "dialog", { name: "Visitors" });
  await panel.getByRole("button", { name: "Retry" }).click();
  await expect(panel).toContainText("Free Hit");
  await panel.getByRole("button", { name: /Overall rank/ }).focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.locator("#live-team")).toHaveText("Test XI");
});

test("live rows spread two forwards out and still fit five midfielders", async ({ page, isMobile }) => {
  const lineup = players.map((p) => p.id === 11 ? { ...p, pos: "MID", name: "Mid F" } : p);
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, players: lineup } }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const field = page.locator(".turf");
  await expect(field.locator("[data-pitch-card]")).toHaveCount(11);
  for (const width of isMobile ? [390, 320] : [1366, 1024]) {
    await page.setViewportSize({ width, height: isMobile ? 844 : 768 });
    const rows = await field.evaluate((pitch) => {
      const bounds = pitch.getBoundingClientRect();
      return [...pitch.children].map((row) => [...row.querySelectorAll("[data-pitch-card]")].map((card) => {
        const box = card.getBoundingClientRect();
        return { left: box.left - bounds.left, right: box.right - bounds.left, width: box.width, pitch: bounds.width };
      }));
    });
    expect(rows.map((r) => r.length)).toEqual([1, 3, 5, 2]);
    for (const row of rows) {
      expect(row[0].left).toBeGreaterThan(0);
      expect(row.at(-1)!.right).toBeLessThan(row[0].pitch);
      for (let i = 1; i < row.length; i++) expect(row[i].left - row[i - 1].right).toBeGreaterThan(5);
    }
    const [first, second] = rows[3];
    expect(second.left - first.right).toBeGreaterThan(first.pitch * 0.15);
    // 77, not 78: the scrollbar keeps its room (lot 23), as it always took on a Windows laptop
    expect(first.width).toBeGreaterThanOrEqual(Math.min(77, first.pitch * 0.2));
  }
});

test("a packed card preserves the bonus, armband and return counts beside a second fixture", async ({ page, isMobile }) => {
  const lineup = players.map((p) => {
    if (p.id === 11) return { ...p, pos: "MID" };
    if (p.id === 6) return {
      ...p, points: 19, matches: [M.ars_liv, 4], state: "upcoming",
      breakdown: [
        { stat: "minutes", value: 90, points: 2 }, { stat: "goals_scored", value: 2, points: 10 },
        { stat: "assists", value: 1, points: 3 }, { stat: "clean_sheets", value: 1, points: 1 },
        { stat: "defensive_contribution", value: 12, points: 2 }, { stat: "bonus", value: 2, points: 2 },
        { stat: "yellow_cards", value: 1, points: -1 },
      ],
    };
    if (p.id === 5) return { ...p, breakdown: [{ stat: "defensive_contribution", value: 3, points: 0 }] };
    return p;
  });
  const matches = [...view.matches, { ...view.matches[2], id: 4, home: ARS, homeDifficulty: null }];
  await page.route("**/api/live/123", (r) => r.fulfill({ json: { ...view, players: lineup, matches } }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 800 });
  await page.goto("/live");
  const card = page.locator("[data-pitch-card]").filter({ hasText: "Mid B" });
  await expect(card.locator("[data-event]")).toHaveCount(5);
  await expect(card.locator('[data-event="bonus"]:not([data-provisional])')).toHaveText("2");
  await expect(card.locator('[data-event="goals_scored"] small')).toHaveText("2");
  await expect(card.locator('[data-event="defensive_contribution"]')).toHaveText("DC");
  await expect(page.locator('[data-event="defensive_contribution"]')).toHaveCount(1);
  await expect(card.locator('[data-difficulty="unknown"]')).toHaveText("AVL (H)");
  await expect(card.getByText("19", { exact: true })).toBeVisible();
  const overlaps = await card.evaluate((el) => {
    const boxes = [...el.querySelectorAll("[data-role],[data-event]")].map((node) => node.getBoundingClientRect());
    return boxes.some((a, i) => boxes.slice(i + 1).some((b) =>
      a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left));
  });
  expect(overlaps).toBe(false);
  await card.click();
  const details = page.getByRole("dialog", { name: "Mid B" });
  await expect(details).toContainText("Yellow card");
  await expect(details).toContainText("Defensive contribution 12");
  await expect(details).toContainText("Goal ×2");
  await expect(details).not.toContainText("provisional");
});

test("live DEFCON updates inside the open player details before points are awarded", async ({ page }) => {
  let count = 0;
  await page.clock.install({ time: new Date(view.updated) });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.route("**/api/live/123", route => route.fulfill({ json: { ...view,
    players: players.map(p => p.id === 4 ? { ...p, defcon: { count, target: 10, reward: 2 },
      points: count >= 10 ? 4 : 2,
      breakdown: count >= 10 ? [{ stat: "defensive_contribution", value: count, points: 2 }] : [],
    } : p),
  } }));
  await page.goto("/live");
  const card = page.locator("[data-pitch-card]").filter({ hasText: "Back C" });
  await card.click();
  const details = page.getByRole("dialog", { name: "Back C" });
  await expect(details).toContainText("0 / 10");
  count = 7;
  await page.clock.runFor(16_000);
  await expect(details).toContainText("7 / 10");
  await expect(details).toContainText("3 more for +2 pts");
  await expect(card.locator('[data-event="defensive_contribution"]')).toHaveCount(0);
  await expect(card.getByText("2", { exact: true })).toBeVisible();
  count = 11;
  await page.clock.runFor(16_000);
  await expect(details).toContainText("11 / 10");
  await expect(details).toContainText("Target reached");
  await expect(details.getByText("+2", { exact: true })).toHaveCount(1);
  await expect(card.locator('[data-event="defensive_contribution"]')).toHaveText("DC");
});

test("the open DEFCON bar becomes a compact shortfall at full time", async ({page}) => {
  await page.clock.install({ time: new Date(view.updated) });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  let finished = false;
  await page.route("**/api/live/123", route => route.fulfill({ json: { ...view,
    matches: view.matches.map(m => m.id === M.mci_che && finished ? {...m, state:"done"} : m),
    players: players.map(p => p.id !== 4 ? p : finished
      ? { ...p, state: "done", finalDefcon: [{ fixture: M.mci_che, count: 9, target: 10, points: 0 }] }
      : { ...p, defcon: { count: 8, target: 10, reward: 2 } }),
  } }));
  await page.goto("/live");
  const card = page.locator("[data-pitch-card]").filter({ hasText: "Back C" });
  await card.click();
  const details = page.getByRole("dialog", {name:"Back C"});
  await expect(details.getByRole("progressbar")).toBeVisible();
  finished = true;
  await page.clock.runFor(16_000);
  await expect(details).toContainText("9 / 10");
  await expect(details).toContainText("1 short");
  await expect(details.getByRole("progressbar")).toHaveCount(0);
  await expect(card.locator('[data-event="defensive_contribution"]')).toHaveCount(0);
});

test("a finished double shows both opponents and the earned DEFCON points once", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.route("**/api/live/123", route => route.fulfill({ json: { ...view,
    players: players.map(p => p.id !== 6 ? p : { ...p, matches: [1,4],
      finalDefcon: [{fixture:1, opponent:"LIV", count:0, target:12, points:0},
        {fixture:4, opponent:"AVL", count:13, target:12, points:2}],
      breakdown: [{ stat:"defensive_contribution", value:13, points:2 }] }),
  } }));
  await page.goto("/live");
  await page.locator("[data-pitch-card]").filter({hasText:"Mid B"}).click();
  const details = page.getByRole("dialog", {name:"Mid B"});
  await expect(details).toContainText("DEFCON · LIV");
  await expect(details).toContainText("0 / 12");
  await expect(details).toContainText("12 short");
  await expect(details).toContainText("DEFCON · AVL");
  await expect(details).toContainText("13 / 12");
  await expect(details.getByText("+2", {exact:true})).toHaveCount(1);
  await expect(details.getByRole("progressbar")).toHaveCount(0);
});

test("cards and details use personal minutes, including zero on the bench", async ({ page }) => {
  const team = players.map(p => p.id === 5 ? { ...p, name: "João Pedro", minutes: 65, appearance: { minutes: 65, active: false } }
    : p.id === 15 ? { ...p, minutes: 0, points: 0, appearance: { minutes: 0, active: false } } : p);
  await page.route("**/api/live/123", r => r.fulfill({ json: { ...view, players: team,
    matches: view.matches.map(m => m.state === "live" ? { ...m, minutes: 85 } : m) } }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const pitch = page.locator("[data-pitch-card]");
  const sub = pitch.filter({ hasText: "João Pedro" });
  await expect(page.locator("#live-matches")).toContainText("Live 85'");
  await expect(sub.getByText("65'", { exact: true })).toBeVisible();
  await expect(pitch.filter({ hasText: "Fwd D" }).getByText("0'", { exact: true })).toBeVisible();
  await expect(pitch.filter({ hasText: "Fwd D" })).not.toHaveAttribute("data-live");
  await sub.click();
  await expect(page.getByRole("dialog")).toContainText("65'");
  await expect(page.getByRole("dialog")).not.toContainText("Live 85'");
});

test("automatic polling checks rank, pauses when hidden and catches up on return", async ({ page }) => {
  let calls = 0;
  await page.clock.install({ time: new Date(view.updated) });
  await page.route("**/api/live/123", r => {
    calls++;
    return r.fulfill({ json: { ...view, rank: 120000 + calls, rankCheckedAt: new Date(Date.parse(view.updated) + calls * 15000).toISOString() } });
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const rank = page.getByRole("button", { name: /Overall rank/ });
  await expect(rank).toContainText("120,001");
  await page.clock.runFor(16_000);
  await expect(rank).toContainText("120,002");
  const visibility = (value: string) => page.evaluate(v => {
    Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
  await visibility("hidden");
  await page.clock.runFor(35_000);
  expect(calls).toBe(2);
  await visibility("visible");
  await expect(rank).toContainText("120,003");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(rank).toContainText("120,004");
});

test("pull down from the top refreshes once, other gestures do nothing", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch only");
  const calls: (string | undefined)[] = [];
  await page.route("**/api/live/123", r => {
    calls.push(r.request().headers()["x-live-refresh"]);
    return r.fulfill({ json: { ...view, points: 50 + calls.length } });
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live", { waitUntil: "networkidle" });
  const drag = async (dx: number, dy: number) => page.evaluate(([dx, dy]) => {
    const target = document.querySelector("#live-team")!;
    const fire = (type: string, x: number, y: number) => target.dispatchEvent(new TouchEvent(type, {
      bubbles: true, cancelable: true, touches: type === "touchend" ? [] :
        [new Touch({ identifier: 1, target, clientX: x, clientY: y })],
    }));
    fire("touchstart", 100, 120);
    fire("touchmove", 100 + dx, 120 + dy);
    fire("touchend", 100 + dx, 120 + dy);
  }, [dx, dy]);
  await drag(0, 35);
  await drag(125, 90);
  await page.evaluate(() => window.scrollTo({ top: 240, behavior: "instant" }));
  await drag(0, 110);
  expect(calls).toEqual([undefined]);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await drag(0, 110);
  await expect.poll(() => calls.length).toBe(2);
  await page.getByRole("button", { name: "Refresh live scores and ranks" }).click();
  await expect.poll(() => calls).toEqual([undefined, "1", "1"]);
});

test("a saved team recovers after the first load failed and rechecks after full time", async ({ page }) => {
  let calls = 0;
  await page.clock.install({ time: new Date(view.updated) });
  await page.route("**/api/live/123", r => {
    calls++;
    if (calls === 1) return r.fulfill({ status: 502, json: { error: "Feed temporarily unavailable" } });
    return r.fulfill({ json: { ...view, anyLive: false, nextKickoff: null, finished: true, rank: calls * 1000 } });
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  await expect(page.locator("p[role=alert]")).toContainText("temporarily unavailable");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const rank = page.getByRole("button", { name: /Overall rank/ });
  await expect(rank).toContainText("2,000");
  await page.clock.fastForward(301_000);
  await expect(rank).toContainText("3,000");
});

test("independent rank checks stay current during slow squad loads and pause offscreen", async ({ page }) => {
  await page.clock.install({ time: new Date(view.updated) });
  let reads = 0, ranks = 0;
  let finish!: () => void;
  const delay = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/live/123", async r => {
    if (++reads > 1) await delay;
    await r.fulfill({ json: view });
  });
  await page.route("**/api/ranks/123", r => {
    ranks++;
    const checked = new Date(Date.parse(view.updated) + ranks * 8000);
    return r.fulfill({ json: { id: 123, rank: 100000 + ranks, gwRank: 9000 + ranks,
      rankGw: ranks === 3 ? 15 : 16, rankCheckedAt: checked.toISOString() } });
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const rank = page.getByRole("button", { name: /Overall rank/ });
  await expect(rank).toContainText("123,456");
  await page.clock.runFor(8100);
  await expect(rank).toContainText("100,001");
  expect(reads).toBe(1);
  await page.clock.runFor(8100);
  await expect(rank).toContainText("100,002");
  await expect(page.getByText("9,002", { exact: true })).toBeVisible();
  expect(reads).toBe(2);
  finish();
  await expect(page.getByRole("button", { name: "Refresh live scores and ranks" })).toBeEnabled();
  await page.clock.runFor(8100);
  await expect.poll(() => ranks).toBe(3);
  await expect(rank).toContainText("100,002");
  const visibility = (value: string) => page.evaluate(v => {
    Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
  await visibility("hidden");
  await page.clock.runFor(25_000);
  expect(ranks).toBe(3);
  await visibility("visible");
  await expect(rank).toContainText("100,004");
});

test("importance uses worldwide data while the feed tracks the selected league", async ({ page }) => {
  const errors = watchErrors(page);
  let polls = 0;
  const leagues = [{ id: 1, name: "Matchday" }, { id: 2, name: "Family" }];
  await page.route("**/api/live/123", r => r.fulfill({ json: {
    ...view, leagues, updated: new Date(Date.parse(view.updated) + polls++ * 15000).toISOString(),
  } }));
  await page.route("**/api/importance/123", r => r.fulfill({ json: {
    rank: 123456, gw: 16, field: 10000000, density: 2000, sample: 36, players: [
      { id: 1, name: "Haaland", team: MCI, mine: 2, rivals: 0.5, points: 4, goal: 4, assist: 3, remaining: [{ state: "live", opponent: CHE }] },
      { id: 2, name: "João Pedro", team: CHE, mine: 0, rivals: 1, points: 3, goal: 4, assist: 3, remaining: [{ state: "upcoming", opponent: MCI }] },
    ],
  } }));
  await page.route("**/api/league/*", r => {
    const team = { ...view, read: true, lastRank: 1, liveRank: polls > 1 ? 1 : 2, monthTotal: 230, captain: null };
    const solo = r.request().url().includes("/2?");
    const goal = { fixture: 2, stat: "goals_scored", points: 4 };
    return r.fulfill({ json: {
      gw: view.gw, me: 123, id: solo ? 2 : 1, matches: view.matches, updated: view.updated,
      teams: solo ? [team] : [team, { ...team, id: 124, net: 41 }, { ...team, id: 125, net: 39 }],
      impact: [
        { id: 1, name: "Haaland", team: MCI, mine: 2, rivals: 0.5, events: polls > 1 ? [goal] : [],
          remaining: [{ state: "live", opponent: CHE, home: true }] },
        { id: 2, name: "João Pedro", team: CHE, mine: 0, rivals: 1, events: [{ fixture: 2, stat: "assists", points: 3 }],
          remaining: [{ state: "upcoming", opponent: MCI, home: false }] },
      ],
    } });
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  const league = page.getByRole("region", { name: "Mini-league", exact: true });
  await league.getByRole("button", { name: "Importance" }).click();
  const world = page.getByRole("region", { name: "Worldwide" });
  await expect(world).toContainText("#123,456");
  await expect(world.getByRole("listitem").filter({ hasText: "Haaland" })).toContainText("+12,000");
  await expect(world.getByRole("listitem").filter({ hasText: "João Pedro" })).toContainText("−8,000");
  await expect(world).not.toContainText("%");
  await checkShown(page, "importance", errors);
  await world.getByRole("button", { name: "Assist" }).click();
  await expect(world).toContainText("+9,000");
  await world.getByRole("button", { name: "GW so far" }).click();
  await expect(world).toContainText("−6,000");
  await world.getByRole("button", { name: "My feed" }).click();
  await expect(league).toContainText("−3.0 pts");
  await page.getByRole("button", { name: "Refresh live scores and ranks" }).click();
  await expect(league).toContainText("Net +6.0 pts");
  await expect(league).toContainText("#2 → #1");
  await expect(league).toContainText("Goal +4");
  await checkShown(page, "personal feed", errors);
  await league.getByRole("combobox").selectOption("2");
  await league.getByRole("button", { name: "My feed" }).click();
  await expect(league).toContainText("at least one rival");
  await expect(league).not.toContainText("Haaland");
});

test("worldwide importance works without a mini-league and never substitutes a local rank", async ({ page }) => {
  await page.route("**/api/live/123", route => route.fulfill({ json: view }));
  await page.route("**/api/importance/123", route => route.fulfill({ status: 503, json: {} }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto("/live");
  await page.getByRole("button", { name: "Importance" }).click();
  const world = page.getByRole("region", { name: "Worldwide" });
  await expect(world).toContainText("Worldwide estimates unavailable");
  await expect(world).toContainText("#123,456");
  await expect(world.getByRole("listitem")).toHaveCount(0);
});

test("sort live standings in place without changing ranks or moving missing scores to the top", async ({page}) => {
  const errors = watchErrors(page);
  const teams = ["Riffland", "Southside", "City XI", "West End"].map((team,i) => ({
    team, id:123+i, manager:"Test Manager", rank:i+1, liveRank:i+1, lastRank:i+1, read:i!==3,
    captain:{ name:["Palmer","João Pedro","Haaland","Raya"][i], upcoming:i===1 }, chip:i===1 ? "wildcard" : null,
    counts:{live:3-i,upcoming:i}, net:[9,100,-2,150][i], monthTotal:[207,198,251,null][i], total:1020-10*i,
  }));
  await page.route("**/api/live/123", r => r.fulfill({json:{...view,leagues:[{id:7,name:"Friends"}]}}));
  await page.route("**/api/league/*", r => r.fulfill({json:{gw:view.gw,name:"Friends",month:"December",teams}}));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry","123"));
  await page.goto("/live");
  const table = page.getByRole("table",{name:"Friends live standings"});
  const rows = table.locator("tbody tr");
  const click = (name:string) => table.getByRole("button",{name,exact:true}).click();
  const ranked = async (...ranks:number[]) => expect(await rows.locator("td:first-child").allTextContents()).toEqual(ranks.map(String));
  await click("GW net");
  await ranked(2,1,3,4);
  await expect(table.locator('[aria-sort="descending"]')).toHaveCount(1);
  if (process.env.EDGE_PREVIEW) await table.screenshot({path:"/tmp/league-sort-"+page.viewportSize()!.width+".png",scale:"css"});
  await click("GW net");
  await ranked(3,1,2,4);
  await click("Dec");
  await ranked(3,1,2,4);
  await click("Dec");
  await ranked(2,1,3,4);
  await click("Total");
  await ranked(1,2,3,4);
  await click("Total");
  await ranked(4,3,2,1);
  await click("To start");
  await ranked(3,2,1,4);
  await click("In play");
  await ranked(1,2,3,4);
  await click("Team");
  await ranked(3,1,2,4);
  await click("Captain");
  await ranked(3,2,1,4);
  await click("League position");
  await ranked(1,2,3,4);
  await checkShown(page, "sorted live table", errors);
});

test("reopening Live during an outage retains the last squad and replaces it automatically", async ({ page }) => {
  let calls = 0;
  await page.clock.install({time:new Date(view.updated)});
  await page.route("**/api/live/123", route => {
    if (++calls === 2) return route.fulfill({status:502,json:{error:"Feed unavailable."}});
    return route.fulfill({json:{...view, anyLive:false, finished:true, nextKickoff:null, net:calls === 1 ? 46 : 57}});
  });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry","123"));
  await page.goto("/live");
  await expect(page.locator("#live-team")).toHaveText(view.team);
  await page.reload();
  const alert = page.locator("p[role=alert]");
  await expect(alert).toContainText("Showing GW16 scores saved");
  await expect(page.locator("#live-team")).toHaveText(view.team);
  await expect(page.locator("[data-pitch-card]")).toHaveCount(15);
  await page.clock.fastForward(4100);
  await expect(alert).toHaveCount(0);
  await expect(page.locator("section[aria-labelledby=live-team]")).toContainText("57");
  expect(calls).toBe(3);
});

test("a cached squad never substitutes for another ID, a missing team or a day-old score", async ({page}) => {
  await page.clock.install({time:new Date(view.updated)});
  await page.route("**/api/live/*", route => route.fulfill({status:route.request().url().endsWith("/123") ? 404 : 502,json:{error:"Unavailable"}}));
  await page.addInitScript(data => {
    localStorage.setItem("fpl-edge:entry","124");
    localStorage.setItem("fpl-edge:live:last:v1",JSON.stringify(data));
  },view);
  await page.goto("/live");
  await expect(page.locator("p[role=alert]")).toContainText("Retrying");
  await expect(page.locator("#live-team")).toHaveCount(0);
  await page.evaluate(() => {
    localStorage.setItem("fpl-edge:entry","123");
    window.dispatchEvent(new Event("storage"));
  });
  await expect(page.locator("p[role=alert]")).toHaveText("Unavailable");
  await expect(page.locator("#live-team")).toHaveCount(0);
  await page.evaluate(data => {
    localStorage.setItem("fpl-edge:entry","124");
    localStorage.setItem("fpl-edge:live:last:v1",JSON.stringify({...data,id:124,updated:new Date(Date.now()-86401000).toISOString()}));
    window.dispatchEvent(new Event("storage"));
  },view);
  await expect(page.locator("p[role=alert]")).toContainText("Retrying");
  await expect(page.locator("#live-team")).toHaveCount(0);
});

test("Live retains standings through a feed denial and never restores the wrong GW", async ({ page }) => {
  await page.clock.install({ time: new Date(view.updated) });
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  const own = { ...view, leagues: [{ id: 7, name: "Friends" }] };
  await page.route("**/api/live/123", r => r.fulfill({ json: own }));
  const row = { ...own, read: true, lastRank: 2, liveRank: 1, monthTotal: 230, captain: null };
  await page.route("**/api/league/*", r => r.fulfill({ json: {
    gw: view.gw, id: 7, name: "Friends", teams: [row], updated: view.updated,
  } }));
  await page.goto("/live");
  await expect(page.getByRole("table", { name: "Friends live standings" })).toBeVisible();
  await page.route("**/api/league/*", r => r.fulfill({ status: 502, json: { error: "Feed unavailable", failure: { status: 403 } } }));
  await page.route("**/api/live/123", r => r.fulfill({ json: { ...own, leaguesUnavailable: true, leagues: [] } }));
  await page.reload();
  await expect(page.getByText(/Showing GW16 standings saved/)).toBeVisible();
  await expect(page.getByRole("table", { name: "Friends live standings" })).toBeVisible();
  await page.route("**/api/live/123", r => r.fulfill({ json: { ...own, gw: view.gw + 1 } }));
  await page.reload();
  await expect(page.getByText("Feed unavailable")).toBeVisible();
  await expect(page.getByRole("table", { name: "Friends live standings" })).toHaveCount(0);
});

test("the saved pitch opens before a slow response and survives a partial refresh", async ({page}) => {
  await page.clock.install({time:new Date(view.updated)});
  await page.addInitScript(data => {
    localStorage.setItem("fpl-edge:entry","123");
    localStorage.setItem("fpl-edge:live:last:v1", JSON.stringify(data));
  },view);
  let release = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/live/123", async r => {
    await hold;
    await r.fulfill({json:{...view, players:view.players.slice(1), team:"Incomplete XI"}});
  });
  await page.goto("/live");
  await expect(page.getByText("Updating saved GW16 scores…")).toBeVisible();
  await expect(page.locator("[data-pitch-card]")).toHaveCount(15);
  release();
  await expect(page.locator("p[role=alert]")).toContainText("Showing GW16 scores saved");
  await expect(page.locator("#live-team")).toHaveText(view.team);
  await expect(page.locator("[data-pitch-card]")).toHaveCount(15);
});
