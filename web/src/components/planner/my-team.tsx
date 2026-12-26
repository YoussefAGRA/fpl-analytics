"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { ChipPlan } from "@/components/planner/chip-plan";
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

function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="mb-1 text-xs text-chalk-3">{label}</div>
      <div role="radiogroup" aria-label={label} className="seg bg-stand-2">
        {options.map((o) => (
          <button
            key={String(o.v)}
            role="radio"
            aria-checked={value === o.v}
            onClick={() => onChange(o.v)}
            className="flex-1 px-2 text-sm"
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The transfer planner for an imported squad. `preset`: a team already loaded by the page ("My team", lot 4): no
 *  ID form and no automatic plan; the plan runs when asked. */
export function MyTeam({ teams, riskReady, preset }: { teams: TeamLook; riskReady: boolean; preset?: Entry }) {
  const saved = useEntry();
  const minBankId = useId();
  const [entry, setEntry] = useState<Entry | null>(preset ?? null);
  const [plan, setPlan] = useState<Plan | null>(null);
  // Keep the player controls usable while the recommendations are hidden or a retry fails.
  const [people, setPeople] = useState<Plan["people"] | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState<"entry" | "plan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(() => settingsFor(preset));
  const { ft, bank, horizon, hits, chip, compare, minBank, steady, keep, toSell, exclude } = current;
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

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
          compare_chips: opts.compare,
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
      setEntry(data);
      setCurrent((prev) => settingsFor(data, prev));
      return data;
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
    if (e) void runPlan(e, settingsFor(e, current));
    return e != null;
  }

  // the team saved on this device loads by itself; its plan, slower, runs when asked
  useEffect(() => {
    if (preset || !saved || loaded.current === saved) return;
    const t = window.setTimeout(() => void load(saved), 0);
    return () => window.clearTimeout(t);
  }, [preset, saved, load]);

  const chipOptions = [{ v: "none", l: "None" }, ...(entry?.chips_available ?? []).map((c) => ({ v: c, l: CHIP_NAME[c] ?? c }))];
  // tap a squad player: kept every week, then sold, then left to the plan
  const stateOf = (id: number) => (keep.includes(id) ? "keep" : toSell.includes(id) ? "sell" : null);
  function cycle(id: number) {
    const s = stateOf(id);
    change({
      keep: s === null ? [...keep, id] : keep.filter((x) => x !== id),
      toSell: s === "keep" ? [...toSell, id] : toSell.filter((x) => x !== id),
    });
  }
  function excludeAndPlan(id: number) {
    if (!entry || exclude.includes(id)) return;
    const next = { ...current, exclude: [...exclude, id] };
    setCurrent(next);
    void runPlan(entry, next);
  }
  const named = (id: number) => people?.[id]?.name ?? `#${id}`;
  const squadByLine = entry && people ? [...entry.squad].sort((a, b) => (POS_ORDER[people[a]?.pos ?? "FWD"] - POS_ORDER[people[b]?.pos ?? "FWD"]) || (people[b]?.price ?? 0) - (people[a]?.price ?? 0)) : [];

  return (
    <div className="space-y-4">
      {!preset && <EntryBar onSubmit={follow} busy={busy !== null} label="Load my team" onReload={() => saved && void load(saved)} />}

      {error && (
        <p role="alert" className="rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {/* the room the settings will take, so that the drafts below do not jump when the saved team arrives */}
      {!entry && !error && saved !== "" && <div className="min-h-[51rem] rounded-lg bg-stand/50 sm:min-h-[38rem] lg:min-h-[25.5rem]" aria-hidden />}

      {entry && busy !== "entry" && (
        <div className="rounded-lg bg-stand p-4">
          {preset ? (
            <p className="text-base text-chalk-2">
              Settings for the plan, from gameweek {entry.gw}. Free transfers and bank come from your FPL history; change them if they are wrong.
            </p>
          ) : (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="heading text-2xl">{entry.team}</h3>
                <p className="text-sm text-chalk-2">
                  {entry.manager}, planning from gameweek {entry.gw}
                </p>
              </div>
              {entry.unknown.length > 0 && <p className="text-sm text-chalk">{entry.unknown.length} player(s) could not be matched.</p>}
            </div>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_0.8fr_1fr]">
            <Segmented label="Free transfers (estimated)" value={ft} options={[0, 1, 2, 3, 4, 5].map((v) => ({ v, l: String(v) }))} onChange={(ft) => change({ ft })} />
            <label className="block">
              <span className="mb-1 block text-xs text-chalk-3">In the bank (£m)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                value={bank}
                onChange={(e) => change({ bank: Number(e.target.value) })}
                className="min-h-11 w-full rounded-md bg-stand-2 px-3 tab text-chalk focus:outline-none focus:ring-2 focus:ring-armband"
              />
            </label>
            <Segmented label="Gameweeks ahead" value={horizon} options={[{ v: 3, l: "3" }, { v: 6, l: "6" }]} onChange={(horizon) => change({ horizon })} />
            <Segmented label="Hits allowed in the plan" value={hits} options={[{ v: 0, l: "None" }, { v: 1, l: "1" }, { v: 2, l: "2" }, { v: 4, l: "4" }]} onChange={(hits) => change({ hits })} />
          </div>
          <div className={cn("mt-3 grid gap-3", riskReady && "sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]")}>
            <div>
              <label htmlFor={minBankId} className="mb-1 block text-xs text-chalk-3">
                Keep in the bank at the end (£m)
              </label>
              <input
                id={minBankId}
                type="number"
                step={0.5}
                min={0}
                value={minBank}
                onChange={(e) => change({ minBank: Math.max(0, Number(e.target.value)) })}
                aria-describedby="min-bank-note"
                className="min-h-11 w-full rounded-md bg-stand-2 px-3 tab text-chalk focus:outline-none focus:ring-2 focus:ring-armband"
              />
              <p id="min-bank-note" className="mt-1 text-xs text-chalk-3">
                Money saved for a move after GW{entry.gw + horizon - 1}
              </p>
            </div>
            {riskReady && (
              <div className="sm:pt-5">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base text-chalk-2">
                  <input type="checkbox" checked={steady} onChange={(e) => change({ steady: e.target.checked })} aria-describedby="steady-note" className="size-4 accent-chalk" />
                  Prefer steady scorers
                </label>
                <p id="steady-note" className="text-xs text-chalk-3">
                  Picks players whose points vary less from week to week. It costs about 1% of expected points; the points shown stay expected points.
                </p>
              </div>
            )}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Segmented label={`Chip in gameweek ${entry.gw}`} value={chip} options={chipOptions} onChange={(chip) => change({ chip })} />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base text-chalk-2">
              <input type="checkbox" checked={compare} onChange={(e) => change({ compare: e.target.checked })} className="size-4 accent-chalk" />
              Plan my chips (about 30 s)
            </label>
          </div>
          {people && (
            <div className="mt-4 border-t border-line pt-3">
              <div className="text-xs text-chalk-3">Your players</div>
              <p className="mt-1 text-sm text-chalk-2">Tap a player to keep him every week, again to sell him now, a third time to leave him to the plan.</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {squadByLine.map((id) => {
                  const s = stateOf(id);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => cycle(id)}
                        aria-label={`${named(id)}: ${s === "keep" ? "kept every week" : s === "sell" ? "sold now" : "left to the plan"}`}
                        className={cn(
                          "flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm",
                          s === "keep" ? "border-chalk bg-stand-2 text-chalk" : s === "sell" ? "border-flare bg-flare/15 text-chalk" : "border-transparent bg-stand-2 text-chalk-2 hover:text-chalk",
                        )}
                      >
                        <span className="text-xs text-chalk-3">{people[id]?.pos ?? ""}</span>
                        <span className="max-w-[8rem] truncate">{named(id)}</span>
                        {s && <span className={cn("rounded-sm px-1 text-xs font-bold text-night", s === "keep" ? "bg-chalk" : "bg-flare")}>{s === "keep" ? "Keep" : "Sell"}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {exclude.length > 0 && (
                <div className="mt-3">
                  <div className="text-xs text-chalk-3">Never buy</div>
                  <ul className="mt-1 flex flex-wrap gap-2">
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
            </div>
          )}
          {changed && (
            <p role="status" className="mt-4 text-sm text-chalk-2">
              Settings changed. Select Plan transfers to update your recommendations.
            </p>
          )}
          <button
            onClick={() => runPlan(entry, current)}
            disabled={busy !== null}
            className="btn mt-4 w-full disabled:opacity-60 sm:w-auto"
          >
            {busy === "plan" ? "Planning" : "Plan transfers"}
          </button>
        </div>
      )}

      {busy === "plan" && (
        <div className="rounded-lg bg-stand p-4" aria-live="polite">
          <p className="text-base text-chalk">
            {compare && chip === "none" && (entry?.chips_left?.length ?? 0) > 0
              ? "Searching every legal squad for the best transfers, then the best weeks for your chips. This can take half a minute."
              : "Searching every legal squad for the best transfers. This takes a few seconds."}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stand-2">
            <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-chalk-2" />
          </div>
        </div>
      )}

      {plan && (
        <div className="space-y-4">
          {plan.note && <p className="text-base text-chalk">{plan.note}</p>}
          {plan.status !== "optimal" && (
            <p className="text-sm text-chalk-3">
              {plan.proven_gap != null
                ? `Best plan found within the time limit: no plan can beat it by more than ${(plan.proven_gap * 100).toFixed(1)}%. A shorter horizon solves faster.`
                : "Best plan found within the time limit: the solver stopped before proving it optimal, so a slightly better plan may exist. A shorter horizon solves faster."}
            </p>
          )}
          <PlanView plan={plan} people={plan.people} teams={teams} gws={plan.gws} onExclude={busy === null ? excludeAndPlan : undefined} />
          {plan.chip_plan && <ChipPlan data={plan.chip_plan} people={plan.people} teams={teams} gws={plan.gws} />}
          {!plan.chip_plan && !plan.chips && (entry?.chips_left ?? []).some((c) => c.start <= plan.gws[plan.gws.length - 1]) && (
            <p className="rounded-lg bg-stand p-4 text-base text-chalk-2">
              {(() => {
                const last = plan.gws[plan.gws.length - 1];
                const soon = (entry?.chips_left ?? []).filter((c) => c.stop <= last);
                const names = [...new Set(soon.map((c) => CHIP_NAME[c.name] ?? c.name))].join(", ");
                return soon.length
                  ? `${names} expire${soon.length > 1 ? "" : "s"} after GW${Math.max(...soon.map((c) => c.stop))}, inside this plan. `
                  : "You have chips left to play. ";
              })()}
              Tick “Plan my chips” to find the best week for each.
            </p>
          )}
          {!plan.chip_plan && plan.chips && Object.keys(plan.chips).length > 0 && (
            <div className="rounded-lg bg-stand p-4">
              <h3 className="text-lg font-semibold text-chalk">When to play your chips</h3>
              <p className="mt-1 text-sm text-chalk-2">Extra projected points over the plan above, if played in each gameweek</p>
              <div className="scroll-x mt-3">
                <table className="data [--edge:0px] w-full min-w-[28rem] text-sm tab">
                  <thead className="text-xs text-chalk-3">
                    <tr className="border-b border-line text-right">
                      <th className="text-left font-normal">Chip</th>
                      {plan.gws.map((g) => (
                        <th key={g} className="font-normal">
                          GW{g}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(plan.chips).map(([c, rep]) => (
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
