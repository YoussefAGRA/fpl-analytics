import { expect, test, type Page } from "@playwright/test";
import type { LeagueList, LeagueTeam, LeagueView } from "../src/lib/league";
import type { LivePlayer, LiveView } from "../src/lib/live";
import { checkShown, watchErrors } from "./helpers";

// The Leagues page (lot 9) with made-up leagues and teams, served in place of the FPL API: nothing leaves the test.

const MCI = 43, CHE = 8, ARS = 3, LIV = 14;
const ME = 1, RIVAL = 2;

const team = (id: number, name: string, rank: number, liveRank: number | null, net: number, total: number, over: Partial<LeagueTeam> = {}): LeagueTeam => ({
  id, team: name, manager: `Manager ${id}`, rank, lastRank: rank, liveRank, points: net, hits: 0, net, total, chip: null,
  captain: { name: "Striker", mult: 2, points: 18, moved: false }, counts: { done: 8, live: 2, upcoming: 1 }, read: true, ...over,
});

const matches: LeagueView["matches"] = [
  { id: 1, home: ARS, away: LIV, kickoff: "2026-12-19T12:30:00Z", state: "done", minutes: 90, score: [2, 1], players: [
    { id: 11, name: "Winger", pos: "MID", team: ARS, points: 10, bonus: 0, events: [{ stat: "minutes", value: 90, points: 2 }, { stat: "goals_scored", value: 1, points: 5 }, { stat: "bonus", value: 3, points: 3 }], owned: 0.25, mine: 1 },
    { id: 12, name: "Passer", pos: "MID", team: LIV, points: 2, bonus: 0, events: [{ stat: "minutes", value: 90, points: 2 }], owned: 0.5, mine: 0 },
  ] },
  { id: 2, home: MCI, away: CHE, kickoff: "2026-12-21T20:00:00Z", state: "live", minutes: 63, score: [1, 0], players: [
    { id: 13, name: "Striker", pos: "FWD", team: MCI, points: 9, bonus: 3, events: [{ stat: "minutes", value: 63, points: 2 }, { stat: "goals_scored", value: 1, points: 4 }], owned: 1.5, mine: 2 },
    { id: 14, name: "Unowned", pos: "DEF", team: CHE, points: 4, bonus: 0, events: [{ stat: "minutes", value: 63, points: 2 }, { stat: "yellow_cards", value: 1, points: -1 }, { stat: "assists", value: 1, points: 3 }], owned: 0, mine: 0 },
  ] },
  { id: 3, home: LIV, away: CHE, kickoff: "2026-12-22T20:00:00Z", state: "upcoming", minutes: 0, score: null, players: [] },
];

const league = (over: Partial<LeagueView> = {}): LeagueView => ({
  gw: 16, id: 700, name: "Office League", more: false, start: 1, outside: null, me: ME, average: 49, matches, anyLive: true,
  nextKickoff: "2026-12-22T20:00:00Z", finished: false, updated: "2026-12-21T21:05:00Z",
  teams: [
    team(RIVAL, "Rival FC", 2, 1, 70, 1010, { lastRank: 3, chip: "3xc", captain: { name: "Striker", mult: 3, points: 27, moved: false } }),
    team(ME, "Test XI", 1, 2, 56, 1000, { points: 60, hits: 4 }),
    team(3, "Level One", 3, 2, 50, 1000, { captain: { name: "Deputy", mult: 2, points: 4, moved: true } }),
    ...Array.from({ length: 9 }, (_, i) => team(10 + i, `Team ${10 + i} with a rather long name`, 4 + i, 4 + i, 40, 900 - i, i === 8 ? { read: false, captain: null } : {})),
  ],
  ...over,
});
const list: LeagueList = { id: ME, team: "Test XI", manager: "Manager 1", leagues: [
  { id: 700, name: "Office League", open: false, rank: 1, teams: 12 },
  { id: 701, name: "Family", open: false, rank: 2, teams: 4 },
  { id: 314, name: "Overall", open: true, rank: 123456, teams: 11000000 },
] };

function squad(id: number, name: string, net: number, own: Partial<LivePlayer>[]): LiveView {
  const players = own.map((o, i): LivePlayer => ({ id: 100 + i, name: `Player ${i}`, pos: "MID", team: ARS, photo: "", position: i + 1, counting: true, mult: 1, captain: false, vice: false,
    points: 2, bonus: 0, minutes: 90, state: "done", sub: null, breakdown: [{ stat: "minutes", value: 90, points: 2 }], matches: [1], ...o }));
  return { gw: 16, transfers: 0, leagues: [], history: [], id, team: name, manager: "", chip: null, hits: 0, points: net, net, benchPoints: 0, total: 1000, rank: 1, gwRank: 1, rankGw: 16, rankCheckedAt: "2026-12-21T21:04:00Z", counts: { done: 8, live: 2, upcoming: 1 }, pending: false, players,
    matches, anyLive: true, nextKickoff: null, finished: false, updated: "2026-12-21T21:05:00Z" };
}
const striker = { id: 13, name: "Striker", pos: "FWD" as const, team: MCI, points: 9, matches: [2], state: "live" as const, minutes: 63, breakdown: [{ stat: "goals_scored", value: 1, points: 4 }], bonus: 3 };
const squads: Record<string, LiveView> = {
  [ME]: squad(ME, "Test XI", 56, [{ ...striker, mult: 2, captain: true }, { id: 11, name: "Winger", points: 10 }, { id: 20, name: "Keeper", pos: "GKP" }, { id: 21, name: "Benched", points: 7, counting: false, mult: 0, position: 12 }]),
  [RIVAL]: squad(RIVAL, "Rival FC", 70, [{ ...striker, mult: 3, captain: true }, { id: 20, name: "Keeper", pos: "GKP" }, { id: 21, name: "Benched", points: 7 }]),
};

async function serve(page: Page, leagues: Record<string, LeagueView>, myLeagues = list) {
  await page.route("**/api/leagues/*", (r) => r.fulfill({ json: myLeagues }));
  await page.route("**/api/league/*", (r) => r.fulfill({ json: leagues[new URL(r.request().url()).pathname.split("/").pop()!] }));
  await page.route("**/api/live/*", (r) => r.fulfill({ json: squads[new URL(r.request().url()).pathname.split("/").pop()!] }));
  await page.addInitScript(() => window.localStorage.setItem("fpl-edge:entry", "1"));
}

test("the live table, a rival and what moved the league", async ({ page }) => {
  const errors = watchErrors(page);
  await serve(page, { 700: league() });
  await page.goto("/leagues", { waitUntil: "networkidle" });

  const head = page.locator("section", { has: page.locator("#league-name") });
  await expect(head).toContainText("Office League");
  await expect(head).toContainText("12 teams");
  await expect(head).toContainText("league average 49.0, before your 4-point hit");
  await expect(head).toContainText("10 points behind the leader");

  // ten rows first, all of them on request; equal totals share a position
  const rows = page.locator("#league-table tbody tr");
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0)).toContainText("Rival FC");
  await expect(rows.nth(0)).toContainText("up 2");
  await expect(rows.nth(1)).toContainText("you");
  await expect(rows.nth(1)).toContainText("−4 hit");
  await expect(rows.nth(2).locator("td").first()).toHaveText(/^2/);
  await page.getByRole("button", { name: "Show all 12" }).click();
  await expect(rows).toHaveCount(12);

  // each match, live ones open; the swing is against the league's average team
  const feed = page.locator("#league-matches");
  await expect(feed).toContainText("+11.0");
  const live = feed.locator("details").first();
  await expect(live).toHaveAttribute("open", "");
  await expect(live).toContainText("Goal +4 · Bonus (provisional) +3");
  await expect(live).toContainText("your captain · league 150%");
  await expect(live).toContainText("Yellow card −1 · Assist +3");
  await expect(live).toContainText("nobody in the league");
  const done = feed.locator("details").nth(1);
  await done.locator("summary").click();
  await expect(done).toContainText("Goal +5 · Bonus +3");
  await expect(done).toContainText("+7.5");
  await expect(done).toContainText("Appearance points only: Passer (−1.0 for you)");
  await expect(feed.locator("details")).toHaveCount(2); // the match to come is not listed
  await checkShown(page, "/leagues with a league", errors);

  // head to head
  await page.getByRole("button", { name: /Rival FC/ }).click();
  const duel = page.locator("section", { has: page.locator("#compare-h") });
  await expect(duel).toContainText("14 points behind this gameweek");
  await expect(page.locator("#compare-h")).toBeFocused();
  await expect(page.locator("#compare-h")).toBeInViewport();
  const apart = duel.locator("tbody tr");
  await expect(apart).toHaveCount(3);
  await expect(apart.nth(0)).toContainText("Winger");
  await expect(duel.locator("tbody")).toContainText("9 ×2 = 18");
  await expect(duel.locator("tbody")).toContainText("9 ×3 = 27");
  await expect(duel.locator("tr", { hasText: "Benched" })).toContainText("bench");
  await expect(duel).toContainText("Counting the same for both: Keeper 2.");
  await checkShown(page, "/leagues head to head", errors);
  await page.getByRole("button", { name: "Close the comparison" }).click();
  await expect(page.locator("#compare-h")).toHaveCount(0);
});

test("a reader outside the fifty teams shown keeps a row", async ({ page }) => {
  const errors = watchErrors(page);
  const teams = league().teams.filter((t) => t.id !== ME);
  await serve(page, { 700: league({ more: true, teams, outside: team(ME, "Test XI", 4321, null, 56, 700, { lastRank: 4000 }) }) });
  await page.goto("/leagues", { waitUntil: "networkidle" });
  await expect(page.locator("#league-table tbody tr").last()).toContainText("4,321");
  await expect(page.locator("#league-table tbody tr").last()).toContainText("you");
  await expect(page.locator("section", { has: page.locator("#league-name") })).toContainText("outside the fifty teams shown");
  await checkShown(page, "/leagues outside the table", errors);
});

test("a slow answer for the league just left does not replace the new one", async ({ page }) => {
  await serve(page, {});
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/league/700?*", async (r) => {
    await held;
    await r.fulfill({ json: league() });
  });
  await page.route("**/api/league/701?*", (r) => r.fulfill({ json: league({ id: 701, name: "Family" }) }));
  await page.goto("/leagues");
  await page.getByRole("combobox", { name: "League" }).selectOption("701");
  await expect(page.locator("#league-name")).toHaveText("Family");
  const late = page.waitForResponse("**/api/league/700?*");
  release();
  await late;
  await page.waitForTimeout(300);
  await expect(page.locator("#league-name")).toHaveText("Family");
  // and the choice is remembered
  await page.reload();
  await expect(page.locator("#league-name")).toHaveText("Family");
});

test("no league, and an unknown team", async ({ page }) => {
  await serve(page, {}, { ...list, leagues: [] });
  await page.goto("/leagues");
  await expect(page.locator("main")).toContainText("Test XI plays in no classic league yet.");
  await page.route("**/api/leagues/*", (r) => r.fulfill({ status: 404, json: { error: "No FPL team with that ID." } }));
  await page.getByRole("button", { name: "Change FPL ID" }).click();
  await page.getByLabel("Your FPL ID").fill("999");
  await page.getByRole("button", { name: "Show my leagues" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("No FPL team with that ID");
});

test("league sorting includes the rows beyond Show all and keeps equal scores stable", async ({page}) => {
  const data = league();
  data.teams.at(-1)!.net = 120;
  await serve(page, {700:data});
  await page.goto("/leagues",{waitUntil:"networkidle"});
  const table = page.locator("#league-table table");
  const rows = table.locator("tbody tr");
  await table.getByRole("button",{name:"GW",exact:true}).click();
  await expect(rows.first()).toHaveAttribute("data-team","18");
  await table.getByRole("button",{name:"Total",exact:true}).click();
  await expect(rows.nth(1)).toHaveAttribute("data-team",String(ME));
  await expect(rows.nth(2)).toHaveAttribute("data-team","3");
});

test("a failed first load retries even with no league or refresh clock", async ({ page }) => {
  await page.clock.install({ time: new Date(league().updated) });
  await serve(page, { 700: league() });
  await page.route("**/api/leagues/*", r => r.fulfill({ status: 502, json: { error: "League data unavailable" } }), { times: 1 });
  await page.goto("/leagues");
  await expect(page.locator("p[role=alert]")).toContainText("League data unavailable");
  await page.clock.fastForward(61_000);
  await expect(page.locator("#league-name")).toHaveText("Office League");
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
});

test("an outage on reopen restores the right table and never substitutes it for another league", async ({ page }) => {
  await page.clock.install({ time: new Date(league().updated) });
  await serve(page, { 700: league(), 701: league({ id: 701, name: "Family" }) });
  await page.goto("/leagues");
  await expect(page.locator("#league-name")).toHaveText("Office League");
  const denied = { status: 502, json: { error: "Feed unavailable", failure: { status: 403 } } };
  await page.route("**/api/leagues/*", r => r.fulfill(denied), { times: 1 });
  await page.route("**/api/league/*", r => r.fulfill(denied), { times: 2 });
  await page.reload();
  await expect(page.locator("p[role=alert]")).toContainText("Showing GW16 standings saved");
  await expect(page.locator("#league-table")).toContainText("Rival FC");
  await page.getByRole("combobox", { name: "League" }).selectOption("701");
  await expect(page.locator("p[role=alert]")).toContainText("Feed unavailable");
  await expect(page.locator("#league-table")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("#league-name")).toHaveText("Family");
  await expect(page.locator("p[role=alert]")).toHaveCount(0);
});
