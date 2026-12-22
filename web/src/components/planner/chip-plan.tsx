"use client";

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
  const [show, setShow] = useState(false);
  const rec = data.recommended;
  const expiring = data.instances.filter((i) => i.expiring);
  const cutoff = expiring.length ? Math.max(...expiring.map((i) => i.stop)) : null;
  const lost = data.instances.filter((i) => i.lost);
  const waits = data.instances.filter((i) => !i.expiring);
  const couldWait = waits.filter((i) => i.recommended !== null);

  return (
    <div className="rounded-lg bg-stand p-4">
      <h3 className="text-[0.95rem] text-chalk">Chip plan</h3>
      {rec ? (
        <p className="mt-1 text-[0.9rem] text-chalk">
          Play <strong className="font-semibold text-armband">{schedule(rec.chips)}</strong>: {signed(rec.gain)} points over these {gws.length} gameweeks, against
          playing no chip.
        </p>
      ) : (
        <p className="mt-1 text-[0.9rem] text-chalk">No chip to play in this window: the chips you have left can wait for a double or blank gameweek.</p>
      )}
      {couldWait.length > 0 && (
        <p className="mt-1 text-[0.82rem] text-chalk-2">
          {couldWait.map((i) => NAME[i.name]).join(" and ")} could also wait: {couldWait.length > 1 ? "their window runs" : "its window runs"} to GW
          {Math.max(...couldWait.map((i) => i.stop))}, and a bigger double or blank gameweek may come later.
        </p>
      )}
      {cutoff && (
        <p className="mt-1 text-[0.82rem] text-chalk-2">
          {data.instances.some((i) => i.start > cutoff)
            ? `First-half chips must be played by the GW${cutoff} deadline, or they are lost; the second set opens in GW${cutoff + 1}.`
            : `Chips not played by the GW${cutoff} deadline are lost.`}
          {lost.length > 0 && ` One chip a week leaves no room for ${lost.map((i) => NAME[i.name]).join(" and ")}: ${lost.length > 1 ? "they are" : "it is"} lost.`}
        </p>
      )}

      <div className="scroll-x relative mt-3">
        <table className="data [--edge:0px] w-full min-w-[30rem] text-[0.84rem] tab">
          <caption className="sr-only">Expected extra points of each chip in each gameweek, against the plan without chips</caption>
          <thead className="text-micro text-chalk-3">
            <tr className="border-b border-line text-right">
              <th className="text-left font-normal">Chip</th>
              {gws.map((g) => (
                <th key={g} className="font-normal">
                  GW{g}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.instances.map((ins) => (
              <tr key={`${ins.name}-${ins.start}`} className="border-b border-line text-right last:border-0">
                <td className="text-left">
                  <span className="text-chalk">{NAME[ins.name]}</span>
                  <span className={cn("block text-micro", ins.expiring ? "text-flare" : "text-chalk-3")}>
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
      <p className="mt-2 text-micro text-chalk-3">
        Each cell: extra expected points of that chip in that week alone, against the plan without chips (a Wildcard: over the whole window). Amber: the
        recommended week, chosen by solving the full plan with the chips in place. A dot: outside the chip&apos;s window. A dash: not
        estimated (a Wildcard that can wait).
        {waits.length > 0 && " Chips that can wait are only placed on a double or a blank gameweek: their value later is beyond the six-week projections."}
      </p>

      {data.alternatives.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="text-micro text-chalk-3">Also solved in full</div>
          <ul className="mt-1 space-y-1 text-[0.84rem]">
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
            className="min-h-11 rounded-md border border-armband px-4 text-[0.88rem] font-semibold text-armband hover:bg-armband/10"
          >
            {show ? "Hide the plan with these chips" : "Show the plan with these chips"}
          </button>
          {show && (
            <div className="mt-3 animate-in fade-in-0 slide-in-from-top-1 duration-200">
              <PlanView plan={rec.plan} people={people} teams={teams} gws={gws} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
