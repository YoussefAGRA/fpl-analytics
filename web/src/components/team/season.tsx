"use client";

import { useSort } from "@/components/sort";

import { ChevronDown } from "lucide-react";
import { Section, Stat } from "@/components/bits";
import { SeriesChart } from "@/components/charts/series";
import type { EntryHistoryRow } from "@/lib/types";

const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain", manager: "Assistant Manager" };
const full = (v: number) => Math.round(v).toLocaleString("en-GB");
const compact = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)));
const money = (v: number) => `£${v.toFixed(1)}m`;
const NICE_RANKS = [1, 10, 100, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7];

/** round rank ticks around the data (a log axis): the last nice value at or above the best rank to the first at or below the worst */
function rankTicks(ranks: number[]) {
  const lo = Math.min(...ranks);
  const hi = Math.max(...ranks);
  const from = [...NICE_RANKS].reverse().find((v) => v <= lo) ?? NICE_RANKS[0];
  const to = NICE_RANKS.find((v) => v >= hi) ?? NICE_RANKS[NICE_RANKS.length - 1];
  return NICE_RANKS.filter((v) => v >= from && v <= to);
}

/** whole-million ticks, every £1m (every £2m past a £6m range) */
function valueTicks(values: number[]) {
  const lo = Math.floor(Math.min(...values));
  const hi = Math.ceil(Math.max(...values));
  const step = hi - lo > 6 ? 2 : 1;
  const out: number[] = [];
  for (let v = lo; v < hi + step; v += step) out.push(v);
  return out;
}

/** The season so far, from the FPL website: rank and team value after each gameweek, and every gameweek in a table. */
export function Season({ history, live }: { history: EntryHistoryRow[]; live: number | null }) {
  const sort = useSort<keyof EntryHistoryRow>("gw");
  const ranked = history.filter((h) => h.rank != null && h.rank > 0);
  // a gameweek still being played counts in the totals but not in the best or the average
  const done = history.filter((h) => h.gw !== live);
  const best = done.length ? done.reduce((a, b) => (b.points > a.points ? b : a)) : null;
  const avg = done.length ? done.reduce((s, h) => s + h.points, 0) / done.length : null;
  const bench = history.reduce((s, h) => s + h.bench, 0);
  const hits = history.reduce((s, h) => s + h.cost, 0);

  return (
    <Section title="Your season" sub="From the FPL website, after each gameweek" className="mt-10" id="season">
      <div className="grid grid-cols-2 gap-4 rounded-lg bg-stand p-4 sm:grid-cols-4">
        <Stat label="Best gameweek" value={best?.points ?? "–"} sub={best ? `GW${best.gw}` : undefined} />
        <Stat label="Average gameweek" value={avg == null ? "–" : avg.toFixed(1)} sub={live != null && done.length < history.length ? `GW${live} not counted yet` : undefined} />
        <Stat label="Points left on the bench" value={bench} />
        <Stat label="Points spent on hits" value={hits} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {ranked.length > 1 && (
          <div className="min-w-0 rounded-lg bg-stand p-4">
            <h3 className="text-lg font-semibold text-chalk">Overall rank</h3>
            <p className="mb-2 text-xs text-chalk-3">Higher is better. The scale is logarithmic: each step up is a bigger jump in rank.</p>
            <SeriesChart
              data={ranked.map((h) => ({ gw: h.gw, rank: h.rank }))}
              x="gw"
              xLabel="gw"
              xTick="gw"
              series={[{ key: "rank", label: "Overall rank", color: "#ffffff" }]}
              reversed
              log
              format={full}
              tickFormat={compact}
              yTicks={rankTicks(ranked.map((h) => h.rank as number))}
              yPad={12}
              height={220}
              label="Overall rank after each gameweek"
            />
          </div>
        )}
        {history.length > 1 && (
          <div className="min-w-0 rounded-lg bg-stand p-4">
            <h3 className="text-lg font-semibold text-chalk">Team value</h3>
            <p className="mb-2 text-xs text-chalk-3">Players at their market price plus the bank</p>
            <SeriesChart
              data={history.map((h) => ({ gw: h.gw, value: h.value }))}
              x="gw"
              xLabel="gw"
              xTick="gw"
              series={[{ key: "value", label: "Team value", color: "#ffffff" }]}
              format={money}
              tickFormat={(v) => `£${v}m`}
              yTicks={valueTicks(history.map((h) => h.value))}
              yPad={14}
              height={220}
              label="Team value after each gameweek"
            />
          </div>
        )}
      </div>
      <details className="group mt-4 rounded-lg bg-stand">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-base text-chalk [&::-webkit-details-marker]:hidden">
          Every gameweek
          <ChevronDown className="size-4 shrink-0 text-chalk-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="scroll-x relative">
          <table className="data w-full min-w-[40rem] text-sm tab">
            <thead className="text-xs text-chalk-3">
              <tr className="border-y border-line text-right">
                {sort.header("gw", "GW", { className: "text-left font-normal" })}
                {sort.header("points", "Points", { className: "font-normal" })}
                {sort.header("bench", "On bench", { className: "font-normal" })}
                {sort.header("transfers", "Transfers", { className: "font-normal" })}
                {sort.header("cost", "Hits", { className: "font-normal" })}
                {sort.header("gw_rank", "GW rank", { ascending: true, className: "font-normal" })}
                {sort.header("rank", "Overall rank", { ascending: true, className: "font-normal" })}
                {sort.header("value", "Value", { className: "font-normal" })}
                {sort.header("bank", "Bank", { className: "font-normal" })}
                {sort.header("chip", "Chip", { ascending: true, className: "text-left font-normal" })}
              </tr>
            </thead>
            <tbody>
              {sort.order(history.toReversed(), (h,key) => key === "chip" && h.chip ? CHIP[h.chip] ?? h.chip : h[key]).map((h) => (
                <tr key={h.gw} className="border-b border-line text-right last:border-0">
                  <th scope="row" className="text-left font-normal text-chalk-2">
                    {h.gw}
                    {h.gw === live && <span className="ml-1 text-xs text-signal">live</span>}
                  </th>
                  <td className="text-chalk">{h.points}</td>
                  <td className="text-chalk-2">{h.bench}</td>
                  <td className="text-chalk-2">{h.transfers}</td>
                  <td className="text-chalk-2">{h.cost ? `−${h.cost}` : ""}</td>
                  <td className="text-chalk-2">{h.gw_rank == null ? "–" : full(h.gw_rank)}</td>
                  <td className="text-chalk">{h.rank == null ? "–" : full(h.rank)}</td>
                  <td className="text-chalk-2">{money(h.value)}</td>
                  <td className="text-chalk-2">{money(h.bank)}</td>
                  <td className="text-left text-chalk-2">{h.chip ? (CHIP[h.chip] ?? h.chip) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Section>
  );
}
