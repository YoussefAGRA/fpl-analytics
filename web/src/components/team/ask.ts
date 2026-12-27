// The text a manager pastes into their own AI chat (lot 19). Pure functions over what the "My team" page already
// holds: no AI is called from here, and neither the FPL ID nor the manager's name goes into the text.

import type { EntryData, PlanResult } from "../../lib/types";
import { bestXI, flags, horizonPoints, POSITIONS, type Fixtures, type Lines, type Lite, type Swap } from "./squad";

export type Question = "transfers" | "captain" | "compare";

/** asked when the manager types nothing */
export const QUESTIONS: Record<Question, string> = {
  transfers: "Which transfers should I make this gameweek, if any, and which should I plan for the next ones?",
  captain: "Who should I captain this gameweek, and who should be my vice-captain?",
  compare: "Which of these players is the best pick for my squad?",
};

export type AskInput = {
  kind: Question;
  /** the manager's own words, if any */
  own?: string;
  entry: Pick<EntryData, "bank" | "ft" | "sell" | "chips_left" | "chips_available" | "unknown" | "detail">;
  /** the real squad, without the what-if swaps */
  squad: Lite[];
  pool: Lite[];
  swaps: Swap[];
  compare: number[];
  /** the optimiser's plan for the real squad, or null when it did not answer */
  plan: Pick<PlanResult, "plan" | "total_xp" | "hits"> | null;
  gws: number[];
  fixtures: Fixtures;
  clubs: Record<number, { short: string; name: string }>;
  lines: Lines;
  xiSize: number;
  clubLimit: number;
  /** when the projections were made, and the deadline (ISO) */
  madeAt: string;
  deadline: string;
  /** the language of the reader's browser, in English ("French") */
  language?: string;
};

const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const LINE: Record<Lite["pos"], string> = { GKP: "Goalkeepers", DEF: "Defenders", MID: "Midfielders", FWD: "Forwards" };
/** players offered outside the squad, per position: enough to discuss another move than the plan's */
const OPTIONS: Record<Lite["pos"], number> = { GKP: 3, DEF: 8, MID: 8, FWD: 6 };

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const money = (x: number) => `£${x.toFixed(1)}m`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const utc = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso))} UTC`;

export function askText(a: AskInput): string {
  const { kind, entry, squad, gws, clubs } = a;
  const byId = new Map([...a.pool, ...squad].map((p) => [p.id, p]));
  const name = (id: number) => byId.get(id)?.name ?? `player ${id}`;
  const club = (p: Lite) => clubs[p.team]?.short ?? "?";
  const inSquad = new Set(squad.map((p) => p.id));

  const match = (p: Lite, gw: number) => {
    const list = a.fixtures[p.team]?.[gw];
    if (!list) return "";
    if (!list.length) return " no match";
    return ` ${list.map((f) => `${clubs[f.opp]?.short ?? "?"} ${f.home ? "H" : "A"} ${p.pos === "MID" || p.pos === "FWD" ? f.att : f.def}/5`).join(" + ")}`;
  };
  const weeks = (p: Lite) => gws.map((g, w) => `GW${g} ${(p.xp[w] ?? 0).toFixed(1)}${match(p, g)}`).join("; ");
  /** one player on one line: price, chance of starting, each week, what to watch */
  const line = (p: Lite, more: string[] = []) => {
    const sell = inSquad.has(p.id) ? entry.sell[String(p.id)] : undefined;
    const bits = [
      `${p.name} (${club(p)}, ${p.pos})`,
      sell != null && sell !== p.price ? `${money(p.price)}, sells for ${money(sell)}` : money(p.price),
      ...(p.start != null ? [`starts ${pct(p.start)}`] : []),
      ...more,
      weeks(p),
      `total ${sum(p.xp).toFixed(1)}`,
      // the difficulty of each match is already there
      ...flags(p, gws, a.fixtures)
        .filter((f) => !/fixtures$|^Starts /.test(f.label))
        .map((f) => (p.status !== "a" && f.detail === p.news && p.news ? `${f.label}: ${p.news}` : f.label)),
    ];
    return `- ${bits.join(" | ")}`;
  };

  const best = bestXI(squad, 0, a.lines, a.xiSize);
  const stay = horizonPoints(squad, gws.length, a.lines);
  const out: string[] = [];
  const block = (title: string, rows: string[]) => out.push("", `## ${title}`, ...rows);

  out.push(`Help me with my Fantasy Premier League (FPL) team for gameweek ${gws[0]}. The deadline is ${utc(a.deadline)}.`);
  block("My question", [a.own?.trim() || QUESTIONS[kind]]);

  block("How to answer", [
    "- Use the figures below for prices, projected points and fixtures. What you remember about players, clubs and prices may be out of date.",
    "- If something you need is not here, say so. Never make up a figure.",
    "- Start with your recommendation, then the figures behind it, then the best alternative and what would change your mind.",
    "- Projected points are averages: a gap under half a point over one gameweek is close to a coin toss. Say when it is close.",
    `- FPL rules: 15 players, at most ${a.clubLimit} from one club, a transfer replaces a player with one of the same position, and each transfer beyond the free ones costs 4 points. The money for a purchase is the bank plus what the sold players sell for.`,
    "- Do the sums on budget and points whenever you suggest a move, and remember I may ask follow-up questions.",
    `- Remind me to check the team news: anything after ${utc(a.madeAt)} is missing here.`,
    ...(a.language && a.language !== "English" ? [`- Answer in ${a.language}, unless I write to you in another language.`] : []),
  ]);

  const chips = (entry.chips_left?.length ? entry.chips_left.filter((c) => c.stop >= gws[0]).map((c) => `${CHIP[c.name] ?? c.name} (GW${Math.max(c.start, gws[0])} to GW${c.stop})`) : entry.chips_available.map((c) => CHIP[c] ?? c)).join(", ");
  block("My situation", [
    `- In the bank: ${money(entry.bank)}`,
    `- Free transfers: ${entry.ft} (estimated from my history)`,
    `- Chips left: ${chips || "none"}`,
    ...(entry.unknown.length ? [`- ${entry.unknown.length} player(s) of my squad are missing from this data.`] : []),
  ]);

  block(`My squad, projected points for gameweeks ${gws[0]} to ${gws.at(-1)}`, [
    "After each figure: the opponent, H for home or A for away, and the difficulty from 1 (easy) to 5 (hard).",
    ...POSITIONS.flatMap((pos) => {
      const rows = squad.filter((p) => p.pos === pos).sort((x, y) => sum(y.xp) - sum(x.xp));
      return rows.length ? [`${LINE[pos]}:`, ...rows.map((p) => line(p))] : [];
    }),
  ]);

  block(`Best lineup for gameweek ${gws[0]}, from the projections`, [
    `- Start: ${best.xi.map((p) => p.name).join(", ")}`,
    `- Bench: ${best.bench.map((p) => p.name).join(", ")}`,
    `- Captain ${best.captain?.name ?? "?"}, vice-captain ${best.vice?.name ?? "?"}: ${best.points.toFixed(1)} projected points, captain counted twice`,
  ]);

  if (kind === "captain") {
    const top = [...best.xi].sort((x, y) => (y.xp[0] ?? 0) - (x.xp[0] ?? 0)).slice(0, 5);
    block(`My captain options for gameweek ${gws[0]}`, [
      "Points before doubling, from thousands of simulations of each match.",
      ...top.map((p) => {
        const w = entry.detail?.[String(p.id)]?.weeks.find((x) => x.gw === gws[0]);
        return `- ${[
          `${p.name} (${club(p)})`,
          `${(p.xp[0] ?? 0).toFixed(1)} projected${match(p, gws[0])}`,
          ...(w ? [`10 or more: ${pct(w.p10plus)}`, `2 or fewer: ${pct(w.pblank)}`, `one week in ten: ${w.q[0]} or fewer, ${w.q[4]} or more`, `plays 60 minutes: ${pct(w.p60)}`] : []),
          `owned by ${p.own.toFixed(1)}% of managers`,
        ].join(" | ")}`;
      }),
    ]);
  }

  if (kind === "compare") {
    const chosen = a.compare.map((i) => byId.get(i)).filter((p): p is Lite => p != null);
    block("The players to compare", chosen.map((p) =>
      line(p, [inSquad.has(p.id) ? "already in my squad" : "not in my squad", ...(p.p60 != null ? [`plays 60 minutes: ${pct(p.p60)}`] : []), `owned by ${p.own.toFixed(1)}%`, `form ${p.form.toFixed(1)}`, `${p.pts} points this season`]),
    ));
  }

  if (kind === "transfers") {
    block("What an optimiser recommends", a.plan
      ? [
          `It searched every legal squad over gameweeks ${a.plan.plan[0]?.gw} to ${a.plan.plan.at(-1)?.gw}, with at most two paid transfers in all.`,
          ...a.plan.plan.map((w) =>
            `- GW${w.gw}: ${w.in.length || w.out.length ? `sell ${w.out.map(name).join(", ")}; buy ${w.in.map((i) => { const p = byId.get(i); return p ? `${p.name} (${club(p)}, ${money(p.price)})` : name(i); }).join(", ")}` : "no transfer"}${w.hits ? `; costs ${w.hits * 4} points` : ""}; captain ${name(w.captain)}; ${w.xp.toFixed(1)} projected; ${money(w.bank)} left`,
          ),
          `- Total: ${a.plan.total_xp.toFixed(1)} points${a.plan.hits ? ", paid transfers deducted" : ""}. ${a.plan.plan.length === gws.length ? `With no transfer at all: ${stay.toFixed(1)}.` : ""}`.trimEnd(),
          "Explain this plan, and say where you agree or disagree with it.",
        ]
      : [`The optimiser did not answer. With no transfer at all my squad is projected ${stay.toFixed(1)} points over these gameweeks.`]);
    block("Best projected players outside my squad", [
      "Any price, best total first. A name missing here is not a recommendation against him.",
      ...POSITIONS.flatMap((pos) => {
        const buys = new Set(a.plan?.plan.flatMap((w) => w.in) ?? []);
        const rows = a.pool.filter((p) => p.pos === pos && !inSquad.has(p.id) && p.status !== "u").sort((x, y) => sum(y.xp) - sum(x.xp));
        // whoever the plan buys must be here, however far down
        return [`${LINE[pos]}:`, ...rows.filter((p, i) => i < OPTIONS[pos] || buys.has(p.id)).map((p) => line(p))];
      }),
    ]);
  }

  if (a.swaps.length) block("Transfers I am thinking about", a.swaps.map((s) => `- ${name(s.out)} out, ${name(s.in)} in`));

  out.push("", `Figures: FPL Edge, a statistical model of FPL points, made ${utc(a.madeAt)}.`);
  return out.join("\n");
}
