"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { CHIP_SHORT, CHIPS, fmt } from "@/components/live/parts";
import type { LeagueTeam, LeagueView } from "@/lib/league";
import { cn } from "@/lib/utils";

/** rows shown before "Show all": a league page is long on a phone */
const FIRST = 10;

function Move({ team }: { team: LeagueTeam }) {
  if (team.liveRank == null || !team.lastRank || team.lastRank === team.liveRank) return null;
  const up = team.lastRank - team.liveRank;
  const Icon = up > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cn("mt-0.5 flex items-center justify-center text-micro tab", up > 0 ? "text-signal" : "text-flare")}>
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{up > 0 ? "up" : "down"} </span>
      {fmt(Math.abs(up))}
    </span>
  );
}

const captain = (t: LeagueTeam) => (t.captain ? `${t.captain.name}${t.captain.mult === 3 ? " ×3" : ""}, ${t.captain.points}` : "none playing");
const left = (t: LeagueTeam) => (t.counts.live + t.counts.upcoming === 0 ? "done" : `${t.counts.live + t.counts.upcoming} left`);

export function LeagueTable({ view, me, rival, onCompare }: { view: LeagueView; me: LeagueTeam | null; rival: number | null; onCompare: ((team: number) => void) | null }) {
  const [all, setAll] = useState(false);
  const top = all ? view.teams : view.teams.slice(0, FIRST);
  // the reader's own row is always there, below the first ones if need be
  const rows = me && !top.some((t) => t.id === me.id) ? [...top, me] : top;
  return (
    <div>
      <table className="w-full table-fixed rounded-lg bg-stand text-[0.85rem] md:table-auto">
        <caption className="sr-only">{view.name}, live table</caption>
        <thead className="text-left text-micro text-chalk-3">
          <tr>
            <th scope="col" className="w-12 px-1 py-2 text-center font-normal md:w-16">
              <span className="sr-only">Position</span>
              <span aria-hidden>#</span>
            </th>
            <th scope="col" className="px-2 py-2 font-normal">Team</th>
            <th scope="col" className="hidden px-2 py-2 font-normal md:table-cell">Captain, points</th>
            <th scope="col" className="hidden px-2 py-2 font-normal md:table-cell">Chip</th>
            <th scope="col" className="hidden px-2 py-2 text-right font-normal md:table-cell">Playing</th>
            <th scope="col" className="hidden px-2 py-2 text-right font-normal md:table-cell">To play</th>
            <th scope="col" className="w-14 px-1 py-2 text-right font-normal md:w-auto md:px-2">
              <abbr title="This gameweek, hits deducted" className="no-underline">GW</abbr>
            </th>
            <th scope="col" className="w-16 py-2 pr-3 pl-1 text-right font-normal md:w-auto">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const mine = t.id === me?.id;
            const chip = t.chip ? (CHIPS[t.chip] ?? t.chip) : null;
            const name = (
              <>
                <span className="block truncate font-semibold text-chalk">
                  {t.team}
                  {mine && <span className="ml-1.5 font-normal text-armband">you</span>}
                </span>
                <span className="block truncate text-micro font-normal text-chalk-3">{t.manager}</span>
              </>
            );
            return (
              <tr key={t.id} data-team={t.id} className={cn("border-t border-line align-middle", mine && "bg-armband/10", rival === t.id && "bg-stand-2")}>
                <td className="px-1 py-1.5 text-center tab">
                  <span className="block text-chalk">{fmt(t.liveRank ?? t.rank)}</span>
                  <Move team={t} />
                </td>
                <th scope="row" className="max-w-0 px-2 py-1.5 text-left md:w-[34%]">
                  {onCompare && !mine && t.read ? (
                    <button type="button" onClick={() => onCompare(t.id)} aria-pressed={rival === t.id} className="block min-h-11 w-full min-w-0 text-left hover:[&>span:first-child]:text-armband">
                      {name}
                      <span className="sr-only">, compare with your team</span>
                    </button>
                  ) : (
                    <span className="block min-h-11 py-1">{name}</span>
                  )}
                  <span className="block truncate text-micro font-normal text-chalk-2 md:hidden">
                    {chip && <abbr title={chip} className="mr-1 rounded-sm bg-armband px-1 text-[0.65rem] font-bold text-night no-underline">{CHIP_SHORT[t.chip!] ?? chip}</abbr>}
                    {t.read ? `C ${captain(t)} · ${left(t)}` : "FPL's own figures"}
                  </span>
                </th>
                <td className="hidden px-2 py-1.5 text-chalk-2 md:table-cell">
                  {t.read ? captain(t) : "–"}
                  {t.captain?.moved && <span className="block text-micro text-chalk-3">vice-captain, armband passed</span>}
                </td>
                <td className="hidden px-2 py-1.5 text-chalk-2 md:table-cell">{chip ?? "–"}</td>
                <td className={cn("hidden px-2 py-1.5 text-right tab md:table-cell", t.counts.live ? "text-signal" : "text-chalk-3")}>{t.read ? t.counts.live : "–"}</td>
                <td className="hidden px-2 py-1.5 text-right tab text-chalk-2 md:table-cell">{t.read ? t.counts.upcoming : "–"}</td>
                <td className="px-1 py-1.5 text-right tab text-chalk md:px-2">
                  {t.net}
                  {t.hits > 0 && <span className="block text-micro text-chalk-3">−{t.hits} hit</span>}
                </td>
                <td className="py-1.5 pr-3 pl-1 text-right font-semibold tab text-chalk">{fmt(t.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-micro text-chalk-3">
          {onCompare ? "Choose a team to compare it with yours. " : ""}
          {view.teams.some((t) => !t.read) ? "Some teams could not be read: FPL's own figures are shown for them." : ""}
        </p>
        {view.teams.length > FIRST && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="min-h-11 rounded-md border border-line px-4 text-[0.85rem] text-chalk-2 hover:text-chalk">
            {all ? `Show the first ${FIRST}` : `Show all ${view.teams.length}`}
          </button>
        )}
      </div>
    </div>
  );
}
