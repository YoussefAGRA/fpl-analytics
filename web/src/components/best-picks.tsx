"use client";

import { useState } from "react";
import { Poster } from "@/components/poster";
import type { Pos } from "@/lib/types";

export type Pick = { id: number; name: string; photo: string | null; lit: string; pos: Pos; xp: number; sub: string };

const SHOW: { key: Pos | "ALL"; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "FWD", label: "Forwards" },
  { key: "MID", label: "Midfielders" },
  { key: "DEF", label: "Defenders" },
  { key: "GKP", label: "Keepers" },
];

/** The week's best players as a row of posters, all together or one position at a time. */
export function BestPicks({ picks }: { picks: Pick[] }) {
  const [show, setShow] = useState<Pos | "ALL">("ALL");
  const list = picks.filter((p) => show === "ALL" || p.pos === show).toSorted((a, b) => b.xp - a.xp);
  return (
    <>
      <div className="scroll-x -mx-5 px-5 lg:mx-0 lg:px-0">
        <div role="group" aria-label="Position" className="seg w-max">
          {SHOW.map((s) => (
            <button key={s.key} type="button" aria-pressed={show === s.key} onClick={() => setShow(s.key)} className="text-base">
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <ul key={show} className="scroll-x -mx-5 mt-4 flex gap-3 px-5 lg:mx-0 lg:gap-4 lg:px-0" tabIndex={0} aria-label="Best picks, scrolls sideways">
        {list.map((p) => (
          <li key={p.id} className="shrink-0">
            <Poster id={p.id} name={p.name} photo={p.photo} lit={p.lit} value={p.xp.toFixed(1)} sub={p.sub} />
          </li>
        ))}
      </ul>
    </>
  );
}
