"use client";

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
  const rows = useMemo(() => {
    const score = (t: FdrTeam) => {
      // expected goals for (attack) or clean-sheet odds (defence), summed over the window: doubles count twice, blanks zero
      let s = 0;
      for (const g of t.fdr.filter((f) => gws.slice(0, span).includes(f.gw))) for (const f of g.fixtures) s += mode === "att" ? f.xg_for : f.cs;
      return s;
    };
    return teams.map((t) => ({ t, s: score(t) })).toSorted((a, b) => b.s - a.s);
  }, [teams, mode, span, gws]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Difficulty for" className="flex rounded-md bg-stand p-1">
          {MODES.map((m) => (
            <button
              key={m.key}
              role="radio"
              aria-checked={mode === m.key}
              onClick={() => setMode(m.key)}
              title={m.hint}
              className={cn("min-h-11 rounded px-3 text-[0.85rem]", mode === m.key ? "bg-armband font-semibold text-night" : "text-chalk-2 hover:text-chalk")}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label="Gameweeks" className="flex rounded-md bg-stand p-1">
          {[3, gws.length].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={span === n}
              onClick={() => setSpan(n)}
              className={cn("min-h-11 rounded px-3 text-[0.85rem]", span === n ? "bg-stand-2 font-semibold text-chalk" : "text-chalk-2 hover:text-chalk")}
            >
              Next {n}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-micro text-chalk-3" aria-hidden>
          Easy
          {FDR_BG.slice(1).map((c) => (
            <span key={c} className="h-3 w-5 rounded-[2px]" style={{ background: c }} />
          ))}
          Hard
        </div>
      </div>
      <div className="scroll-x rounded-lg bg-stand">
        <table className="w-full min-w-[40rem] border-separate border-spacing-1 text-[0.85rem]">
          <thead className="text-micro text-chalk-3">
            <tr>
              <th className="sticky left-0 z-10 bg-stand pl-2 text-left font-normal">Club</th>
              {gws.map((g, i) => (
                <th key={g} className={cn("font-normal", i >= span && "opacity-40")}>
                  GW{g}
                </th>
              ))}
              <th className="pr-2 text-right font-normal">{mode === "att" ? "xG for" : "Clean sheets"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, s }) => (
              <tr key={t.code}>
                <td className="sticky left-0 z-10 bg-stand">
                  <Link href={`/teams/${t.code}`} className="flex min-h-11 items-center gap-2 rounded pr-2 pl-1 font-medium text-chalk hover:bg-stand-2">
                    <TeamBadge team={t} size={20} />
                    {t.short}
                  </Link>
                </td>
                {gws.map((g, i) => {
                  const fx = t.fdr.find((f) => f.gw === g)?.fixtures ?? [];
                  return (
                    <td key={g} className={cn("min-w-14 align-top", i >= span && "opacity-40")}>
                      {fx.length ? (
                        <div className="flex flex-col gap-0.5">
                          {fx.map((f, k) => (
                            <FdrCell key={k} fx={f} team={all[f.opp]} mode={mode} />
                          ))}
                        </div>
                      ) : (
                        <span className="flex min-h-9 items-center justify-center rounded-[3px] border border-dashed border-line text-micro text-chalk-3">Blank</span>
                      )}
                    </td>
                  );
                })}
                <td className="pr-2 text-right tab text-chalk">{mode === "att" ? s.toFixed(1) : s.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-micro text-chalk-3">
        {mode === "att" ? "Total expected goals over the window." : "Expected clean sheets over the window."} Colours compare each fixture with the
        rest of the league; hover or press a cell for the numbers.
      </p>
    </div>
  );
}
