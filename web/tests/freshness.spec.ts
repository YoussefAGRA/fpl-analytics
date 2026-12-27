import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { freshness } from "../src/lib/freshness";
import type { Meta } from "../src/lib/types";
import { checkShown, watchErrors } from "./helpers";

// Lot 16: every page with projections says how old they are, and warns when later team news is missing from them.

const at = "2026-12-26T01:00:00Z";
const after = (hours: number) => Date.parse(at) + hours * 3_600_000;

test("the age is said in minutes, hours, then days", () => {
  const age = (hours: number) => freshness(at, after(hours)).age;
  expect(age(-1)).toBe("just now"); // a clock running late
  expect(age(0.01)).toBe("just now");
  expect(age(1 / 60)).toBe("1 minute ago");
  expect(age(0.99)).toBe("59 minutes ago");
  expect(age(1)).toBe("1 hour ago");
  expect(age(47.9)).toBe("47 hours ago");
  expect(age(48)).toBe("2 days ago");
});

test("late after a day, or after six hours when the deadline is near", () => {
  const late = (hours: number, deadline?: string) => freshness(at, after(hours), deadline).late;
  expect(late(23.9)).toBe(false);
  expect(late(24)).toBe(true);
  // deadline at 11:00, ten hours after the projections
  const deadline = "2026-12-26T11:00:00Z";
  expect(late(4.5, deadline)).toBe(false); // 6.5 hours left
  expect(late(5.5, deadline)).toBe(false); // near, but made 5.5 hours ago
  expect(late(9, deadline)).toBe(true);
  expect(late(11, deadline)).toBe(false); // the deadline has passed
  expect(late(9, "")).toBe(false);
});

const read = <T,>(file: string) => JSON.parse(readFileSync(path.join(process.env.FPL_EDGE_DATA_DIR ?? "data", file), "utf-8")) as T;
const meta = read<Meta>("meta.json");
const made = Date.parse(meta.generated_at);
const player = read<{ candidates: { id: number }[] }>("captain.json").candidates[0].id;
const club = read<{ code: number }[]>("teams.json")[0].code;

for (const url of ["/explore", "/captain", "/planner", "/scout", "/team", "/teams", "/fixtures", `/players/${player}`, `/teams/${club}`]) {
  test(`${url.replace(/\d+/, "[id]")} says how old its projections are`, async ({ page }) => {
    const line = page.getByText(/^(Projections|Predictions) updated/);
    await page.clock.setFixedTime(made + 3 * 3_600_000);
    await page.goto(url);
    await expect(line).toContainText("updated 3 hours ago");
    await expect(line).not.toContainText("team news");

    const errors = watchErrors(page);
    await page.clock.setFixedTime(made + 50 * 3_600_000);
    await page.goto(url, { waitUntil: "networkidle" });
    await expect(line).toHaveText(/updated 2 days ago\. Later team news is not included\.$/);
    await checkShown(page, url, errors);
  });
}

test("the header replaces the countdown when the gameweek locks", async ({ page }) => {
  const gw = meta.state.next;
  const deadline = Date.parse(meta.deadlines[String(gw)] ?? meta.state.next_deadline);
  await page.clock.setFixedTime(deadline - 3_600_000);
  await page.goto("/captain");
  const header = page.locator("header.topbar");
  await expect(header.locator("time")).toHaveText("1h 0m");
  await page.clock.setFixedTime(deadline);
  await page.reload();
  await expect(header.locator("p")).toHaveText(`GW${gw} locked`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});
