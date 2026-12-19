"use client";

import { useState, useSyncExternalStore } from "react";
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

const CHIP_NAME: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
/** the last FPL ID used on this device (shared by the planner and the "My team" page) */
export const ENTRY_KEY = "fpl-edge:entry";
const KEY = ENTRY_KEY;
const POS_ORDER = { GKP: 0, DEF: 1, MID: 2, FWD: 3 } as const;

function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="mb-1 text-micro text-chalk-3">{label}</div>
      <div role="radiogroup" aria-label={label} className="flex rounded-md bg-stand-2 p-1">
        {options.map((o) => (
          <button
            key={String(o.v)}
            role="radio"
            aria-checked={value === o.v}
            onClick={() => onChange(o.v)}
            className={cn("min-h-10 min-w-10 flex-1 rounded px-2 text-[0.82rem]", value === o.v ? "bg-armband font-semibold text-night" : "text-chalk-2 hover:text-chalk")}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

const noSubscribe = () => () => {};

/** The transfer planner for an imported squad. `preset`: a team already loaded by the page ("My team", lot 4): no
 *  ID form and no automatic plan; the plan runs when asked. */
export function MyTeam({ teams, riskReady, preset }: { teams: TeamLook; riskReady: boolean; preset?: Entry }) {
  // the last ID used on this device pre-fills the field (read after hydration, empty on the server)
  const saved = useSyncExternalStore(noSubscribe, () => window.localStorage.getItem(KEY) ?? "", () => "");
  const [typed, setId] = useState<string | null>(null);
  const id = typed ?? saved;
  const [entry, setEntry] = useState<Entry | null>(preset ?? null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState<"entry" | "plan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ft, setFt] = useState(preset?.ft ?? 1);
  const [bank, setBank] = useState(preset?.bank ?? 0);
  const [horizon, setHorizon] = useState(6);
  const [hits, setHits] = useState(2);
  const [chip, setChip] = useState("none");
  const [compare, setCompare] = useState(false);
  const [minBank, setMinBank] = useState(0);
  const [steady, setSteady] = useState(false);
  const [keep, setKeep] = useState<number[]>([]);
  const [toSell, setToSell] = useState<number[]>([]);
  const [exclude, setExclude] = useState<number[]>([]);
  const current: Opts = { ft, bank, horizon, hits, chip, compare, minBank, steady, keep, toSell, exclude };

  async function runPlan(e: Entry, opts: Opts) {
    setBusy("plan");
    setError(null);
    try {
      const r = await fetch("/api/optimize", {
        method: "POST",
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
      if (!r.ok) throw new Error(data.error ?? "The optimiser failed.");
      setPlan(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function load(ev?: React.FormEvent) {
    ev?.preventDefault();
    const clean = id.trim();
    if (!/^\d+$/.test(clean)) {
      setError("Enter the number from your FPL points page address, for example 1234567.");
      return;
    }
    setBusy("entry");
    setError(null);
    setPlan(null);
    try {
      const r = await fetch(`/api/entry/${clean}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      window.localStorage.setItem(KEY, clean);
      setEntry(data);
      setFt(data.ft);
      setBank(data.bank);
      setChip("none");
      setKeep([]);
      setToSell([]);
      setExclude([]);
      await runPlan(data, { ...current, ft: data.ft, bank: data.bank, chip: "none", keep: [], toSell: [], exclude: [] });
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  const chipOptions = [{ v: "none", l: "None" }, ...(entry?.chips_available ?? []).map((c) => ({ v: c, l: CHIP_NAME[c] ?? c }))];
  // tap a squad player: kept every week, then sold, then left to the plan
  const stateOf = (id: number) => (keep.includes(id) ? "keep" : toSell.includes(id) ? "sell" : null);
  function cycle(id: number) {
    const s = stateOf(id);
    setKeep((k) => (s === null ? [...k, id] : k.filter((x) => x !== id)));
    setToSell((t) => (s === "keep" ? [...t, id] : t.filter((x) => x !== id)));
  }
  function excludeAndPlan(id: number) {
    if (!entry || exclude.includes(id)) return;
    const next = [...exclude, id];
    setExclude(next);
    runPlan(entry, { ...current, exclude: next });
  }
  const people = plan?.people ?? {};
  const named = (id: number) => people[id]?.name ?? `#${id}`;
  const squadByLine = entry ? [...entry.squad].sort((a, b) => (POS_ORDER[people[a]?.pos ?? "FWD"] - POS_ORDER[people[b]?.pos ?? "FWD"]) || (people[b]?.price ?? 0) - (people[a]?.price ?? 0)) : [];

  return (
    <div className="space-y-4">
      {!preset && (
        <form onSubmit={load} className="flex flex-wrap items-end gap-2 rounded-lg bg-stand p-4">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-[0.85rem] text-chalk-2">Your FPL ID</span>
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              inputMode="numeric"
              autoComplete="off"
              placeholder="e.g. 1234567"
              className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none"
            />
          </label>
          <button type="submit" disabled={busy !== null} className="min-h-11 rounded-md bg-armband px-5 font-semibold text-night disabled:opacity-60">
            {busy === "entry" ? "Loading team" : "Load my team"}
          </button>
          <p className="w-full text-micro text-chalk-3">
            Find it in the address of your Points page: fantasy.premierleague.com/entry/<strong className="text-chalk-2">1234567</strong>/event/14. Only public
            team data is read; nothing is stored.
          </p>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
          {error}
        </p>
      )}

      {entry && (
        <div className="rounded-lg bg-stand p-4">
          {preset ? (
            <p className="text-[0.85rem] text-chalk-2">
              Settings for the plan, from gameweek {entry.gw}. Free transfers and bank come from your FPL history; change them if they are wrong.
            </p>
          ) : (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="heading text-[1.6rem]">{entry.team}</h3>
                <p className="text-[0.82rem] text-chalk-2">
                  {entry.manager}, planning from gameweek {entry.gw}
                </p>
              </div>
              {entry.unknown.length > 0 && <p className="text-[0.8rem] text-armband">{entry.unknown.length} player(s) could not be matched.</p>}
            </div>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_0.8fr_1fr]">
            <Segmented label="Free transfers (estimated)" value={ft} options={[0, 1, 2, 3, 4, 5].map((v) => ({ v, l: String(v) }))} onChange={setFt} />
            <div>
              <div className="mb-1 text-micro text-chalk-3">In the bank (£m)</div>
              <input
                type="number"
                step={0.1}
                min={0}
                value={bank}
                onChange={(e) => setBank(Number(e.target.value))}
                className="min-h-12 w-full rounded-md bg-stand-2 px-3 tab text-chalk focus:outline-none focus:ring-2 focus:ring-armband"
              />
            </div>
            <Segmented label="Gameweeks ahead" value={horizon} options={[{ v: 3, l: "3" }, { v: 6, l: "6" }]} onChange={setHorizon} />
            <Segmented label="Hits allowed in the plan" value={hits} options={[{ v: 0, l: "None" }, { v: 1, l: "1" }, { v: 2, l: "2" }, { v: 4, l: "4" }]} onChange={setHits} />
          </div>
          <div className={cn("mt-3 grid gap-3", riskReady && "sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]")}>
            <div>
              <div className="mb-1 text-micro text-chalk-3">Keep in the bank at the end (£m)</div>
              <input
                type="number"
                step={0.5}
                min={0}
                value={minBank}
                onChange={(e) => setMinBank(Math.max(0, Number(e.target.value)))}
                aria-describedby="min-bank-note"
                className="min-h-12 w-full rounded-md bg-stand-2 px-3 tab text-chalk focus:outline-none focus:ring-2 focus:ring-armband"
              />
              <p id="min-bank-note" className="mt-1 text-micro text-chalk-3">
                Money saved for a move after GW{entry.gw + horizon - 1}.
              </p>
            </div>
            {riskReady && (
              <div className="sm:pt-5">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.85rem] text-chalk-2">
                  <input type="checkbox" checked={steady} onChange={(e) => setSteady(e.target.checked)} aria-describedby="steady-note" className="size-4 accent-armband" />
                  Prefer steady scorers
                </label>
                <p id="steady-note" className="text-micro text-chalk-3">
                  Picks players whose points vary less from week to week. It costs about 1% of expected points; the points shown stay expected points.
                </p>
              </div>
            )}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Segmented label={`Chip in gameweek ${entry.gw}`} value={chip} options={chipOptions} onChange={setChip} />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.85rem] text-chalk-2">
              <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="size-4 accent-armband" />
              Plan my chips (about 30 s)
            </label>
          </div>
          {plan && (
            <div className="mt-4 border-t border-line pt-3">
              <div className="text-micro text-chalk-3">Your players</div>
              <p className="mt-0.5 text-[0.8rem] text-chalk-2">Tap a player to keep him every week, again to sell him now, a third time to leave him to the plan.</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {squadByLine.map((id) => {
                  const s = stateOf(id);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => cycle(id)}
                        aria-label={`${named(id)}: ${s === "keep" ? "kept every week" : s === "sell" ? "sold now" : "left to the plan"}`}
                        className={cn(
                          "flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-[0.82rem]",
                          s === "keep" ? "border-armband bg-armband/15 text-chalk" : s === "sell" ? "border-flare bg-flare/15 text-chalk" : "border-line text-chalk-2 hover:text-chalk",
                        )}
                      >
                        <span className="text-micro text-chalk-3">{people[id]?.pos ?? ""}</span>
                        <span className="max-w-[8rem] truncate">{named(id)}</span>
                        {s && <span className={cn("rounded-sm px-1 text-[0.65rem] font-bold text-night", s === "keep" ? "bg-armband" : "bg-flare")}>{s === "keep" ? "KEEP" : "SELL"}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {exclude.length > 0 && (
                <div className="mt-3">
                  <div className="text-micro text-chalk-3">Never buy</div>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {exclude.map((id) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setExclude((x) => x.filter((i) => i !== id))}
                          aria-label={`Allow ${named(id)} again`}
                          className="flex min-h-11 items-center gap-1.5 rounded-md border border-line px-2.5 text-[0.82rem] text-chalk-2 hover:text-chalk"
                        >
                          <span className="max-w-[8rem] truncate line-through decoration-flare">{named(id)}</span>
                          <span aria-hidden className="text-chalk-3">×</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <button
            onClick={() => runPlan(entry, current)}
            disabled={busy !== null}
            className="mt-4 min-h-11 w-full rounded-md border border-armband px-5 font-semibold text-armband hover:bg-armband/10 disabled:opacity-60 sm:w-auto"
          >
            {busy === "plan" ? "Planning" : "Plan transfers"}
          </button>
        </div>
      )}

      {busy === "plan" && (
        <div className="rounded-lg bg-stand p-4" aria-live="polite">
          <p className="text-[0.9rem] text-chalk">
            {compare && chip === "none" && (entry?.chips_left?.length ?? 0) > 0
              ? "Searching every legal squad for the best transfers, then the best weeks for your chips. This can take half a minute."
              : "Searching every legal squad for the best transfers. This takes a few seconds."}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stand-2">
            <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-armband" />
          </div>
        </div>
      )}

      {plan && busy !== "plan" && (
        <div className="space-y-4">
          {plan.note && <p className="text-[0.85rem] text-armband">{plan.note}</p>}
          {plan.status !== "optimal" && (
            <p className="text-[0.8rem] text-chalk-3">
              {plan.proven_gap != null
                ? `Best plan found within the time limit: no plan can beat it by more than ${(plan.proven_gap * 100).toFixed(1)}%. A shorter horizon solves faster.`
                : "Best plan found within the time limit: the solver stopped before proving it optimal, so a slightly better plan may exist. A shorter horizon solves faster."}
            </p>
          )}
          <PlanView plan={plan} people={plan.people} teams={teams} gws={plan.gws} onExclude={busy === null ? excludeAndPlan : undefined} />
          {plan.chip_plan && <ChipPlan data={plan.chip_plan} people={plan.people} teams={teams} gws={plan.gws} />}
          {!plan.chip_plan && !plan.chips && (entry?.chips_left ?? []).some((c) => c.start <= plan.gws[plan.gws.length - 1]) && (
            <p className="rounded-lg bg-stand p-4 text-[0.85rem] text-chalk-2">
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
              <h3 className="text-[0.95rem] text-chalk">When to play your chips</h3>
              <p className="mt-1 text-[0.82rem] text-chalk-2">Extra projected points over the plan above, if played in each gameweek.</p>
              <div className="scroll-x mt-3">
                <table className="w-full min-w-[28rem] text-[0.84rem] tab">
                  <thead className="text-micro text-chalk-3">
                    <tr className="border-b border-line text-right">
                      <th className="py-1.5 text-left font-normal">Chip</th>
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
                        <td className="py-2 text-left text-chalk">{CHIP_NAME[c] ?? c}</td>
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
              <p className="mt-2 text-micro text-chalk-3">Amber: the best week for each chip in this window. A chip is often worth saving for a double gameweek later.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
