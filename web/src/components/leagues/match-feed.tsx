"use client";

import { ChevronDown } from "lucide-react";
import { Section } from "@/components/bits";
import { scoring, type Club } from "@/components/live/parts";
import { TeamBadge } from "@/components/team-badge";
import { swing, type LeagueTeam, type LeagueView, type SwingMatch, type SwingPlayer } from "@/lib/league";
import { cn } from "@/lib/utils";

/** +4.2, −1.0 or 0, with a real minus sign */
const signed = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? "0" : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
};
const tone = (n: number) => (Math.abs(n) < 0.05 ? "text-chalk-2" : n > 0 ? "text-signal" : "text-flare");
const HAVE: Record<number, string> = { 0: "not yours", 1: "yours", 2: "your captain", 3: "your triple captain" };
const total = (ps: SwingPlayer[]) => ps.reduce((t, p) => t + swing(p), 0);

function Match({ m, clubs, mine, open }: { m: SwingMatch; clubs: Record<number, Club>; mine: boolean; open: boolean }) {
  const [h, a] = [clubs[m.home], clubs[m.away]];
  const quiet = (p: SwingPlayer) => p.bonus === 0 && p.events.every((e) => e.stat === "minutes");
  const loud = m.players.filter((p) => !quiet(p));
  const rest = m.players.filter(quiet);
  return (
    <details open={open} className="group rounded-lg bg-stand">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <TeamBadge team={h} size={22} />
        <span className="font-semibold text-chalk">
          {h?.short} <span className="num px-1 text-[1.2rem] tab">{m.score ? `${m.score[0]}–${m.score[1]}` : "v"}</span> {a?.short}
        </span>
        <TeamBadge team={a} size={22} />
        <span className={cn("text-micro", m.state === "live" ? "text-signal" : "text-chalk-3")}>{m.state === "live" ? `Live ${m.minutes}'` : "Full time"}</span>
        {mine && (
          <span className={cn("ml-auto font-semibold tab", tone(total(m.players)))}>
            <span className="sr-only">For you: </span>
            {signed(total(m.players))}
          </span>
        )}
        <ChevronDown className={cn("size-4 shrink-0 text-chalk-3 transition-transform group-open:rotate-180", !mine && "ml-auto")} aria-hidden />
      </summary>
      <div className="border-t border-line px-3 pb-3">
        {loud.length > 0 ? (
          <ul>
            {loud.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 border-b border-line/60 py-2 last:border-0">
                <div className="min-w-0">
                  <p className="text-[0.9rem] font-semibold text-chalk">
                    {p.name} <span className="font-normal text-chalk-3">{clubs[p.team]?.short}</span>
                  </p>
                  <p className="text-micro text-chalk-2">{scoring(p.events.filter((e) => e.stat !== "minutes"), p.bonus).join(" · ")}</p>
                  <p className="text-micro text-chalk-3">
                    {mine ? `${HAVE[p.mine] ?? `×${p.mine}`} · ` : ""}
                    {p.owned === 0 ? "nobody in the league" : `league ${Math.round(p.owned * 100)}%`}
                  </p>
                </div>
                <p className="shrink-0 text-right">
                  <span className="block text-[0.9rem] tab text-chalk">
                    {p.points} <span className="text-micro text-chalk-3">pts</span>
                  </span>
                  {mine && (
                    <span className={cn("block text-[0.85rem] font-semibold tab", tone(swing(p)))}>
                      <span className="sr-only">for you </span>
                      {signed(swing(p))}
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-[0.85rem] text-chalk-2">Nothing yet for the players of this league.</p>
        )}
        {rest.length > 0 && (
          <p className="pt-2 text-micro text-chalk-3">
            Appearance points only: {rest.map((p) => p.name).join(", ")}
            {mine ? ` (${signed(total(rest))} for you)` : ""}.
          </p>
        )}
      </div>
    </details>
  );
}

/** The gameweek's events, match by match, and what each is worth to the reader against the league's average (lot 9). */
export function MatchFeed({ view, me, clubs }: { view: LeagueView; me: LeagueTeam | null; clubs: Record<number, Club> }) {
  const started = view.matches.filter((m) => m.state !== "upcoming");
  if (started.length === 0) return null;
  // matches being played first, then the latest
  const rows = started.toSorted((a, b) => Number(b.state === "live") - Number(a.state === "live") || (b.kickoff ?? "").localeCompare(a.kickoff ?? "") || a.id - b.id);
  const all = started.reduce((t, m) => t + total(m.players), 0);
  return (
    <Section
      title="What moved the league"
      sub={
        me
          ? "Each match's points, and what they are worth to you against the league's average team: a goal gains you nothing if everyone has the scorer. 100% means one of him per team on average, captains counting double."
          : "Each match's points, and how much of the league has each player. 100% means one of him per team on average, captains counting double."
      }
      id="league-matches"
    >
      {me && view.average != null && (
        <p className="mb-3 text-[0.95rem] text-chalk">
          You have {me.points} points before hits, the league {view.average.toFixed(1)} on average: <strong className={tone(all)}>{signed(all)}</strong> for you so far.
        </p>
      )}
      <div className="space-y-1.5">
        {rows.map((m, i) => (
          <Match key={m.id} m={m} clubs={clubs} mine={me != null} open={m.state === "live" || (i === 0 && !view.anyLive)} />
        ))}
      </div>
    </Section>
  );
}
