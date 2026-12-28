"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Pitch, type PitchPlayer } from "@/components/planner/pitch";
import type { PlanResult } from "@/lib/types";

export type Person = { name: string; team: number; pos: PitchPlayer["pos"]; price: number; photo: string | null; xp: number[] };
export type TeamLook = Record<number, { short: string; kit: string; glow: string }>;

const CHIP: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

export function PlanView({
  plan,
  people,
  teams,
  gws,
  showTransfers = true,
  fromScratch = false,
  onExclude,
}: {
  plan: PlanResult;
  people: Record<number, Person>;
  teams: TeamLook;
  gws: number[];
  showTransfers?: boolean;
  /** the first week is a squad built from nothing (Wildcard draft) */
  fromScratch?: boolean;
  /** offer to exclude a player the plan buys, and plan again */
  onExclude?: (id: number) => void;
}) {
  const [k, setK] = useState(0);
  const week = plan.plan[k];
  if (!week) return null;
  const gi = gws.indexOf(week.gw);
  const toPitch = (id: number): PitchPlayer | null => {
    const p = people[id];
    if (!p) return null;
    const t = teams[p.team];
    return { id, name: p.name, team: t?.short ?? "", kit: t?.kit ?? "#a3a3ad", glow: t?.glow ?? "#8e8e98", photo: p.photo, pos: p.pos, price: p.price, xp: p.xp[gi] ?? 0 };
  };
  const xi = week.xi.map(toPitch).filter(Boolean) as PitchPlayer[];
  const bench = week.bench.map(toPitch).filter(Boolean) as PitchPlayer[];
  const name = (id: number) => people[id]?.name ?? `#${id}`;
  // a squad built from scratch (Wildcard draft) lists all fifteen as "in": show it as a new squad instead
  const isNew = (i: number, w: (typeof plan.plan)[number]) => (fromScratch && i === 0) || (w.in.length >= 11 && w.out.length === 0);
  const rebuilt = isNew(k, week);
  const moves = showTransfers && !rebuilt;

  return (
    <div className="space-y-3">
      {plan.plan.length > 1 && (
        <div role="tablist" aria-label="Gameweek" className="seg scroll-x">
          {plan.plan.map((w, i) => (
            <button
              key={w.gw}
              role="tab"
              aria-selected={i === k}
              onClick={() => setK(i)}
              className="flex-none grow py-1 whitespace-nowrap"
            >
              <span className="text-base font-semibold">GW{w.gw}</span>
              <span className="text-xs font-normal text-chalk-2">
                {!showTransfers ? `${w.xp.toFixed(1)} pts` : w.chip ? CHIP[w.chip] ?? w.chip : isNew(i, w) ? "New squad" : w.transfers ? `${w.transfers} transfer${w.transfers > 1 ? "s" : ""}` : "No transfer"}
                {showTransfers && w.hits ? `, −${w.hits * 4}` : ""}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-4">
        <Pitch xi={xi} bench={bench} captain={week.captain} vice={week.vice} fresh={moves ? week.in : []} />
        <div className="space-y-4 self-start rounded-xl bg-stand p-5 text-base">
          <div className="flex items-baseline justify-between">
            <span className="text-chalk-2">Projected, GW{week.gw}</span>
            <span className="num text-5xl text-chalk">{week.xp.toFixed(1)}</span>
          </div>
          {week.chip && <p className="rounded bg-stand-2 px-2 py-1 text-chalk">{CHIP[week.chip] ?? week.chip} played</p>}
          {rebuilt && <p className="text-chalk-2">New squad built from scratch.</p>}
          {moves && (week.out.length > 0 || week.in.length > 0) && (
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
              <div>
                <div className="mb-1 text-xs text-chalk-3">Sell</div>
                <ul className="space-y-1">
                  {week.out.map((id) => (
                    <li key={id} className={onExclude ? "flex min-h-11 items-center text-flare" : "text-flare"}>
                      <span className="block truncate">{name(id)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="mb-1 text-xs text-chalk-3">Buy</div>
                <ul className="space-y-1">
                  {week.in.map((id) => (
                    <li key={id} className="flex items-center justify-between gap-1">
                      <span className="truncate text-signal" title={name(id)}>
                        {name(id)}
                      </span>
                      {onExclude && (
                        <button
                          type="button"
                          onClick={() => onExclude(id)}
                          aria-label={`Never buy ${name(id)}, and plan again`}
                          title="Never buy, and plan again"
                          className="-mr-3 grid size-11 shrink-0 place-items-center rounded text-chalk-3 hover:bg-stand-2 hover:text-flare"
                        >
                          <X className="size-4" aria-hidden />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {moves && onExclude && week.in.length > 0 && <p className="text-sm text-chalk-3">Not a player you want? The cross plans again without them.</p>}
          {moves && !week.chip && week.in.length === 0 && plan.plan.length > 1 && <p className="text-chalk-2">No transfer this week: a free transfer you do not use is kept, up to five.</p>}
          <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-chalk-2">
            <dt>Captain</dt>
            <dd className="truncate text-right text-chalk">{name(week.captain)}</dd>
            <dt>Vice-captain</dt>
            <dd className="truncate text-right text-chalk">{name(week.vice)}</dd>
            {showTransfers && (
              <>
                <dt>Free transfers</dt>
                <dd className="text-right tab text-chalk">{week.ft}</dd>
                <dt>Points spent</dt>
                <dd className="text-right tab text-chalk">{week.hits ? `−${week.hits * 4}` : "0"}</dd>
              </>
            )}
            <dt>In the bank</dt>
            <dd className="text-right tab text-chalk">£{week.bank.toFixed(1)}m</dd>
            <dt>Squad value</dt>
            <dd className="text-right tab text-chalk">£{week.value.toFixed(1)}m</dd>
          </dl>
          {showTransfers && plan.plan.length > 1 && (
            <div className="flex items-baseline justify-between border-t border-line pt-3">
              <span className="text-chalk-2">All {plan.plan.length} gameweeks</span>
              <span className="num text-2xl text-chalk">{plan.total_xp.toFixed(1)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
