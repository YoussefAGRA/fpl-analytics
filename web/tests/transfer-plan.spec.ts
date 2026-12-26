import { expect, test, type Page } from "@playwright/test";
import { makeEntry } from "./team";

// Use a controlled response so the settings and request timing are independent of the solver.
const entry = makeEntry(123, "Test XI");
entry.chips_available.push("3xc");
const player = entry.squad[0];
const buy = 99999;

function result(note: string) {
  const gws = [entry.gw, entry.gw + 1, entry.gw + 2];
  const person = { team: 3, pos: "GKP", price: 5, photo: null, xp: [4, 4, 4] };
  return {
    status: "optimal", note, gws, total_xp: 180,
    people: { [player]: { ...person, name: "Keeper" }, [buy]: { ...person, name: "Target" } },
    plan: gws.map((gw) => ({
      gw, chip: null, transfers: 1, hits: 0, ft: 1, bank: 1, value: 100, xp: 60,
      xi: [buy], bench: [], captain: buy, vice: buy, in: [buy], out: [player],
    })),
    chips: { "3xc": { best: null, by_gw: [] } },
  };
}

async function open(page: Page, path = "/planner") {
  await page.route("**/api/entry/123", (r) => r.fulfill({ json: entry }));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry", "123"));
  await page.goto(path);
  return path === "/planner"
    ? page.getByRole("region", { name: "My team", exact: true })
    : page.locator("section").filter({ has: page.getByRole("heading", { name: "Transfers and chips", exact: true }) }).last();
}

for (const path of ["/planner", "/team"]) {
  test(`${path} drops transfer and chip advice when the settings change`, async ({ page }) => {
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/optimize", (r) => {
      requests.push(r.request().postDataJSON());
      return r.fulfill({ json: result("Suggested moves") });
    });
    const form = await open(page, path);
    const run = form.getByRole("button", { name: "Plan transfers" });
    const solve = async () => {
      await run.click();
      await expect(form.getByText("Suggested moves")).toBeVisible();
    };
    await form.getByRole("radiogroup", { name: "Gameweeks ahead" }).getByRole("radio", { name: "3" }).click();
    await solve();
    expect(requests[0].horizon).toBe(3);
    await form.getByRole("radio", { name: "Triple Captain" }).click();
    await expect(form.getByText("Suggested moves")).toHaveCount(0);
    await expect(form.getByRole("tablist")).toHaveCount(0);
    await expect(form.getByText("When to play your chips")).toHaveCount(0);
    await expect(form.getByRole("status")).toContainText("Plan transfers");
    await form.getByRole("button", { name: "Keeper: left to the plan" }).click();
    await expect(form.getByRole("button", { name: "Keeper: kept every week" })).toBeVisible();
    await solve();
    expect(requests[1]).toMatchObject({ chip: "3xc", locked: [player] });
    await form.getByRole("button", { name: "Keeper: kept every week" }).click();
    await expect(form.getByText("Suggested moves")).toHaveCount(0);
    await solve();
    expect(requests[2]).toMatchObject({ banned: [player], locked: [] });
    await form.getByRole("button", { name: /Never buy Target/ }).click();
    await expect(form.getByRole("button", { name: "Allow Target again" })).toBeVisible();
    await expect(form.getByText("Suggested moves")).toBeVisible();
    expect(requests[3].banned).toEqual([player, buy]);
    await form.getByRole("button", { name: "Allow Target again" }).click();
    await expect(form.getByText("Suggested moves")).toHaveCount(0);
    expect(requests).toHaveLength(4);
  });
}

test("every budget, horizon and risk edit requires a new plan", async ({ page }) => {
  await page.route("**/api/optimize", (r) => r.fulfill({ json: result("Previous advice") }));
  const form = await open(page);
  const choose = (group: string, name: string) => form.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
  for (const edit of [
    () => choose("Free transfers", "0"),
    () => form.getByLabel("In the bank (£m)", { exact: true }).fill("1.5"),
    () => choose("Gameweeks ahead", "3"),
    () => choose("Hits allowed", "None"),
    () => form.getByLabel(/Keep in the bank/).fill("0.5"),
    () => form.getByLabel("Prefer steady scorers").check(),
    () => form.getByLabel(/Plan my chips/).check(),
  ]) {
    await form.getByRole("button", { name: "Plan transfers" }).click();
    await expect(form.getByText("Previous advice")).toBeVisible();
    await edit();
    await expect(form.getByText("Previous advice")).toHaveCount(0);
  }
});

test("a late response cannot replace a newer plan", async ({ page }) => {
  const slow = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  await page.route("**/api/optimize", async (route) => {
    if (route.request().postDataJSON().chip === "3xc") {
      await route.fulfill({ json: result("New chip advice") });
    } else {
      await slow.promise;
      await route.fulfill({ json: result("Old advice") });
      finished.resolve();
    }
  });
  const form = await open(page);
  const started = page.waitForRequest("**/api/optimize");
  const run = form.getByRole("button", { name: "Plan transfers" });
  await run.click();
  await started;
  try {
    await form.getByRole("radio", { name: "Triple Captain" }).click();
    await expect(run).toBeEnabled();
    await run.click();
    await expect(form.getByText("New chip advice")).toBeVisible();
  } finally {
    slow.resolve();
  }
  await finished.promise;
  await expect(form.getByText("Old advice")).toHaveCount(0);
  await expect(form.getByText("New chip advice")).toBeVisible();
  await expect(form.getByRole("alert")).toHaveCount(0);
});

test("failed recalculation keeps player controls but never restores the old advice", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/optimize", (route) => ++calls === 1
    ? route.fulfill({ json: result("Old advice") })
    : route.fulfill({ status: 400, json: { error: "No legal plan" } }));
  const form = await open(page);
  await form.getByRole("button", { name: "Plan transfers" }).click();
  await form.getByRole("button", { name: /Never buy Target/ }).click();
  await expect(form.getByRole("alert")).toHaveText("No legal plan");
  await expect(form.getByText("Old advice")).toHaveCount(0);
  await form.getByRole("button", { name: "Allow Target again" }).click();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Keeper: left to the plan" })).toBeVisible();
});

test("reloading the same team uses the refreshed bank and drops previous advice", async ({ page }) => {
  await page.route("**/api/optimize", (r) => r.fulfill({ json: result("Old advice") }));
  const form = await open(page, "/team");
  await form.getByRole("button", { name: "Plan transfers" }).click();
  await expect(form.getByText("Old advice")).toBeVisible();
  await page.route("**/api/entry/123", (r) => r.fulfill({ json: { ...entry, bank: 2.5 } }));
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(form.getByLabel("In the bank (£m)", { exact: true })).toHaveValue("2.5");
  await expect(form.getByText("Old advice")).toHaveCount(0);
});
