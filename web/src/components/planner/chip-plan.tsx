"use client";

import { useSort } from "@/components/sort";

import { useState } from "react";
import { PlanView, type Person, type TeamLook } from "@/components/planner/plan-view";
import type { ChipName, ChipPlan as ChipPlanData } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAME: Record<ChipName, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`;

/** "Wildcard GW17, Bench Boost GW18" from {wildcard: [17], bboost: [18]}, in gameweek order */
function schedule(chips: Partial<Record<ChipName, number[]>>): string {
  const rows = Object.entries(chips).flatMap(([c, gws]) => (gws ?? []).map((g) => ({ c: c as ChipName, g })));
  return rows
    .toSorted((a, b) => a.g - b.g)
    .map((r) => `${NAME[r.c]} GW${r.g}`)
    .join(", ");
}

/** Which chips to play in the planning window, and when: the recommended schedule, its gain over playing no chip,
 *  the quick gain of each chip in each week, and the runner-up schedules. */
export function ChipPlan({ data, people, teams, gws }: { data: ChipPlanData; people: Record<number, Person>; teams: TeamLook; gws: number[] }) {
  const chipSort = useSort<"chip" | number>();
  const [show, setShow] = useState(false);
  const rec = data.recommended;
  const expiring = data.instances.filter((i) => i.expiring);
  const cutoff = expiring.length ? Math.max(...expiring.map((i) => i.stop)) : null;
  const lost = data.instances.filter((i) => i.lost);
  const waits = data.instances.filter((i) => !i.expiring);
  const couldWait = waits.filter((i) => i.recommended !== null);

  return (
    <div className="rounded-lg bg-stand p-4">
      <h3 className="text-lg font-semibold text-chalk">Chip plan</h3>
      {rec ? (
        <p className="mt-1 text-base text-chalk">
          Play <strong className="font-semibold text-armband">{schedule(rec.chips)}</strong>: {signed(rec.gain)} points over these {gws.length} gameweeks, against
          playing no chip.
        </p>
      ) : (
        <p className="mt-1 text-base text-chalk">No chip to play in this window: the chips you have left can wait for a double or blank gameweek.</p>
      )}
      {couldWait.length > 0 && (
        <p className="mt-1 text-sm text-chalk-2">
          {couldWait.map((i) => NAME[i.name]).join(" and ")} could also wait: {couldWait.length > 1 ? "their window runs" : "its window runs"} to GW
          {Math.max(...couldWait.map((i) => i.stop))}, and a bigger double or blank gameweek may come later.
        </p>
      )}
      {cutoff && (
        <p className="mt-1 text-sm text-chalk-2">
          {data.instances.some((i) => i.start > cutoff)
            ? `First-half chips must be played by the GW${cutoff} deadline, or they are lost; the second set opens in GW${cutoff + 1}.`
            : `Chips not played by the GW${cutoff} deadline are lost.`}
          {lost.length > 0 && ` One chip a week leaves no room for ${lost.map((i) => NAME[i.name]).join(" and ")}: ${lost.length > 1 ? "they are" : "it is"} lost.`}
        </p>
      )}

      <div className="scroll-x relative mt-3">
        <table className="data [--edge:0px] w-full min-w-[30rem] text-sm tab">
          <caption className="sr-only">Expected extra points of each chip in each gameweek, against the plan without chips</caption>
          <thead className="text-xs text-chalk-3">
            <tr className="border-b border-line text-right">
              {chipSort.header("chip", "Chip", { ascending: true, className: "text-left font-normal" })}
              {gws.map(g => chipSort.header(g, "GW"+g, { className: "font-normal" }))}
            </tr>
          </thead>
          <tbody>
            {chipSort.order(data.instances, (ins, key) => key === "chip" ? NAME[ins.name] : ins.gains.find(x => x.gw === key)?.gain).map((ins) => (
              <tr key={`${ins.name}-${ins.start}`} className="border-b border-line text-right last:border-0">
                <td className="text-left">
                  <span className="text-chalk">{NAME[ins.name]}</span>
                  <span className={cn("block text-xs", ins.expiring ? "text-flare" : "text-chalk-3")}>
                    {ins.expiring ? `until GW${ins.stop}` : `GW${ins.start}–${ins.stop}`}
                  </span>
                </td>
                {gws.map((g) => {
                  const cell = ins.gains.find((x) => x.gw === g);
                  const best = ins.recommended === g;
                  return (
                    <td key={g} className={best ? "font-semibold text-armband" : "text-chalk-2"}>
                      {!ins.weeks.includes(g) ? <span className="text-chalk-3">·</span> : cell ? signed(cell.gain) : "–"}
                      {best && <span className="sr-only"> (recommended)</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-chalk-3">
        Extra points expected from playing that chip that week; for a Wildcard, over all these weeks. White: the week to play it. A dot: the chip is
        not open that week. A dash: not worked out, because this Wildcard can wait.
        {waits.length > 0 && " Chips that can wait are only advised for a double or blank gameweek, where they usually pay more."}
      </p>

      {data.alternatives.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="text-xs text-chalk-3">Also solved in full</div>
          <ul className="mt-1 space-y-1 text-sm">
            {data.alternatives.map((a) => (
              <li key={schedule(a.chips)} className="flex justify-between gap-3">
                <span className="text-chalk-2">{schedule(a.chips)}</span>
                <span className="tab text-chalk-2">{signed(a.gain)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rec?.plan.plan?.length ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-expanded={show}
            className="btn-2"
          >
            {show ? "Hide the plan with these chips" : "Show the plan with these chips"}
          </button>
          {show && (
            <div className="mt-3 animate-in fade-in-0 slide-in-from-top-1 duration-200 ease-swift">
              <PlanView plan={rec.plan} people={people} teams={teams} gws={gws} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
