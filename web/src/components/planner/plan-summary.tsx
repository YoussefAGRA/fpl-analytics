import { ArrowRight } from "lucide-react";
import type { Person } from "@/components/planner/plan-view";
import type { PlanResult, PlanWeek } from "@/lib/types";

const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const LINE = { GKP: 0, DEF: 1, MID: 2, FWD: 3 } as const;

/** The answer first: what to do now in one sentence, then one line per gameweek. The team itself is drawn below (PlanView). */
export function PlanSummary({ plan, people }: { plan: PlanResult; people: Record<number, Person> }) {
  const name = (id: number) => people[id]?.name ?? `#${id}`;
  const line = (id: number) => LINE[people[id]?.pos ?? "FWD"];
  // a squad keeps its number of players per position, so each sale has its purchase
  const moves = (w: PlanWeek) => {
    const [out, into] = [w.out, w.in].map((ids) => ids.toSorted((a, b) => line(a) - line(b)));
    return out.map((id, i) => ({ out: id, in: into[i] }));
  };
  const rebuilt = (w: PlanWeek) => w.chip === "wildcard" || w.chip === "freehit" || w.in.length >= 11;
  const list = (ids: number[]) => new Intl.ListFormat("en-GB").format(ids.map(name));
  const now = plan.plan[0];
  if (!now) return null;
  const spent = plan.plan.reduce((n, w) => n + w.hits * 4, 0);

  return (
    <section className="rounded-lg bg-stand p-4 lg:p-6" aria-labelledby="plan-answer">
      <h3 id="plan-answer" className="text-base text-chalk-2">What to do before the GW{now.gw} deadline</h3>
      <p className="heading mt-2 max-w-[34ch] text-2xl text-pretty text-chalk lg:text-3xl">
        {rebuilt(now) ? "Take the new squad below. " : now.in.length ? `Sell ${list(now.out)}, buy ${list(now.in)}. ` : "Make no transfer. "}
        {now.chip && `Play your ${CHIP[now.chip] ?? now.chip}. `}
        Captain {name(now.captain)}.
      </p>

      <ol className="mt-5 border-t border-line" aria-label="The plan, gameweek by gameweek">
        {plan.plan.map((w) => (
          <li key={w.gw} className="grid grid-cols-[3rem_minmax(0,1fr)_4.75rem] items-start gap-x-3 border-b border-line py-3 text-base">
            <span className="font-semibold text-chalk">GW{w.gw}</span>
            <div className="grid min-w-0 gap-x-6 gap-y-1 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <div className="min-w-0">
                {w.chip && <p className="text-armband">{CHIP[w.chip] ?? w.chip}</p>}
                {rebuilt(w) ? (
                  <p className="text-chalk">New squad</p>
                ) : w.in.length ? (
                  <ul>
                    {moves(w).map((m) => (
                      <li key={m.out} className="flex flex-wrap items-center gap-x-2">
                        <span className="text-chalk-2">
                          <span className="sr-only">Sell </span>
                          {name(m.out)}
                        </span>
                        <span className="inline-flex items-center gap-x-2 font-semibold text-signal">
                          <ArrowRight className="size-4 text-chalk-3" aria-hidden />
                          <span className="sr-only">, buy </span>
                          {m.in != null && name(m.in)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-chalk-2">No transfer</p>
                )}
                {w.hits > 0 && <p className="text-sm text-flare">{w.hits} extra, costs {w.hits * 4} points</p>}
              </div>
              <p className="min-w-0 truncate text-sm text-chalk-2 sm:text-base">Captain {name(w.captain)}</p>
            </div>
            <span className="tab text-right text-chalk">
              {w.xp.toFixed(1)}<span className="text-chalk-3"> pts</span>
            </span>
          </li>
        ))}
      </ol>
      {plan.plan.length > 1 && (
        <p className="mt-3 text-sm text-pretty text-chalk-2">
          {plan.total_xp.toFixed(1)} projected points over {plan.plan.length} gameweeks{spent ? `, with ${spent} spent on extra transfers` : ", with no points spent on transfers"}.
          Only GW{now.gw} needs a decision now: injuries and form will change the rest, so plan again each week.
        </p>
      )}
    </section>
  );
}
