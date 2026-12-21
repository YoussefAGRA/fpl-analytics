"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyNote } from "@/components/bits";
import { UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { TeamBadge } from "@/components/team-badge";
import { dayLabel, kickoffLabel } from "@/lib/format";
import { openingWeek, type GameweekMatch, type GameweekView, type MatchEvent } from "@/lib/gameweek";
import { cn } from "@/lib/utils";

/** `board`: the week's predictions, rendered on the server */
export type Week = { gw: number; deadline: string | null; board: React.ReactNode };

const names = (list: MatchEvent[], count: (n: number) => string) => list.map((e) => `${e.name}${count(e.n)}`);
const times = (n: number) => (n > 1 ? ` ×${n}` : "");

function Score({ m, clubs }: { m: GameweekMatch; clubs: Record<number, Club> }) {
  const [h, a] = [clubs[m.home], clubs[m.away]];
  const [hs, as] = m.sides;
  const rows = [
    { label: "Goals", h: names(hs.goals, times), a: names(as.goals, times) },
    { label: "Assists", h: names(hs.assists, times), a: names(as.assists, times) },
    { label: "Red card", h: names(hs.reds, () => ""), a: names(as.reds, () => "") },
    { label: m.bonusFinal ? "Bonus" : "Bonus so far", h: names(hs.bonus, (n) => ` ${n}`), a: names(as.bonus, (n) => ` ${n}`) },
  ].filter((r) => r.h.length > 0 || r.a.length > 0);
  return (
    <li className="rounded-md bg-stand px-3 py-2.5" data-state={m.state}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3">
        <div className="flex min-w-0 items-center gap-2">
          <TeamBadge team={h} size={28} />
          <span className="truncate text-[0.9rem] font-semibold">{h?.short ?? "?"}</span>
        </div>
        <div className="text-center">
          <div className="num text-[1.6rem] tab">
            {m.score ? (
              <>
                {m.score[0]}
                <span className="px-1 text-chalk-3">–</span>
                {m.score[1]}
              </>
            ) : (
              <span className="text-chalk-3">v</span>
            )}
          </div>
          <div className={cn("text-[0.7rem]", m.state === "live" ? "font-semibold text-signal" : "text-chalk-3")}>
            {m.state === "live" ? `Live ${m.minutes}'` : m.state === "done" ? "Full time" : m.kickoff ? kickoffLabel(m.kickoff) : "Date to come"}
          </div>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <span className="truncate text-[0.9rem] font-semibold">{a?.short ?? "?"}</span>
          <TeamBadge team={a} size={28} />
        </div>
      </div>
      {rows.length > 0 && (
        <dl className="mt-2 space-y-1 border-t border-line pt-2 text-[0.78rem] leading-snug text-chalk-2">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] gap-x-2">
              <dt className="col-start-2 row-start-1 text-center text-micro text-chalk-3">{r.label}</dt>
              <dd className="col-start-1 row-start-1">{r.h.join(", ")}</dd>
              <dd className="col-start-3 row-start-1 text-right">{r.a.join(", ")}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

function Scores({ view, clubs }: { view: GameweekView; clubs: Record<number, Club> }) {
  // the matches being played first, whatever their day
  const days = new Map<string, GameweekMatch[]>();
  for (const m of view.matches.toSorted((x, y) => Number(y.state === "live") - Number(x.state === "live"))) {
    const k = m.state === "live" ? "Being played now" : m.kickoff ? dayLabel(m.kickoff) : "Date to come";
    days.set(k, [...(days.get(k) ?? []), m]);
  }
  return (
    <div className="space-y-4">
      {[...days].map(([day, list]) => (
        <div key={day}>
          <h3 className="mb-1.5 text-[0.8rem] text-chalk-3">{day}</h3>
          <ul className="grid gap-1.5 lg:grid-cols-2">
            {list.map((m) => (
              <Score key={m.id} m={m} clubs={clubs} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** One gameweek at a time: the scores of the one being played, our predictions for the next ones. */
export function FixtureWeeks({ weeks, current, over, clubs }: { weeks: Week[]; current: number | null; over: boolean; clubs: Record<number, Club> }) {
  const [view, setView] = useState<GameweekView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/gameweek", { cache: "no-store" });
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "The FPL website did not answer. Try again shortly.");
      setView(data as GameweekView);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(t);
  }, [refresh]);
  useRefresh(view, busy, refresh);

  const playing = view?.gw ?? current;
  const gws = [...new Set([...(playing == null ? [] : [playing]), ...weeks.map((w) => w.gw)])].toSorted((a, b) => a - b);
  const gw = picked ?? openingWeek(current, over, weeks.map((w) => w.gw), view);
  const week = weeks.find((w) => w.gw === gw);

  return (
    <div>
      <div role="radiogroup" aria-label="Gameweek" className="scroll-x mb-5 flex gap-1 rounded-md bg-stand p-1">
        {gws.map((g) => (
          <button
            key={g}
            role="radio"
            aria-checked={g === gw}
            onClick={() => setPicked(g)}
            className={cn("min-h-12 min-w-[4.2rem] flex-1 rounded px-2 text-center", g === gw ? "bg-armband text-night" : "text-chalk-2 hover:text-chalk")}
          >
            <span className="block text-[0.9rem] font-semibold">GW{g}</span>
            <span className={cn("block text-[0.7rem]", g === gw ? "text-night" : "text-chalk-3")}>{g === playing ? (view?.anyLive ? "Live" : "Scores") : "Predicted"}</span>
          </button>
        ))}
      </div>

      {gw === playing && (
        <section aria-labelledby="scores-h" className="mb-10">
          <h2 id="scores-h" className="heading mb-3 text-[1.7rem] text-chalk">
            Gameweek {gw} scores
          </h2>
          {error && (
            <p role="alert" className="mb-4 rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
              {error}
            </p>
          )}
          {view ? (
            <>
              <Scores view={view} clubs={clubs} />
              <UpdatedBar view={view} busy={busy} onRefresh={() => void refresh()} />
            </>
          ) : busy || !error ? (
            <div className="grid min-h-[60dvh] content-start gap-1.5 lg:grid-cols-2" aria-busy>
              <p className="sr-only">Reading the scores from FPL.</p>
              {Array.from({ length: 10 }, (_, i) => (
                <div key={i} className="h-[4.6rem] rounded-md bg-stand" />
              ))}
            </div>
          ) : (
            <button type="button" onClick={() => void refresh()} className="min-h-11 rounded-md border border-line px-4 text-[0.85rem] text-chalk hover:bg-stand-2">
              Try again
            </button>
          )}
        </section>
      )}

      {week && (
        <section aria-labelledby="predicted-h">
          <h2 id="predicted-h" className="heading text-[1.7rem] text-chalk">
            Gameweek {gw} predictions
          </h2>
          <p className="mt-1 mb-3 max-w-[65ch] text-[0.85rem] text-chalk-3">
            {week.deadline ? `Deadline ${kickoffLabel(week.deadline, { day: "numeric", month: "short" })}. ` : ""}
            The big score is the likeliest score of the likeliest result.
          </p>
          {week.board}
        </section>
      )}
      {!week && gw !== playing && <EmptyNote>No matches known for this gameweek yet.</EmptyNote>}
    </div>
  );
}
