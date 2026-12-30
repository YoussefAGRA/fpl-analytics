"use client";

import { useSort } from "@/components/sort";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FDR_BG, FdrCell } from "@/components/bits";
import { TeamBadge } from "@/components/team-badge";
import type { TeamRow } from "@/lib/types";
import { cn } from "@/lib/utils";

export type FdrTeam = Pick<TeamRow, "code" | "short" | "name" | "badge" | "colors" | "fdr">;

const MODES = [
  { key: "att", label: "For attackers", hint: "How many goals they should score" },
  { key: "def", label: "For defenders", hint: "How likely a clean sheet is" },
] as const;

/** Fixture difficulty for every club over the projection window; easiest run first. */
export function FdrGrid({ teams, gws, all }: { teams: FdrTeam[]; gws: number[]; all: Record<number, FdrTeam> }) {
  const [mode, setMode] = useState<"att" | "def">("att");
  const [span, setSpan] = useState(gws.length);
  const sort = useSort<"club" | "total" | number>("total");
  const totals = useMemo(() => {
    const score = (t: FdrTeam) => {
      // expected goals for (attack) or clean-sheet odds (defence), summed over the window: doubles count twice, blanks zero
      let s = 0;
      for (const g of t.fdr.filter((f) => gws.slice(0, span).includes(f.gw))) for (const f of g.fixtures) s += mode === "att" ? f.xg_for : f.cs;
      return s;
    };
    return teams.map((t) => ({ t, s: score(t) })).toSorted((a, b) => b.s - a.s);
  }, [teams, mode, span, gws]);

  const rows = sort.order(totals, ({t,s},key) => {
    if (key === "club") return t.short;
    if (key === "total") return s;
    const fixtures = t.fdr.find(f => f.gw === key)?.fixtures;
    return fixtures?.length ? fixtures.reduce((sum,f) => sum + (mode === "att" ? f.xg_for : f.cs),0) : null;
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Difficulty for" className="seg">
          {MODES.map((m) => (
            <button
              key={m.key}
              role="radio"
              aria-checked={mode === m.key}
              onClick={() => setMode(m.key)}
              title={m.hint}
              className="text-base"
            >
              {m.label}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label="Gameweeks" className="seg">
          {[3, gws.length].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={span === n}
              onClick={() => setSpan(n)}
              className="text-base"
            >
              Next {n}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-chalk-3" aria-hidden>
          Easy
          {FDR_BG.slice(1).map((c) => (
            <span key={c} className="h-3 w-5 rounded-sm" style={{ background: c }} />
          ))}
          Hard
        </div>
      </div>
      <div className="scroll-x rounded-lg bg-stand">
        <table className="w-full min-w-[40rem] border-separate border-spacing-1 text-base">
          <thead className="text-xs text-chalk-3">
            <tr>
              {sort.header("club", "Club", { ascending: true, className: "sticky left-0 z-10 bg-stand pl-3 text-left font-normal" })}
              {gws.map((g,i) => sort.header(g, "GW"+g, {
                title: mode === "att" ? "Expected goals" : "Expected clean sheets",
                className: cn("font-normal", i >= span && sort.key !== g && "opacity-40"),
              }))}
              {sort.header("total",mode === "att" ? "xG for" : "Clean sheets",{ className:"pr-3 text-right font-normal" })}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, s }) => (
              <tr key={t.code}>
                <td className="sticky left-0 z-10 bg-stand">
                  <Link href={`/teams/${t.code}`} className="flex min-h-11 items-center gap-2 rounded pr-2 pl-2 font-medium text-chalk hover:bg-stand-2">
                    <TeamBadge team={t} size={24} />
                    {t.short}
                  </Link>
                </td>
                {gws.map((g, i) => {
                  const fx = t.fdr.find((f) => f.gw === g)?.fixtures ?? [];
                  return (
                    <td key={g} className={cn("min-w-14 align-top", i >= span && sort.key !== g && "opacity-40")}>
                      {fx.length ? (
                        <div className="flex flex-col gap-1">
                          {fx.map((f, k) => (
                            <FdrCell key={k} fx={f} team={all[f.opp]} mode={mode} />
                          ))}
                        </div>
                      ) : (
                        <span className="flex min-h-9 items-center justify-center rounded-sm border border-dashed border-line text-xs text-chalk-3">Blank</span>
                      )}
                    </td>
                  );
                })}
                <td className="pr-3 text-right tab text-chalk">{mode === "att" ? s.toFixed(1) : s.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-chalk-3">
        {mode === "att" ? "Total expected goals over the window." : "Expected clean sheets over the window."} Colours compare each fixture with the
        rest of the league; hover or press a cell for the numbers.
      </p>
    </div>
  );
}
