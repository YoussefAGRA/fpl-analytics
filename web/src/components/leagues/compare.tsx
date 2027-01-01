"use client";

import { useSort } from "@/components/sort";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { fmt, LivePitch, scoring, status, type Club } from "@/components/live/parts";
import type { LivePlayer, LiveView } from "@/lib/live";
import { cn } from "@/lib/utils";

/** what a player brings to a team as it stands: nothing on the bench, double for the captain */
const worth = (p: LivePlayer | undefined) => (p ? p.points * p.mult : 0);

type Pair = { player: LivePlayer; mine: LivePlayer | undefined; theirs: LivePlayer | undefined };

/** the players who separate the two teams, biggest gap first, and those who count the same for both */
function split(me: LiveView, rival: LiveView): { apart: Pair[]; same: LivePlayer[] } {
  const a = new Map(me.players.map((p) => [p.id, p]));
  const b = new Map(rival.players.map((p) => [p.id, p]));
  const pairs = [...new Set([...a.keys(), ...b.keys()])].map((id) => ({ player: (a.get(id) ?? b.get(id))!, mine: a.get(id), theirs: b.get(id) }));
  const gap = (p: Pair) => worth(p.mine) - worth(p.theirs);
  return {
    apart: pairs
      .filter((p) => (p.mine?.mult ?? 0) !== (p.theirs?.mult ?? 0))
      .toSorted((x, y) => Math.abs(gap(y)) - Math.abs(gap(x)) || y.player.points - x.player.points || x.player.id - y.player.id),
    same: pairs.filter((p) => (p.mine?.mult ?? 0) > 0 && p.mine?.mult === p.theirs?.mult).map((p) => p.player),
  };
}

function Side({ view, lead }: { view: LiveView; lead: boolean }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-chalk">{view.team}</p>
      <p className={cn("num mt-2 text-6xl lg:text-7xl", lead ? "text-chalk" : "text-chalk-3")}>{view.net}</p>
      <p className="mt-1 text-xs text-chalk-2">
        {fmt(view.total)} in all · {view.counts.live} playing, {view.counts.upcoming} to play
      </p>
    </div>
  );
}

const share = (p: LivePlayer | undefined) => (!p ? "–" : p.mult === 0 ? "bench" : p.mult === 1 ? String(p.points) : `${p.points} ×${p.mult} = ${worth(p)}`);

/** The reader's team beside a rival's (lot 9). `updated` is the league's reading: a new one refreshes this too. */
export function Compare({ me, rival, updated, clubs, onClose }: { me: number; rival: number; updated: string; clubs: Record<number, Club>; onClose: () => void }) {
  const [views, setViews] = useState<[LiveView, LiveView] | null>(null);
  const [error, setError] = useState(false);
  const sort = useSort<"name" | "mine" | "theirs">();
  const [side, setSide] = useState<0 | 1>(1);
  const heading = useRef<HTMLHeadingElement>(null);

  // brought into view when a rival is chosen, not at every refresh
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    const stop = new AbortController();
    const read = async (id: number) => {
      const r = await fetch(`/api/live/${id}`, { cache: "no-store", signal: AbortSignal.any([stop.signal, AbortSignal.timeout(25_000)]) });
      if (!r.ok) throw new Error(String(r.status));
      const result: LiveView = await r.json();
      if (result.id !== id || !Array.isArray(result.players)) throw new Error("Invalid team");
      return result;
    };
    Promise.all([read(me), read(rival)]).then(
      ([a, b]) => {
        if (stop.signal.aborted) return;
        if (a.gw !== b.gw) { setError(true); return; }
        setViews([a, b]);
        setError(false);
      },
      () => !stop.signal.aborted && setError(true),
    );
    return () => stop.abort();
  }, [me, rival, updated]);

  const both = views && split(views[0], views[1]);
  const gap = views ? views[0].net - views[1].net : 0;
  return (
    <section aria-labelledby="compare-h" className="rounded-xl bg-stand p-4 lg:p-8">
      <div className="flex items-start justify-between gap-3">
        <h2 id="compare-h" ref={heading} tabIndex={-1} className="heading scroll-mt-20 text-3xl text-chalk outline-none">
          Head to head
        </h2>
        <button type="button" onClick={onClose} aria-label="Close the comparison" className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-md text-chalk-2 hover:text-chalk">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-base text-chalk">
          {views ? "FPL did not answer just now: these are the last figures read." : "FPL did not answer for one of the two teams. Try again shortly."}
        </p>
      )}
      {!views && !error && <p className="mt-2 text-base text-chalk-2">Reading both teams…</p>}
      {views && both && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <Side view={views[0]} lead={gap > 0} />
            <Side view={views[1]} lead={gap < 0} />
          </div>
          <p className="mt-3 text-base text-chalk-2">
            {gap === 0 ? "Level this gameweek" : `${fmt(Math.abs(gap))} point${Math.abs(gap) === 1 ? "" : "s"} ${gap > 0 ? "ahead" : "behind"} this gameweek, hits deducted`}.
          </p>

          <div role="radiogroup" aria-label="Team on the pitch" className="seg mt-4 bg-stand-2 xl:hidden">
            {views.map((v, i) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={side === i}
                onClick={() => setSide(i as 0 | 1)}
                className="min-w-0 flex-1 text-base"
              >
                <span className="block truncate">{v.team}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-4 xl:grid-cols-2">
            {views.map((v, i) => (
              <div key={v.id} className={cn("min-w-0", side !== i && "max-xl:hidden")}>
                <LivePitch view={v} clubs={clubs} matches={new Map(v.matches.map((m) => [m.id, m]))} />
              </div>
            ))}
          </div>

          <h3 className="mt-6 text-lg font-semibold text-chalk">Where they differ</h3>
          <table className="mt-2 w-full text-base">
            <thead className="text-left text-xs text-chalk-3">
              <tr>
                {sort.header("name", "Player", { ascending: true, className: "pr-2 font-normal" })}
                {sort.header("mine", "You", { className: "w-[24%] px-1 text-right font-normal" })}
                {sort.header("theirs", "Them", { className: "w-[24%] pl-1 text-right font-normal" })}
              </tr>
            </thead>
            <tbody>
              {sort.order(both.apart, (row,key) => key === "name" ? row.player.name : row[key] ? worth(row[key]) : null).map(({ player: p, mine, theirs }) => {
                const s = status(p, new Map(views[0].matches.map((m) => [m.id, m])));
                return (
                  <tr key={p.id} className="border-t border-line align-top">
                    <th scope="row" className="py-2 pr-2 text-left font-semibold text-chalk">
                      {p.name} <span className="font-normal text-chalk-3">{clubs[p.team]?.short} {p.pos}</span>
                      <span className="block text-xs font-normal text-chalk-2">
                        <span className={cn(s.live && "text-signal")}>{s.text}</span>
                        {p.breakdown.length > 0 || p.bonus > 0 ? ` · ${scoring(p.breakdown.filter((b) => b.stat !== "minutes"), p.bonus).join(" · ") || "appearance only"}` : ""}
                      </span>
                    </th>
                    <td className={cn("px-1 py-2 text-right tab", worth(mine) > worth(theirs) ? "font-semibold text-chalk" : "text-chalk-2")}>{share(mine)}</td>
                    <td className={cn("py-2 pl-1 text-right tab", worth(theirs) > worth(mine) ? "font-semibold text-chalk" : "text-chalk-2")}>{share(theirs)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-chalk-2">
            {both.same.length
              ? `Counting the same for both: ${both.same.map((p) => `${p.name} ${worth(p)}`).join(", ")}.`
              : "No player counts the same for both teams."}
          </p>
        </>
      )}
    </section>
  );
}
