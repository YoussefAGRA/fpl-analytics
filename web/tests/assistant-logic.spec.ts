import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { bestXI } from "../src/components/team/squad";
import { language, reply, SURE, type Answer, type Asker, type Memory, type Solve, type Solved } from "../src/lib/assistant/answer";
import model from "../src/lib/assistant/model.json";
import { buildIndex, guess, read, wake, type Lang, type Model } from "../src/lib/assistant/understand";
import { buildWorld } from "../src/lib/assistant/world";
import names from "./assistant-names.json";
import { makeEntry } from "./team";

// Lot 20: the assistant without its page. What it understands is marked on questions it never saw; what it answers is
// checked against the snapshot under test.

test.skip(({ isMobile }) => !!isMobile, "pure logic: once is enough");

const data = (file: string) => JSON.parse(readFileSync(path.join(process.env.FPL_EDGE_DATA_DIR ?? path.join(__dirname, "..", "data"), file), "utf8"));
const M = model as unknown as Model & { checks: [string, string, number][] };
const net = wake(M);
const world = buildWorld({ meta: data("meta.json"), players: data("players.json"), teams: data("teams.json"), fixtures: data("fixtures.json"), planner: data("planner.json"), backtest: data("backtest.json") });
const index = buildIndex(world.players, Object.entries(world.clubs).map(([code, c]) => ({ code: Number(code), ...c })), M);
const entry = makeEntry(1, "Test team");
const by = new Map(world.players.map((p) => [p.id, p]));
const squad = entry.squad.map((i) => by.get(i)!);
const exam = readFileSync(path.join(__dirname, "../../engine/fpl_edge/assistant/exam.tsv"), "utf8").trim().split(/\r?\n/).map((l) => l.split("\t") as [string, Lang, string]);

/** a plan that sells the first midfielder for the best one outside the squad */
const out = squad.find((p) => p.pos === "MID")!;
const into = world.players.find((p) => p.pos === "MID" && !entry.squad.includes(p.id))!;
const solve: Solve = async (s) => {
  const week = (gw: number, k: number) => ({ gw, in: k ? [] : [into.id], out: k ? [] : [out.id], hits: k || !s.max_hits ? 0 : 1 });
  const plan = { status: "optimal", gws: world.gws, plan: world.gws.map(week), total_xp: s.max_hits ? 310 : 300, hits: 0, seconds: 1 };
  const chip = { name: "wildcard", start: 1, stop: 38, expiring: false, weeks: world.gws, gains: [{ gw: world.gws[1], gain: 9.5 }], recommended: world.gws[1], lost: false };
  return { ...plan, ...(s.compare_chips ? { chip_plan: { instances: [chip], recommended: { chips: { wildcard: [world.gws[1]] }, gain: 9.5 }, alternatives: [], seconds: 1 } } : {}) } as unknown as Solved;
};
const asker = (withTeam: boolean): Asker => ({ world, index, entry: withTeam ? entry : null, solve, now: new Date(new Date(world.deadline).getTime() - 90 * 60_000) });

/** hold a conversation; the last answer */
async function talk(lines: string[], withTeam = true, lang: Lang = "en") {
  let memory: Memory | null = null;
  let answer: Answer = { title: "" };
  for (const line of lines) ({ answer, memory } = await reply(line, lang, (m) => guess(m, net), asker(withTeam), memory));
  return { answer, memory: memory as Memory | null };
}
const words = (a: Answer) => JSON.stringify({ ...a, runs: [] });

test("the browser reads the model exactly as the training did", () => {
  expect(M.checks.length).toBeGreaterThan(5);
  for (const [masked, label, p] of M.checks) {
    const [first] = guess(masked, net);
    expect(first.label, masked).toBe(label);
    expect(first.p, masked).toBeCloseTo(p, 2);
  }
});

test("questions it never saw", () => {
  const index = buildIndex(names.players as never, names.clubs as never, M);
  const marks = exam.map(([label, , text]) => {
    const [first] = guess(read(text, index).masked, net);
    return { ok: first.label === label, sure: first.p >= SURE };
  });
  const share = (xs: { ok: boolean }[]) => xs.filter((x) => x.ok).length / xs.length;
  const sure = marks.filter((x) => x.sure);
  console.log(`exam: ${(100 * share(marks)).toFixed(1)}% of ${marks.length}; sure of ${sure.length}, right ${(100 * share(sure)).toFixed(1)}%`);
  expect(share(marks)).toBeGreaterThan(0.94);
  expect(share(sure)).toBeGreaterThan(0.96);
  expect(new Set(exam.map(([l]) => l)).size).toBe(M.labels.length);
});

test("the language of a question", () => {
  const right = exam.filter(([, lang, text]) => language(text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), lang === "fr" ? "en" : "fr") === lang).length;
  console.log(`language: ${right} of ${exam.length}`);
  expect(right / exam.length).toBeGreaterThan(0.85);
});

for (const withTeam of [true, false])
  test(`every exam question gets a clean answer ${withTeam ? "with" : "without"} a team`, async () => {
    const unclear = new Set<string>();
    for (const [, lang, text] of exam) {
      const { answer } = await talk([text], withTeam, lang);
      expect(answer.title.length, text).toBeGreaterThan(3);
      expect(words(answer), text).not.toMatch(/undefined|NaN|Infinity|\[object|null/);
      if (withTeam) expect(answer.needTeam, text).toBeFalsy();
      for (const r of answer.rows ?? []) expect(by.has(r.id), text).toBe(true);
      // the questions it offers are ones it understands itself
      for (const n of answer.next ?? []) {
        const again = guess(read(n.text, index).masked, net)[0];
        if (again.p < SURE || (n.as && again.label !== n.as)) unclear.add(`${n.text} (${n.as}): ${again.label} ${again.p.toFixed(2)}`);
      }
    }
    expect([...unclear]).toEqual([]);
  });

test("captain: the best of the lineup, and a comparison for a name", async () => {
  const best = bestXI(squad, 0, world.lines, world.xiSize).captain!;
  const { answer, memory } = await talk(["Who should I captain?"]);
  expect(answer.title).toContain(best.name);
  expect(answer.rows![0]).toMatchObject({ id: best.id, value: best.xp[0].toFixed(1), mine: true });
  expect(memory!.why.join(" ")).toContain(best.name);
  expect((await talk(["Qui mettre capitaine ?"], true, "fr")).answer.rows![0].value).toBe(best.xp[0].toFixed(1).replace(".", ","));
});

test("a conversation goes on: another one, another budget, a pronoun, a name asked for", async () => {
  const one = await talk(["best defenders under 6m"]);
  const two = await talk(["best defenders under 6m", "anyone else?"]);
  const ids = (a: Answer) => a.rows!.map((r) => r.id);
  expect(ids(one.answer).every((i) => by.get(i)!.pos === "DEF" && by.get(i)!.price <= 6)).toBe(true);
  expect(ids(two.answer).some((i) => ids(one.answer).includes(i))).toBe(false);

  // full names: two players can share a short one
  const full = (p: (typeof squad)[number]) => `${p.first} ${p.last}`;
  const him = await talk([`Should I sell ${full(out)}?`, "who could replace him?"]);
  expect(him.memory!.label).toBe("replace");
  expect(him.memory!.read.players).toEqual([out.id]);

  const asked = await talk(["keep or sell?", full(out)]);
  expect(asked.memory!.label).toBe("keep");
  expect(asked.answer.rows![0].id).toBe(out.id);

  const why = await talk([`Should I sell ${full(out)}?`, "why?"]);
  expect(why.answer.text!.join(" ")).toContain(out.name);
});

test("transfers and chips say what the optimiser found", async () => {
  const t = (await talk(["What transfers should I make?"])).answer;
  expect(t.title).toContain(`${out.name} → ${into.name}`);
  expect(t.lists).toHaveLength(world.gws.length);
  const c = (await talk(["When should I play my wildcard?"])).answer;
  expect(c.title).toBe(`Play your Wildcard in gameweek ${world.gws[1]}`);
  const h = (await talk(["Is a -4 worth it?"])).answer;
  expect(h.title).toContain("-4 pays off");
});

test("the same chip twice, one for each half of the season: the one to play decides", async () => {
  const play = world.gws[2];
  const chip = { name: "3xc", start: 1, stop: 19, expiring: false, weeks: world.gws, gains: [{ gw: play, gain: 5.8 }], recommended: null as number | null, lost: false };
  const twice: Solve = async (s) => ({ ...(await solve(s)), chip_plan: { instances: [chip, { ...chip, start: 20, stop: 38, recommended: play }], recommended: { chips: { "3xc": [play] }, gain: 5.8 }, alternatives: [], seconds: 1 } }) as unknown as Solved;
  const left = [{ name: "3xc", start: 1, stop: 19 }, { name: "3xc", start: 20, stop: 38 }] as typeof entry.chips_left;
  const { answer } = await reply("When should I use my triple captain?", "en", (m) => guess(m, net), { ...asker(true), entry: { ...entry, chips_left: left }, solve: twice }, null);
  expect(answer.title).toBe(`Play your Triple Captain in gameweek ${play}`);
  expect(answer.lists).toHaveLength(2);
});

test("what it cannot answer, it says", async () => {
  expect((await talk(["who will win the election"])).answer.title).toMatch(/only know about FPL|not sure/);
  expect((await talk([`captain in gameweek ${world.gws.at(-1)! + 5}`])).answer.title).toContain("no projection");
  const lost = (await talk(["purple monkey dishwasher"])).answer;
  expect(lost.title).toMatch(/only know about FPL|not sure/);
  expect(lost.next!.length).toBeGreaterThan(0);
  expect((await talk(["rate my team"], false)).answer.needTeam).toBe(true);
});
