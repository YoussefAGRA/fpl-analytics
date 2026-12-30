"use client";

import { useSort } from "@/components/sort";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { Workshop } from "./workshop";
import type { Calendar } from "@/lib/draft";
import { ChipPlan } from "@/components/planner/chip-plan";
import { PlanSummary } from "@/components/planner/plan-summary";
import { PlanView, type Person, type TeamLook } from "@/components/planner/plan-view";
import type { ChipPlan as ChipPlanData, EntryData as Entry, PlanResult } from "@/lib/types";
import { cn } from "@/lib/utils";

type ChipReport = Record<string, { best: { gw: number; gain: number; player?: number } | null; by_gw: { gw: number; gain: number }[] }>;
type Plan = PlanResult & { people: Record<number, Person>; gws: number[]; chips?: ChipReport; chip_plan?: ChipPlanData; note?: string };
type Opts = {
  ft: number;
  bank: number;
  horizon: number;
  hits: number;
  chip: string;
  compare: boolean;
  minBank: number;
  steady: boolean;
  keep: number[];
  toSell: number[];
  exclude: number[];
};

function settingsFor(entry?: Entry, previous?: Opts): Opts {
  return {
    horizon: 6, hits: 2, compare: false, minBank: 0, steady: false, ...previous,
    ft: entry?.ft ?? 1, bank: entry?.bank ?? 0, chip: "none", keep: [], toSell: [], exclude: [],
  };
}

const CHIP_NAME: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const POS_ORDER = { GKP: 0, DEF: 1, MID: 2, FWD: 3 } as const;

function forPlanning(e: Entry): Entry {
  if (!e.planningGw) return e;
  const gw = e.planningGw;
  const left = (e.chips_left ?? []).map(c => {
    const consecutive = c.name === "freehit" && e.chips_used.some(x => x.name === "freehit" && x.event === gw-1);
    return consecutive ? { ...c, start: Math.max(gw+1,c.start) } : c;
  }).filter(c => c.stop >= gw && c.stop >= c.start);
  return { ...e, gw, chips_left: left, chips_available: left.filter(c => c.start <= gw).map(c => c.name) };
}

const FIELD_LABEL = "text-base font-semibold text-chalk";
const FIELD_HINT = "mt-1.5 text-sm text-chalk-3";

/** `fit`: as wide as its choices, for a list whose length varies (a single long pill looked like a broken button) */
function Segmented<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
  fit = false,
}: {
  label: string;
  hint?: string;
  value: T;
  options: { v: T; l: string }[];
  onChange: (v: T) => void;
  fit?: boolean;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <div className={FIELD_LABEL}>{label}</div>
      <div role="radiogroup" aria-label={label} aria-describedby={hint ? id : undefined} className={cn("seg mt-2 bg-stand-2", fit && "w-fit max-w-full flex-wrap")}>
        {options.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)} className={cn("text-sm", fit ? "px-4" : "flex-1 px-1")}>
            {o.l}
          </button>
        ))}
      </div>
      {hint && <p id={id} className={FIELD_HINT}>{hint}</p>}
    </div>
  );
}

function Money({ label, hint, step, value, onChange }: { label: string; hint: string; step: number; value: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={cn("block", FIELD_LABEL)}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={0}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
        aria-describedby={`${id}-hint`}
        className="mt-2 min-h-11 w-full rounded-md bg-stand-2 px-3 tab text-chalk focus:ring-2 focus:ring-armband focus:outline-none"
      />
      <p id={`${id}-hint`} className={FIELD_HINT}>{hint}</p>
    </div>
  );
}

function Toggle({ open, controls, onClick, children }: { open: boolean; controls: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onClick} className="btn-2">
      <span>{children}</span>
      <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  );
}

/** The transfer planner for an imported squad. `preset`: a team already loaded by the page ("My team", lot 4): no
 *  ID form and no automatic plan; the plan runs when asked. */
export function MyTeam({ teams, riskReady, preset, editor }: { editor?: Calendar; teams: TeamLook; riskReady: boolean; preset?: Entry }) {
  const chipSort = useSort<"chip" | number>();
  const saved = useEntry();
  const panelId = useId();
  const steadyId = useId();
  const [entry, setEntry] = useState<Entry | null>(() => preset ? forPlanning(preset) : null);
  const [plan, setPlan] = useState<Plan | null>(null);
  // Keep the player controls usable while the recommendations are hidden or a retry fails.
  const [people, setPeople] = useState<Plan["people"] | null>(null);
  const [changed, setChanged] = useState(false);
  /** what is unfolded under the main questions */
  const [panel, setPanel] = useState<"settings" | "players" | null>(null);
  const [tap, setTap] = useState<"keep" | "sell">("keep");
  const [busy, setBusy] = useState<"entry" | "plan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(() => settingsFor(preset));
  const { ft, bank, horizon, hits, chip, compare, minBank, steady, keep, toSell, exclude } = current;
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  // the answer comes below the settings: bring it up when it would land out of sight
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = answer.current;
    if (!plan || !el || el.getBoundingClientRect().top < window.innerHeight * 0.6) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  }, [plan]);

  function change(patch: Partial<Opts>) {
    if ((Object.keys(patch) as (keyof Opts)[]).every((key) => current[key] === patch[key])) return;
    setCurrent({ ...current, ...patch });
    if (people || busy === "plan") {
      request.current?.abort();
      setBusy(null);
      setPlan(null);
      setChanged(true);
    }
    setError(null);
  }

  // Starting a new solve or loading another team supersedes the previous request.
  const begin = useCallback((kind: "entry" | "plan") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(kind);
    setPlan(null);
    setChanged(false);
    setError(null);
    return controller;
  }, []);

  async function runPlan(e: Entry, opts: Opts) {
    const controller = begin("plan");
    try {
      const r = await fetch("/api/optimize", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          squad: e.squad,
          start_gw: e.gw,
          market: e.market,
          bank: opts.bank,
          ft: opts.ft,
          sell: e.sell,
          horizon: opts.horizon,
          max_hits: Math.min(opts.hits, 2),
          max_total_hits: opts.hits,
          min_bank: opts.minBank,
          risk: opts.steady ? "steady" : "balanced",
          locked: opts.keep,
          banned: [...opts.toSell, ...opts.exclude],
          chip: opts.chip === "none" ? null : opts.chip,
          compare_chips: opts.compare && opts.chip === "none" && (e.chips_left ?? []).some((c) => c.start <= e.gw + opts.horizon - 1),
          chips_available: e.chips_available,
          chips_left: e.chips_left,
        }),
      });
      const data = await r.json().catch(() => ({ error: "The optimiser is not reachable." }));
      if (controller.signal.aborted) return;
      if (!r.ok || data.error) throw new Error(data.error ?? "The optimiser failed.");
      setPeople(data.people);
      setPlan(data);
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally {
      if (request.current === controller) setBusy(null);
    }
  }

  /** the ID whose squad is on screen: coming back to the page must not undo the settings */
  const loaded = useRef<string | null>(null);
  const load = useCallback(async (id: string): Promise<Entry | null> => {
    const controller = begin("entry");
    try {
      const r = await fetch(`/api/entry/${id}`, { signal: controller.signal });
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (controller.signal.aborted) return null;
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      loaded.current = id;
      saveEntry(id);
      setPeople(null);
      const imported = forPlanning(data);
      setEntry(imported);
      setCurrent((prev) => settingsFor(imported, prev));
      return imported;
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
      return null;
    } finally {
      if (request.current === controller) setBusy(null);
    }
  }, [begin]);

  /** the ID typed in the form: load the team and plan straight away */
  async function follow(id: string) {
    const e = await load(id);
    if (e && !editor) void runPlan(e, settingsFor(e, current));
    return e != null;
  }

  // the team saved on this device loads by itself; its plan, slower, runs when asked
  useEffect(() => {
    if (preset || !saved || loaded.current === saved) return;
    const t = window.setTimeout(() => void load(saved), 0);
    return () => window.clearTimeout(t);
  }, [preset, saved, load]);

  const known: Record<number, Person> = { ...entry?.people, ...people };
  const lastWeek = Math.min((entry?.gw ?? 1)+horizon-1, editor?.weeks.at(-1) ?? 38);
  const left = entry?.chips_left ?? [];
  const inPlan = entry ? left.filter((c) => c.start <= lastWeek) : [];
  const canPlanChips = inPlan.length > 0;
  const planChips = compare && canPlanChips;
  const chipOptions = [
    { v: "none", l: "No chip" },
    ...(canPlanChips ? [{ v: "best", l: "Find the best weeks" }] : []),
    ...(entry?.chips_available ?? []).map((c) => ({ v: c, l: `${CHIP_NAME[c] ?? c} now` })),
  ];
  const nextChips = left.length ? Math.min(...left.map((c) => c.start)) : null;
  const chipHint = !entry
    ? ""
    : entry.chips_available.length
      ? `“Now” means gameweek ${entry.gw}.${canPlanChips ? " Finding the best weeks takes about 30 seconds more." : ""}`
      : nextChips == null
        ? "You have no chips left to play."
        : `You have no chip to play in GW${entry.gw}: your next ones open in GW${nextChips}.${canPlanChips ? " Finding their best weeks takes about 30 seconds more." : ""}`;
  const tweaks = entry ? [ft !== entry.ft, bank !== entry.bank, minBank > 0, riskReady && steady].filter(Boolean).length : 0;

  const stateOf = (id: number) => (keep.includes(id) ? "keep" : toSell.includes(id) ? "sell" : null);
  /** a tap gives the player the chosen order, or takes it back */
  function mark(id: number) {
    const next = stateOf(id) === tap ? null : tap;
    const without = (ids: number[]) => ids.filter((x) => x !== id);
    change({ keep: next === "keep" ? [...without(keep), id] : without(keep), toSell: next === "sell" ? [...without(toSell), id] : without(toSell) });
  }
  function excludeAndPlan(id: number) {
    if (!entry || exclude.includes(id)) return;
    const next = { ...current, exclude: [...exclude, id] };
    setCurrent(next);
    void runPlan(entry, next);
  }
  function planWithChips() {
    if (!entry) return;
    const next = { ...current, chip: "none", compare: true };
    setCurrent(next);
    void runPlan(entry, next);
  }
  const named = (id: number) => known[id]?.name ?? `#${id}`;
  const squadByLine = (entry?.squad ?? []).filter((id) => known[id]).toSorted((a, b) => (POS_ORDER[known[a]?.pos ?? "FWD"] - POS_ORDER[known[b]?.pos ?? "FWD"]) || (known[b]?.price ?? 0) - (known[a]?.price ?? 0));

  return (
    <div className="space-y-4">
      {entry && editor && busy !== "entry" && <Workshop key={entry.id} entry={entry} calendar={editor} teams={teams} />}
      {!preset && <EntryBar onSubmit={follow} busy={busy !== null} label="Load my team" onReload={() => saved && void load(saved)} />}

      {error && (
        <p role="alert" className="rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {/* the room the settings will take, so that the drafts below do not jump when the saved team arrives */}
      {!entry && !error && saved !== "" && <div className="min-h-[46rem] rounded-lg bg-stand/50 sm:min-h-[37.5rem] md:min-h-[31.25rem] lg:min-h-[29.75rem]" aria-hidden />}

      {entry && entry.gw <= lastWeek && busy !== "entry" && (
        <div className="rounded-lg bg-stand p-4 lg:p-6">
          {editor && <h2 className="heading mb-2 text-2xl">Transfer optimiser</h2>}
          {editor && <p className="mb-3 text-sm text-chalk-2">Recommendations use your imported squad, independently of the draft above.</p>}
          <div className="flex flex-wrap items-center gap-x-3 text-base text-chalk-2">
            <p>
              You have <strong className="font-semibold text-chalk">{ft} free transfer{ft === 1 ? "" : "s"}</strong> and{" "}
              <strong className="font-semibold text-chalk">£{bank.toFixed(1)}m</strong> for gameweek {entry.gw}.
            </p>
            <button type="button" onClick={() => setPanel("settings")} className="min-h-11 text-chalk-2 underline decoration-chalk-3 underline-offset-4 hover:text-chalk">
              Not right?
            </button>
          </div>
          {entry.unknown.length > 0 && <p className="text-sm text-chalk">{entry.unknown.length} player(s) could not be matched.</p>}

          <div className="mt-3 grid gap-x-8 gap-y-5 md:grid-cols-2">
            <Segmented
              label="How far ahead?"
              hint={`Gameweeks ${entry.gw} to ${lastWeek}`}
              value={horizon}
              options={[{ v: 3, l: "3 gameweeks" }, { v: 6, l: "6 gameweeks" }]}
              onChange={(horizon) => change({ horizon })}
            />
            <Segmented
              label="Extra transfers?"
              hint="Each one beyond your free transfers costs 4 points"
              value={hits}
              options={[{ v: 0, l: "None" }, { v: 1, l: "Up to 1" }, { v: 2, l: "Up to 2" }, { v: 4, l: "Up to 4" }]}
              onChange={(hits) => change({ hits })}
            />
          </div>
          <div className="mt-5">
            {chipOptions.length > 1 ? (
              <Segmented
                label="Use a chip?"
                hint={chipHint}
                fit
                value={chip !== "none" ? chip : planChips ? "best" : "none"}
                options={chipOptions}
                onChange={(v) => change({ chip: v === "best" ? "none" : v, compare: v === "best" })}
              />
            ) : (
              <p className="text-base text-chalk-2">{chipHint}</p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <Toggle open={panel === "settings"} controls={panelId} onClick={() => setPanel(panel === "settings" ? null : "settings")}>
              More settings{tweaks > 0 && ` (${tweaks} changed)`}
            </Toggle>
            {squadByLine.length > 0 && (
              <Toggle open={panel === "players"} controls={panelId} onClick={() => setPanel(panel === "players" ? null : "players")}>
                Keep or sell a player{keep.length + toSell.length > 0 && ` (${keep.length + toSell.length})`}
              </Toggle>
            )}
          </div>

          <div id={panelId}>
            {panel === "settings" && (
              <div className="mt-3 grid items-start gap-x-8 gap-y-5 rounded-lg bg-night/40 p-4 md:grid-cols-2">
                <Segmented
                  label="Free transfers"
                  hint="Worked out from your FPL history"
                  value={ft}
                  options={[0, 1, 2, 3, 4, 5].map((v) => ({ v, l: String(v) }))}
                  onChange={(ft) => change({ ft })}
                />
                <Money label="In the bank (£m)" hint="What you can spend on top of your sales" step={0.1} value={bank} onChange={(bank) => change({ bank })} />
                <Money
                  label="Keep in the bank (£m)"
                  hint={`Money you want left after GW${lastWeek}`}
                  step={0.5}
                  value={minBank}
                  onChange={(minBank) => change({ minBank })}
                />
                {riskReady && (
                  <div>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-chalk">
                      <input type="checkbox" checked={steady} onChange={(e) => change({ steady: e.target.checked })} aria-describedby={steadyId} className="size-5 accent-chalk" />
                      Prefer steady scorers
                    </label>
                    <p id={steadyId} className="text-sm text-chalk-3">
                      Fewer ups and downs from week to week, for about 1% fewer expected points
                    </p>
                  </div>
                )}
              </div>
            )}
            {panel === "players" && (
              <div className="mt-3 rounded-lg bg-night/40 p-4">
                <Segmented
                  label="When I tap a player"
                  hint={tap === "keep" ? "The plan will never sell the players you tap. Tap again to undo." : "The plan will sell the players you tap. Tap again to undo."}
                  fit
                  value={tap}
                  options={[{ v: "keep", l: "Keep" }, { v: "sell", l: "Sell" }]}
                  onChange={setTap}
                />
                <ul className="mt-4 flex flex-wrap gap-2">
                  {squadByLine.map((id) => {
                    const s = stateOf(id);
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => mark(id)}
                          aria-label={`${named(id)}: ${s === "keep" ? "kept every week" : s === "sell" ? "sold now" : "left to the plan"}`}
                          className={cn(
                            "flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm",
                            s === "keep" ? "border-chalk bg-stand-2 text-chalk" : s === "sell" ? "border-flare bg-flare/15 text-chalk" : "border-transparent bg-stand-2 text-chalk-2 hover:text-chalk",
                          )}
                        >
                          <span className="text-xs text-chalk-3">{known[id]?.pos ?? ""}</span>
                          <span className="max-w-[8rem] truncate">{named(id)}</span>
                          {s && <span className={cn("rounded-sm px-1 text-xs font-bold text-night", s === "keep" ? "bg-chalk" : "bg-flare")}>{s === "keep" ? "Keep" : "Sell"}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {exclude.length > 0 && (
            <div className="mt-4">
              <div className="text-sm text-chalk-2">Never buy (press to allow again)</div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {exclude.map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => change({ exclude: exclude.filter((i) => i !== id) })}
                      aria-label={`Allow ${named(id)} again`}
                      className="btn-2"
                    >
                      <span className="max-w-[8rem] truncate line-through decoration-flare">{named(id)}</span>
                      <X className="size-4 text-chalk-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {changed && (
            <p role="status" className="mt-5 text-base text-chalk">
              Settings changed. Press Plan transfers for a new plan.
            </p>
          )}
          <button onClick={() => runPlan(entry, current)} disabled={busy !== null} className={cn("btn w-full disabled:opacity-60 sm:w-auto", changed ? "mt-2" : "mt-5")}>
            {busy === "plan" ? "Planning" : "Plan transfers"}
          </button>
        </div>
      )}

      {busy === "plan" && (
        <div className="rounded-lg bg-stand p-4" aria-live="polite">
          <p className="text-base text-chalk">
            {planChips && chip === "none"
              ? "Searching every legal squad for the best transfers, then the best weeks for your chips. This can take half a minute."
              : "Searching every legal squad for the best transfers. This takes a few seconds."}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stand-2">
            <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-chalk-2" />
          </div>
        </div>
      )}

      {plan && (
        <div ref={answer} className="scroll-mt-6 space-y-4 lg:scroll-mt-24">
          {plan.note && <p className="text-base text-chalk">{plan.note}</p>}
          <PlanSummary plan={plan} people={plan.people} />
          {plan.status !== "optimal" && (
            <p className="text-sm text-chalk-3">
              {plan.proven_gap != null
                ? `The search ran out of time: a better plan may exist, by ${(plan.proven_gap * 100).toFixed(1)}% at most. Planning 3 gameweeks is quicker.`
                : "The search ran out of time: a slightly better plan may exist. Planning 3 gameweeks is quicker."}
            </p>
          )}
          <h3 className="heading pt-4 text-2xl text-chalk">Your team each gameweek</h3>
          <PlanView plan={plan} people={plan.people} teams={teams} gws={plan.gws} onExclude={busy === null ? excludeAndPlan : undefined} />
          {plan.chip_plan && <ChipPlan data={plan.chip_plan} people={plan.people} teams={teams} gws={plan.gws} />}
          {!plan.chip_plan && !plan.chips && (entry?.chips_left ?? []).some((c) => c.start <= plan.gws[plan.gws.length - 1]) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-stand p-4 lg:px-6">
              <p className="text-base text-chalk-2">
              {(() => {
                const last = plan.gws[plan.gws.length - 1];
                const soon = (entry?.chips_left ?? []).filter((c) => c.stop <= last);
                const names = [...new Set(soon.map((c) => CHIP_NAME[c.name] ?? c.name))].join(", ");
                return soon.length
                  ? `${names} expire${soon.length > 1 ? "" : "s"} after GW${Math.max(...soon.map((c) => c.stop))}, inside this plan. `
                  : "You have chips to play in these gameweeks. ";
              })()}
              Want to know the best week for each?
              </p>
              <button type="button" onClick={planWithChips} disabled={busy !== null} className="btn-2">
                Find the best weeks (about 30 s)
              </button>
            </div>
          )}
          {!plan.chip_plan && plan.chips && Object.keys(plan.chips).length > 0 && (
            <div className="rounded-lg bg-stand p-4">
              <h3 className="text-lg font-semibold text-chalk">When to play your chips</h3>
              <p className="mt-1 text-sm text-chalk-2">Extra projected points over the plan above, if played in each gameweek</p>
              <div className="scroll-x mt-3">
                <table className="data [--edge:0px] w-full min-w-[28rem] text-sm tab">
                  <thead className="text-xs text-chalk-3">
                    <tr className="border-b border-line text-right">
                      {chipSort.header("chip", "Chip", { ascending: true, className: "text-left font-normal" })}
                      {plan.gws.map(g => chipSort.header(g, "GW"+g, { className: "font-normal" }))}
                    </tr>
                  </thead>
                  <tbody>
                    {chipSort.order(Object.entries(plan.chips), ([c, rep], key) => key === "chip" ? CHIP_NAME[c] : rep.by_gw.find(x => x.gw === key)?.gain).map(([c, rep]) => (
                      <tr key={c} className="border-b border-line text-right last:border-0">
                        <td className="text-left text-chalk">{CHIP_NAME[c] ?? c}</td>
                        {plan.gws.map((g) => {
                          const cell = rep.by_gw.find((x) => x.gw === g);
                          const best = rep.best?.gw === g;
                          return (
                            <td key={g} className={best ? "font-semibold text-armband" : "text-chalk-2"}>
                              {cell ? `+${cell.gain.toFixed(1)}` : "–"}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-chalk-3">White: the best week for each chip in this window. A chip is often worth saving for a double gameweek later.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
