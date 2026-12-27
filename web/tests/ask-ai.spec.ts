import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { PlayerRow } from "../src/lib/types";
import { checkShown, watchErrors } from "./helpers";
import { makeEntry, snapshot } from "./team";

// Lot 19: "Ask your AI" on the My team page. The text is made in the browser, for the reader to paste elsewhere.

const entry = makeEntry(7654321, "Secret Team Name");
const players = JSON.parse(readFileSync(path.join(process.env.FPL_EDGE_DATA_DIR ?? "data", "players.json"), "utf8")) as PlayerRow[];
const byId = new Map(players.map((p) => [p.id, p]));
const out = byId.get(entry.squad[2])!;
const inn = players.find((p) => p.pos === out.pos && !entry.squad.includes(p.id) && p.xp?.length && p.status === "a")!;
const { horizon } = snapshot();

const plan = {
  status: "optimal", gws: horizon, total_xp: 321.4, hits: 1, people: {},
  plan: horizon.map((gw, i) => ({
    gw, chip: null, transfers: i ? 0 : 1, hits: i ? 0 : 1, ft: 1, bank: 1.3, value: 100, xp: 54.2, squad: entry.squad,
    xi: [], bench: [], captain: entry.squad[5], vice: entry.squad[6], in: i ? [] : [inn.id], out: i ? [] : [out.id],
  })),
};

async function openTeam(page: Page) {
  await page.route("**/api/entry/7654321", (r) => r.fulfill({ json: entry }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "7654321"));
  await page.goto("/team");
  await page.getByRole("button", { name: "Ask your AI" }).click();
  return page.getByRole("dialog", { name: "Ask your AI" });
}

test.use({ permissions: ["clipboard-read", "clipboard-write"], locale: "fr-FR" });

test("the transfers text holds the squad, the plan and the question, and nothing personal", async ({ page }) => {
  const errors = watchErrors(page);
  const asked: Record<string, unknown>[] = [];
  await page.route("**/api/optimize", (r) => {
    asked.push(r.request().postDataJSON());
    return r.fulfill({ json: plan });
  });
  const box = await openTeam(page);
  await box.getByLabel(/Your question/).fill("Je garde Haaland ?");
  await box.getByRole("button", { name: "Copy the text" }).click();
  await expect(box.getByRole("button", { name: "Copied" })).toBeVisible();
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
  expect(await box.getByLabel("What will be copied").inputValue()).toBe(text);

  expect(text).toContain("## My question\nJe garde Haaland ?");
  expect(text).toContain("Answer in French");
  for (const id of entry.squad) expect(text).toContain(`- ${byId.get(id)!.name} (`);
  expect(text).toContain(`- GW${horizon[0]}: sell ${out.name}; buy ${inn.name} (`);
  expect(text).toContain("costs 4 points");
  expect(text).toContain("Total: 321.4 points, paid transfers deducted");
  expect(text).not.toMatch(/undefined|NaN|null|player \d+/);
  for (const secret of ["7654321", "Secret Team Name", "Test Manager"]) expect(text).not.toContain(secret);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ squad: entry.squad, ft: entry.ft, bank: entry.bank, max_total_hits: 2 });

  // another question, then back: the plan is not asked for again
  await box.getByRole("radio", { name: "Captain" }).click();
  await expect(box.getByLabel("What will be copied")).toHaveValue(/## My captain options/);
  await expect(box.getByLabel("What will be copied")).not.toHaveValue(/optimiser/);
  await box.getByRole("radio", { name: "Transfers" }).click();
  await expect(box.getByLabel("What will be copied")).toHaveValue(/## What an optimiser recommends/);
  expect(asked).toHaveLength(1);
  await expect.poll(() => box.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await checkShown(page, "Ask your AI", errors);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Ask your AI" })).toBeFocused();
});

test("comparing asks for the players first", async ({ page }) => {
  await page.route("**/api/optimize", (r) => r.fulfill({ json: plan }));
  const box = await openTeam(page);
  await box.getByRole("radio", { name: "Compare" }).click();
  await box.getByRole("button", { name: "Choose players" }).click();
  await expect(box).toBeHidden();
  const search = page.getByLabel("Search a player to compare");
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport();
  const squad = page.locator("#squad");
  await squad.getByRole("button", { name: "Compare", exact: true }).nth(0).click();
  await squad.getByRole("button", { name: "Compare", exact: true }).nth(1).click();
  await page.getByRole("button", { name: "Ask your AI" }).click();
  await expect(box.getByLabel("What will be copied")).toHaveValue(/## The players to compare\n- .+already in my squad.+\n- .+already in my squad/);
});

test("without the optimiser the text says so, and the reader can try again", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/optimize", (r) => (++calls === 1 ? r.fulfill({ status: 504, json: { error: "No plan found in time." } }) : r.fulfill({ json: plan })));
  const box = await openTeam(page);
  await expect(box.getByRole("alert")).toContainText("no transfer plan");
  await expect(box.getByLabel("What will be copied")).toHaveValue(/The optimiser did not answer/);
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box.getByLabel("What will be copied")).toHaveValue(/sell .+; buy /);
  await expect(box.getByRole("alert")).toHaveCount(0);
});

test("a browser that refuses the copy leaves the text selected", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
  });
  await page.route("**/api/optimize", (r) => r.fulfill({ json: plan }));
  const box = await openTeam(page);
  await box.getByRole("button", { name: "Copy the text" }).click();
  await expect(box.getByRole("status")).toContainText("did not allow the copy");
  const area = box.getByLabel("What will be copied");
  await expect(area).toBeFocused();
  expect(await area.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart === el.value.length)).toBe(true);
});
