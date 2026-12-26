"use client";

import { Section } from "@/components/bits";
import { Histogram } from "@/components/charts/histogram";
import { Pitch, type PitchPlayer } from "@/components/planner/pitch";
import type { TeamLook } from "@/components/planner/plan-view";
import { bestXI, lineupPoints, type Lineup, type Lines, type Lite } from "@/components/team/squad";
import { CAPTAIN_BLANK_LABEL, pct } from "@/lib/format";
import type { EntryData } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/count-up";

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`;

export function NextGameweek({
  entry,
  gw,
  lineup,
  squad,
  base,
  changed,
  lines,
  xiSize,
  teams,
  byId,
  captainId,
  onCaptain,
}: {
  entry: EntryData;
  gw: number;
  lineup: Lineup;
  squad: Lite[];
  base: Lite[];
  changed: boolean;
  lines: Lines;
  xiSize: number;
  teams: TeamLook;
  byId: Map<number, Lite>;
  captainId: number | null;
  onCaptain: (id: number | null) => void;
}) {
  const card = (p: Lite): PitchPlayer => ({
    id: p.id,
    name: p.name,
    team: teams[p.team]?.short ?? "",
    kit: teams[p.team]?.kit ?? "#a3a3ad",
    glow: teams[p.team]?.glow ?? "#a3a3ad",
    photo: p.photo,
    pos: p.pos,
    price: p.price,
    xp: p.xp[0] ?? 0,
  });
  // the captain the user picked, if still in the XI; otherwise the best one
  const chosen = lineup.xi.find((p) => p.id === captainId) ?? lineup.captain;
  const vice = chosen?.id === lineup.vice?.id ? lineup.captain : lineup.vice;
  const points = lineupPoints(lineup.xi, chosen, 0);
  const options = [...lineup.xi].sort((a, b) => (b.xp[0] ?? 0) - (a.xp[0] ?? 0)).slice(0, 4);
  const detail = (p: Lite | null) => (p ? entry.detail?.[String(p.id)] : undefined);
  const week = (p: Lite | null) => detail(p)?.weeks.find((w) => w.gw === gw);

  // the lineup and captain picked last time, scored on this week's projections (only for the real squad)
  const picks = entry.picks;
  const lastXI = picks ? picks.order.slice(0, xiSize).map((i) => byId.get(i)).filter((p): p is Lite => p != null) : [];
  const lastCaptain = picks?.captain != null ? (byId.get(picks.captain) ?? null) : null;
  const lastPoints = lastXI.length === xiSize ? lineupPoints(lastXI, lastCaptain, 0) : null;
  const bestReal = bestXI(base, 0, lines, xiSize);
  const startNow = !changed && lastPoints != null ? bestReal.xi.filter((p) => !lastXI.includes(p)) : [];
  const benchNow = !changed && lastPoints != null ? lastXI.filter((p) => !bestReal.xi.includes(p)) : [];

  const top = chosen ? detail(chosen) : undefined;

  return (
    <Section
      title={`Gameweek ${gw}`}
      sub={`The best lineup from ${changed ? "your squad with the what-if swaps below" : "your squad"}, picked on projected points. The captain's points count twice.`}
      className="mt-12 lg:mt-16"
      id="next"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Pitch xi={lineup.xi.map(card)} bench={lineup.bench.map(card)} captain={chosen?.id} vice={vice?.id} />
          <p className="mt-2 text-xs text-chalk-3">Numbers under each player: projected points in gameweek {gw}, doubled for the captain. Tap a player for his page.</p>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="rounded-lg bg-stand p-4 lg:p-6">
            <div className="text-base text-chalk-2">Projected points, gameweek {gw}</div>
            <div className="num mt-3 -ml-[0.04em] text-7xl text-chalk"><CountUp text={points.toFixed(1)} /></div>
            {lastPoints != null && !changed && (
              <p className="mt-3 text-base text-chalk-2">
                {Math.abs(points - lastPoints) < 0.05 ? (
                  <>Your gameweek {picks!.gw} lineup and captain are already the best on these projections.</>
                ) : (
                  <>
                    Your gameweek {picks!.gw} lineup with {lastCaptain?.name ?? "its captain"} as captain would score {lastPoints.toFixed(1)}:{" "}
                    <span className={cn("tab", points - lastPoints > 0 ? "text-signal" : "text-flare")}>{signed(points - lastPoints)}</span> with this one.
                  </>
                )}
              </p>
            )}
            {(startNow.length > 0 || benchNow.length > 0) && (
              <p className="mt-2 text-base text-chalk-2">
                {startNow.length > 0 && <>Start {startNow.map((p) => p.name).join(", ")}. </>}
                {benchNow.length > 0 && <>Bench {benchNow.map((p) => p.name).join(", ")}.</>}
              </p>
            )}
          </div>

          <div className="rounded-lg bg-stand p-4 lg:p-6">
            <h3 className="text-lg font-semibold text-chalk">Captain</h3>
            <p className="mt-1 text-sm text-chalk-2">Points are doubled for the captain. Pick a starter to see his range of outcomes.</p>
            <div role="radiogroup" aria-label="Captain" className="mt-3 space-y-2">
              {options.map((p, i) => {
                const w = week(p);
                const on = p.id === chosen?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => onCaptain(p.id)}
                    className={cn(
                      "grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md border px-3 py-2 text-left",
                      on ? "border-chalk bg-stand-2" : "border-transparent bg-stand-2/60 hover:bg-stand-2",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-base text-chalk">
                        {p.name}
                        {i === 0 && <span className="ml-2 text-xs text-chalk-2">best</span>}
                      </span>
                      {w && (
                        <span className="block text-xs text-chalk-3">
                          20+ pts {pct(w.p10plus)} · {CAPTAIN_BLANK_LABEL} {pct(w.pblank)}
                        </span>
                      )}
                    </span>
                    <span className="num text-xl text-chalk">{((p.xp[0] ?? 0) * 2).toFixed(1)}</span>
                  </button>
                );
              })}
            </div>
            {chosen && top && top.hist.length > 0 && (
              <div className="mt-4">
                <Histogram hist={top.hist} threshold={10} multiplier={2} height={72} label={`${chosen.name} captain points distribution`} />
              </div>
            )}
            {chosen && week(chosen) && (
              <p className="mt-2 text-sm text-chalk-2">
                As captain: half the time between <span className="tab text-chalk">{week(chosen)!.q[1] * 2}</span> and{" "}
                <span className="tab text-chalk">{week(chosen)!.q[3] * 2}</span> points; one week in ten <span className="tab text-chalk">{week(chosen)!.q[4] * 2}</span> or more.
              </p>
            )}
            {chosen && lineup.captain && chosen.id !== lineup.captain.id && (
              <p className="mt-2 text-sm text-chalk-3">
                {signed((chosen.xp[0] ?? 0) - (lineup.captain.xp[0] ?? 0))} points against {lineup.captain.name}, on average.{" "}
                <button type="button" onClick={() => onCaptain(null)} className="text-chalk underline decoration-chalk-3 underline-offset-4">
                  Back to the best
                </button>
              </p>
            )}
          </div>

          <div className="rounded-lg bg-stand p-4 lg:p-6">
            <h3 className="text-lg font-semibold text-chalk">Bench order</h3>
            <p className="mt-1 text-sm text-chalk-2">If a starter does not play, FPL brings on the first substitute who keeps a legal formation</p>
            <ol className="mt-3 space-y-2 text-base">
              {lineup.bench.map((p, i) => {
                const w = week(p);
                return (
                  <li key={p.id} className="flex items-center gap-3">
                    <span className="w-8 shrink-0 text-xs text-chalk-3">{p.pos === "GKP" ? "GK" : `${lineup.bench.slice(0, i + 1).filter((q) => q.pos !== "GKP").length}.`}</span>
                    <span className="min-w-0 flex-1 truncate text-chalk">{p.name}</span>
                    {w && <span className="text-xs text-chalk-3">plays 60+ {pct(w.p60)}</span>}
                    <span className="tab w-10 text-right text-chalk-2">{(p.xp[0] ?? 0).toFixed(1)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
      {squad.length < 15 && <p className="mt-2 text-sm text-chalk">Some of your players are missing from our data, so this lineup is built from the {squad.length} we know.</p>}
    </Section>
  );
}
