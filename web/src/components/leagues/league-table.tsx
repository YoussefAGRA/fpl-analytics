"use client";

import { useLeagueSort } from "./use-league-sort";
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
    <span className={cn("mt-1 flex items-center justify-center text-xs tab", up > 0 ? "text-signal" : "text-flare")}>
      <Icon className="size-4" aria-hidden />
      <span className="sr-only">{up > 0 ? "up" : "down"} </span>
      {fmt(Math.abs(up))}
    </span>
  );
}

const captain = (t: LeagueTeam) => (t.captain ? `${t.captain.name}${t.captain.mult === 3 ? " ×3" : ""}, ${t.captain.points}` : "none playing");
const left = (t: LeagueTeam) => (t.counts.live + t.counts.upcoming === 0 ? "done" : `${t.counts.live + t.counts.upcoming} left`);

export function LeagueTable({ view, me, rival, onCompare }: { view: LeagueView; me: LeagueTeam | null; rival: number | null; onCompare: ((team: number) => void) | null }) {
  const [all, setAll] = useState(false);
  const sort = useLeagueSort();
  const ordered = sort.sorted(view.teams, view.outside);
  const top = all ? ordered : ordered.slice(0, FIRST);
  // Keep the reader visible even when their row falls outside the selected ten.
  const rows = me && !top.some((t) => t.id === me.id) ? [...top, me] : top;
  const numeric = "hidden px-2 text-right font-normal md:table-cell";
  return (
    <div>
      <table className="w-full table-fixed rounded-lg bg-stand text-base md:table-auto">
        <caption className="sr-only">{view.name}, live table</caption>
        <thead className="text-left text-xs text-chalk-3">
          <tr>
            {sort.header("rank", "#", { ascending: true, label: "Position", className: "w-12 text-center font-normal md:w-16" })}
            {sort.header("team", "Team", { ascending: true, className: "px-2 font-normal" })}
            {sort.header("captainPoints", "Captain, points", { className: "hidden px-2 font-normal md:table-cell" })}
            {sort.header("chip", "Chip", { ascending: true, className: "hidden px-2 font-normal md:table-cell" })}
            {sort.header("live", "Playing", { className: numeric })}
            {sort.header("upcoming", "To play", { className: numeric })}
            {sort.header("net", "GW", { title: "This gameweek, hits deducted", className: "w-14 px-1 text-right font-normal md:w-auto md:px-2" })}
            {sort.header("total", "Total", { className: "w-16 pr-3 pl-1 text-right font-normal md:w-auto" })}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const mine = t.id === me?.id;
            const chip = t.chip ? (CHIPS[t.chip] ?? t.chip) : null;
            const name = (
              <>
                <span className="flex items-center gap-2 font-semibold text-chalk">
                  <span className="truncate">{t.team}</span>
                  {mine && <span className="shrink-0 rounded-full bg-chalk px-2 text-xs font-semibold text-night">you</span>}
                </span>
                <span className="block truncate text-xs font-normal text-chalk-3">{t.manager}</span>
              </>
            );
            return (
              <tr key={t.id} data-team={t.id} className={cn("border-t border-line align-middle", mine && "bg-white/10", rival === t.id && "bg-stand-2")}>
                <td className="px-1 py-2 text-center tab">
                  <span className="block text-chalk">{fmt(t.liveRank ?? t.rank)}</span>
                  <Move team={t} />
                </td>
                <th scope="row" className="max-w-0 px-2 py-2 text-left md:w-[34%]">
                  {onCompare && !mine && t.read ? (
                    <button type="button" onClick={() => onCompare(t.id)} aria-pressed={rival === t.id} className="block min-h-11 w-full min-w-0 text-left hover:[&>span:first-child]:underline">
                      {name}
                      <span className="sr-only">, compare with your team</span>
                    </button>
                  ) : (
                    <span className="block min-h-11 py-1">{name}</span>
                  )}
                  <span className="block truncate text-xs font-normal text-chalk-2 md:hidden">
                    {chip && <abbr title={chip} className="mr-1 rounded-sm bg-stand-2 px-1 text-xs font-bold text-chalk no-underline">{CHIP_SHORT[t.chip!] ?? chip}</abbr>}
                    {t.read ? `C ${captain(t)} · ${left(t)}` : "FPL's own figures"}
                  </span>
                </th>
                <td className="hidden px-2 py-2 text-chalk-2 md:table-cell">
                  {t.read ? captain(t) : "–"}
                  {t.captain?.moved && <span className="block text-xs text-chalk-3">vice-captain, armband passed</span>}
                </td>
                <td className="hidden px-2 py-2 text-chalk-2 md:table-cell">{chip ?? "–"}</td>
                <td className={cn("hidden px-2 py-2 text-right tab md:table-cell", t.counts.live ? "text-signal" : "text-chalk-3")}>{t.read ? t.counts.live : "–"}</td>
                <td className="hidden px-2 py-2 text-right tab text-chalk-2 md:table-cell">{t.read ? t.counts.upcoming : "–"}</td>
                <td className="px-1 py-2 text-right tab text-chalk md:px-2">
                  {t.net}
                  {t.hits > 0 && <span className="block text-xs text-chalk-3">−{t.hits} hit</span>}
                </td>
                <td className="py-2 pr-3 pl-1 text-right font-semibold tab text-chalk">{fmt(t.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-chalk-3">
          {onCompare ? "Choose a team to compare it with yours. " : ""}
          {view.teams.some((t) => !t.read) ? "Some teams could not be read: FPL's own figures are shown for them." : ""}
        </p>
        {ordered.length > FIRST && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="btn-2">
            {all ? `Show the first ${FIRST}` : `Show all ${ordered.length}`}
          </button>
        )}
      </div>
    </div>
  );
}
