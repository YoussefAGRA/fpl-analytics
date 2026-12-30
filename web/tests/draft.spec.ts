import { test, expect, type Page } from "@playwright/test";
import { makeEntry, snapshot } from "./team";
import { bestXI, chipBlock, formation, nextFree, resume, schedule, swap, type Calendar, type Draft } from "../src/lib/draft";
import { checkShown, watchErrors } from "./helpers";

const entry = makeEntry(123, "North End");
const meta = snapshot();
const cal: Calendar = {
  players: Object.fromEntries(entry.squad.map((id,i) => [id, {
    ...entry.people![id], id, price: 5, team: i + 1, xp: [1,2,3,4], status:"a",
  }])), rules: meta.rules.squad, weeks:[18,19,20,21], deadlines:{}, fixtures:{}, season:"test",
};
const bench = entry.squad[12];
const base = { ...entry, ft:1, bank:0.5, sell:Object.fromEntries(entry.squad.map(id => [id,5])) };
const plan = (edits:Draft["edits"]) => schedule(base,cal,{edits},18);
cal.players[99901] = {...cal.players[bench], id:99901, price:5.5};
cal.players[99902] = {...cal.players[bench], id:99902, price:4.9, team:19};
cal.players[99903] = {...cal.players[bench], id:99903, price:5.6, team:20};

test("budget, hits, rolling transfers, wildcard and temporary Free Hit",() => {
  const buys = {12:99901,1:99902};
  expect(plan({18:{buys}})[0]).toMatchObject({bank:1,hits:4,score:8});
  expect(plan({18:{buys,chip:"wildcard"}})[1]).toMatchObject({ft:1,bank:1});
  const [fh,returned] = plan({18:{buys,chip:"freehit"}});
  expect(fh.hits).toBe(0);
  expect(returned).toMatchObject({ids:entry.squad,bank:5,ft:1});
  expect(nextFree(5,0)).toBe(5);
  expect(schedule(base,cal,{sales:{[bench]:60},edits:{}},18)[0].soldFor[12]).toBe(50);
  expect(nextFree(3,8,"freehit")).toBe(3);
  expect(nextFree(3,8,"wildcard")).toBe(3);
  expect(() => plan({18:{buys:{12:99903}}})).toThrow("£0.1m");
  expect(() => plan({18:{buys:{12:99901}},19:{buys:{2:99901}}})).toThrow("once");
  expect(() => plan({19:{buys:{0:99901}}})).toThrow("replacement");
});

test("chip windows, no consecutive Free Hits and scoring",() => {
  expect(plan({18:{chip:"bboost"},20:{chip:"bboost"}}).map(w => w.score)).toEqual([16,24,48,48]);
  expect(plan({18:{chip:"3xc"}})[0].score).toBe(13);
  expect(() => plan({18:{chip:"bboost"},19:{chip:"bboost"}})).toThrow("Used");
  expect(() => plan({19:{chip:"freehit"},20:{chip:"freehit"}})).toThrow("consecutive");
  expect(chipBlock("wildcard",19,{...base,chips_used:[{name:"wildcard",event:7}]},cal,{edits:{}})).toBe("Used GW7");
});

test("formation, armbands, bench order and deadline remapping",() => {
  const w = plan({})[0];
  expect(swap(w,0,12,cal)).toBeNull();
  expect(swap(w,11,12,cal)).toBeNull();
  expect(swap(w,12,13,cal)?.order[12]).toBe(13);
  const lineup = swap(w,w.captain,13,cal)!;
  expect(lineup.captain).toBe(13);
  expect(formation(bestXI(w,cal).order,w.ids,cal)).toBe(true);
  const carry = {ids:w.ids,edits:{19:{buys:{12:99901}}},lineup};
  expect(resume(carry,w.ids.toReversed(),19)?.edits[19].buys).toEqual({2:99901});
  expect(resume(carry,[],19)).toBeNull();
});

async function open(page:Page) {
  await page.clock.setFixedTime(new Date(Date.parse(meta.deadlines[entry.gw])-86400000));
  await page.route("**/api/entry/123", r => r.fulfill({json:entry}));
  await page.addInitScript(() => localStorage.setItem("fpl-edge:entry","123"));
  await page.goto("/planner",{waitUntil:"networkidle"});
  const panel = page.getByTestId("workshop");
  await expect(panel).toContainText("Gameweek "+entry.gw);
  return panel;
}

test("plan a transfer, carry it forward, persist it and reset", async ({page}) => {
  const errors = watchErrors(page);
  const panel = await open(page);
  if (process.env.EDGE_PREVIEW) await page.screenshot({path:"/tmp/draft-"+page.viewportSize()!.width+".png",scale:"css"});
  await panel.locator('[data-slot="1"]').click();
  await page.getByRole("button",{name:"Transfer",exact:true}).click();
  const dialog = page.getByRole("dialog");
  await checkShown(page,"market",errors);
  const target = dialog.locator("button:enabled").last();
  await target.click();
  await expect(panel).toContainText("transfers · 1");
  const transferred = panel.locator('[data-slot="1"] [data-pitch-card]');
  const name = (await transferred.getAttribute("aria-label"))!.split(",")[0];
  expect(name).toBeTruthy();
  if (meta.horizon.length>1) {
    await panel.getByLabel("Next gameweek").click();
    await expect(panel).toContainText("Gameweek "+(entry.gw+1));
    expect((await transferred.getAttribute("aria-label"))!.split(",")[0]).toBe(name);
  }
  await page.reload();
  await expect(panel).toContainText("transfers · 1");
  await panel.getByText("Reset draft").click();
  await page.getByText("Restore imported squad and budget").click();
  await expect(panel).toContainText("transfers · 0");
  await panel.getByLabel("Undo last change").click();
  await expect(panel).toContainText("transfers · 1");
});

test("drag a substitute, undo, tap to swap and swipe gameweeks", async ({page,isMobile}) => {
  const panel = await open(page);
  const pitch = panel.getByTestId("draft-pitch");
  const benchPlayer = pitch.locator('[data-slot="12"]');
  const starter = pitch.locator('[data-slot="1"]');
  await pitch.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  const onPitch = pitch.locator('.turf [data-slot="12"]');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type:"touchStart"|"touchEnd"|"touchMove",x=0,y=0) => cdp.send("Input.dispatchTouchEvent",{ type,touchPoints:type==="touchEnd"?[]:[{x,y}] });
  if (isMobile) {
    const a = (await benchPlayer.boundingBox())!, b = (await starter.boundingBox())!;
    await touch("touchStart",a.x+20,a.y+22);
    await expect(starter).toHaveAttribute("data-drop","ok");
    await touch("touchMove",b.x+20,b.y+22);
    await touch("touchEnd");
  } else await benchPlayer.dragTo(starter);
  await expect(onPitch).toBeVisible();
  await panel.getByLabel("Undo last change").click();
  await expect(onPitch).toHaveCount(0);
  await starter.click();
  await page.getByText("Substitute or reorder").click();
  await benchPlayer.click();
  await expect(onPitch).toBeVisible();
  if (isMobile && meta.horizon.length>1) {
    for (const [x,end,week] of [[280,90,1],[90,280,0]]) {
      await touch("touchStart",x,400);
      await touch("touchMove",end,400);
      await touch("touchEnd");
      await expect(panel).toContainText("Gameweek "+(entry.gw+week));
    }
  }
});

test("full pitch, budgets, captain and chip choices are reversible", async ({ page, isMobile }) => {
  const panel = await open(page);
  await panel.getByRole("button",{name:"Full screen"}).click();
  const exit = panel.getByRole("button",{name:"Exit full screen"});
  await expect(exit).toBeVisible();
  if (process.env.EDGE_PREVIEW) await page.screenshot({path:"/tmp/focus-"+page.viewportSize()!.width+".png",scale:"css"});
  const sub = panel.locator('[data-slot="14"]');
  if (isMobile) await expect(sub).toBeInViewport({ ratio: 0.99 });
  await panel.getByLabel("Draft settings").click();
  const settings = page.getByRole("dialog");
  await settings.getByLabel("Initial bank").fill("1.2");
  await settings.getByLabel("Initial free transfers").fill("4");
  await settings.getByText("Apply budget").click();
  await expect(panel).toContainText("£1.2m");
  await panel.locator('[data-slot="1"]').click();
  await page.getByRole("dialog").getByRole("button",{name:"Captain",exact:true}).click();
  await expect(panel.locator('[data-slot="1"]')).toHaveAccessibleName(/points, captain/);
  await panel.getByRole("button",{name:"Chips",exact:true}).click();
  await page.getByRole("dialog").getByText("Triple Captain").click();
  await expect(panel.locator('[data-slot="1"]')).toContainText("TC");
  await page.keyboard.press("Escape");
  await expect(exit).toHaveCount(0);
  await panel.getByLabel("Undo last change").click();
  await expect(panel.locator('[data-slot="1"]')).not.toContainText("TC");
});

test("sort replacements by price and both projections without making a transfer",async ({page})=>{
  const panel = await open(page);
  await panel.locator('[data-slot="1"]').click();
  await page.getByRole("button",{name:"Transfer",exact:true}).click();
  const dialog = page.getByRole("dialog");
  const labels = dialog.getByRole("group",{name:"Sort replacements"});
  const sortBy = (name:string) => labels.getByRole("button",{name,exact:true}).click();
  async function verify(column:number, desc:boolean) {
    const values = await dialog.locator("button:has(small)").evaluateAll((buttons,i) =>
      buttons.map(button => Number(button.children[i].firstChild?.textContent?.replace(/[^0-9.]/g,""))),column);
    expect(values.length).toBeGreaterThan(1);
    expect(values).toEqual(values.toSorted((a,b) => desc ? b-a : a-b));
  }
  await verify(2,true);
  await sortBy("Price");
  await verify(1,false);
  await sortBy("Price");
  await verify(1,true);
  await sortBy("Total");
  await verify(3,true);
  if (process.env.EDGE_PREVIEW) await page.screenshot({path:"/tmp/market-sort-"+page.viewportSize()!.width+".png",scale:"css"});
  await sortBy("Total");
  await verify(3,false);
  await dialog.getByRole("button",{name:"Close"}).click();
  await expect(panel).toContainText("transfers · 0");
});
