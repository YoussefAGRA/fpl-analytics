"use client";

// Pieces shared by the Live page (lot 8) and the mini-leagues (lot 9).
import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { PlayerPhoto } from "@/components/player-photo";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LivePlayer, LiveView, Pos } from "@/lib/live";
import type { TeamMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

export type Club = Pick<TeamMeta, "code" | "short" | "name" | "badge" | "colors"> & { kit: string };

const ORDER: Pos[] = ["GKP", "DEF", "MID", "FWD"];
export const CHIPS: Record<string, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard", manager: "Assistant Manager" };
export const CHIP_SHORT: Record<string, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC", manager: "AM" };
export const STAT: Record<string, string> = {
  minutes: "Minutes",
  goals_scored: "Goal",
  assists: "Assist",
  clean_sheets: "Clean sheet",
  goals_conceded: "Goals conceded",
  own_goals: "Own goal",
  penalties_saved: "Penalty saved",
  penalties_missed: "Penalty missed",
  yellow_cards: "Yellow card",
  red_cards: "Red card",
  saves: "Saves",
  bonus: "Bonus",
  defensive_contribution: "Defensive contribution",
};
export const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));
export const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));

/** statistics whose points come by the handful: the count is a figure ("Saves 6 +2"), not a repetition ("Goal ×2 +10") */
const COUNTED = new Set(["minutes", "saves", "goals_conceded", "defensive_contribution"]);

/** how a player scored, one item per statistic; the bonus FPL has not added yet is marked provisional */
export function scoring(events: { stat: string; value: number; points: number }[], provisional: number): string[] {
  const count = (b: { stat: string; value: number }) => (b.stat === "bonus" ? "" : COUNTED.has(b.stat) ? ` ${b.value}` : b.value > 1 ? ` ×${b.value}` : "");
  return [
    ...events.map((b) => `${STAT[b.stat] ?? b.stat}${count(b)} ${b.points < 0 ? "−" : "+"}${Math.abs(b.points)}`),
    ...(provisional > 0 ? [`Bonus (provisional) +${provisional}`] : []),
  ];
}

/** what a player's week looks like right now, in a few characters */
export function status(p: LivePlayer, matches: Map<number, LiveMatch>): { text: string; live: boolean } {
  const own = p.matches.map((id) => matches.get(id)).filter((m): m is LiveMatch => m != null);
  const playing = own.find((m) => m.state === "live");
  if (playing) return { text: `Live ${playing.minutes}'`, live: true };
  const next = own.find((m) => m.state === "upcoming");
  if (next && p.minutes === 0) return { text: kickoffLabel(next.kickoff), live: false };
  if (p.state === "blank") return { text: "No match", live: false };
  if (p.minutes === 0) return { text: next ? kickoffLabel(next.kickoff) : "Did not play", live: false };
  return { text: next ? `${p.minutes}', ${kickoffLabel(next.kickoff)}` : `${p.minutes}'`, live: false };
}

export function opponents(p: LivePlayer, matches: Map<number, LiveMatch>, clubs: Record<number, Club>) {
  return p.matches
    .map((id) => matches.get(id))
    .filter((m): m is LiveMatch => m != null)
    .map((m) => {
      const home = m.home === p.team;
      const opp = clubs[home ? m.away : m.home]?.short ?? "?";
      const score = m.score ? ` ${home ? m.score[0] : m.score[1]}–${home ? m.score[1] : m.score[0]}` : "";
      return `${opp} (${home ? "H" : "A"})${score}`;
    })
    .join(", ");
}

function Card({ p, club, matches, counting }: { p: LivePlayer; club?: Club; matches: Map<number, LiveMatch>; counting: boolean }) {
  const s = status(p, matches);
  const shown = counting ? p.points * Math.max(1, p.mult) : p.points;
  return (
    <div className="flex w-[4.4rem] flex-col items-center @lg:w-[5.6rem]">
      <span className="relative">
        <PlayerPhoto src={p.photo} name={p.name} glow={club?.colors.glow} size={46} className="@lg:hidden" />
        <PlayerPhoto src={p.photo} name={p.name} glow={club?.colors.glow} size={58} className="@max-lg:hidden" />
        {(p.captain || p.vice) && (
          <span
            className={cn(
              "absolute -top-1 -right-1 grid size-5 place-items-center rounded-full text-[0.65rem] font-bold text-night",
              p.captain ? "bg-armband" : "bg-chalk",
            )}
          >
            {p.captain ? (p.mult === 3 ? "TC" : "C") : "V"}
          </span>
        )}
        {p.sub && (
          <span className={cn("absolute -top-1 -left-1 rounded-sm px-1 text-[0.6rem] font-bold text-night", p.sub === "in" ? "bg-signal" : "bg-flare")}>
            {p.sub === "in" ? "ON" : "OFF"}
          </span>
        )}
      </span>
      <span className="kit w-full truncate rounded-t-[3px] bg-night/90 px-1 pl-2 text-center text-[0.7rem] font-semibold text-chalk" style={{ "--kit": club?.kit } as React.CSSProperties}>
        {p.name}
      </span>
      <span className={cn("num w-full py-0.5 text-center text-[1.05rem] !leading-[1.2] tab", counting ? "bg-chalk text-night" : "bg-stand-2/90 text-chalk-2")}>{shown}</span>
      <span className={cn("w-full truncate rounded-b-[3px] bg-night/80 px-0.5 text-center text-[0.62rem] tab", s.live ? "text-signal" : "text-chalk-2")}>
        {s.live && <span aria-hidden className="mr-0.5 inline-block size-1.5 animate-pulse rounded-full bg-signal align-middle" />}
        {s.text}
      </span>
    </div>
  );
}

export function LivePitch({ view, clubs, matches }: { view: LiveView; clubs: Record<number, Club>; matches: Map<number, LiveMatch> }) {
  const bb = view.chip === "bboost";
  // the pitch shows who counts; the strip beneath, the bench and anyone substituted off
  const onPitch = bb ? view.players.filter((p) => p.position <= 11) : view.players.filter((p) => p.counting);
  const strip = bb ? view.players.filter((p) => p.position > 11) : view.players.filter((p) => !p.counting);
  return (
    <div className="@container overflow-hidden rounded-lg" aria-hidden>
      <div className="turf relative space-y-3 px-1 py-4 @lg:space-y-5 @lg:py-6">
        <div className="absolute inset-x-[12%] top-0 h-[16%] border-x-2 border-b-2 border-white/15" />
        {ORDER.map((pos) => (
          <div key={pos} className="relative flex justify-center gap-1 @lg:gap-3">
            {onPitch
              .filter((p) => p.pos === pos)
              .map((p) => (
                <Card key={p.id} p={p} club={clubs[p.team]} matches={matches} counting />
              ))}
          </div>
        ))}
      </div>
      <div className="flex items-start justify-center gap-1 bg-stand-2 px-1 py-3 @lg:gap-3">
        <span className="self-center pr-1 text-micro text-chalk-3">{bb ? "Bench (boosted)" : "Bench"}</span>
        {strip.map((p) => (
          <Card key={p.id} p={p} club={clubs[p.team]} matches={matches} counting={bb} />
        ))}
      </div>
    </div>
  );
}

/** The reader's FPL ID, saved on the device and shared by every page that needs it. */
export function EntryForm({ id, onChange, onSubmit, busy, label }: { id: string; onChange: (v: string) => void; onSubmit: (ev: React.FormEvent) => void; busy: boolean; label: string }) {
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 rounded-lg bg-stand p-4">
      <label className="min-w-0 flex-1">
        <span className="mb-1 block text-[0.85rem] text-chalk-2">Your FPL ID</span>
        <input
          value={id}
          onChange={(e) => onChange(e.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 1234567"
          className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none"
        />
      </label>
      <button type="submit" disabled={busy} className="min-h-11 rounded-md bg-armband px-5 font-semibold text-night disabled:opacity-60">
        {label}
      </button>
      <p className="w-full text-micro text-chalk-3">
        The number in the address of your Points page: fantasy.premierleague.com/entry/<strong className="text-chalk-2">1234567</strong>/event/16. It stays
        on this device, shared with My team and the planner.
      </p>
    </form>
  );
}

/**
 * Reads again every minute while a match is on; otherwise once, a minute after the next kick-off (if within a day).
 * A tab in the background waits, and catches up when it comes back. `busy` re-arms the timer after each attempt, so
 * that one refusal from FPL does not end the updates.
 */
export function useRefresh(view: { anyLive: boolean; nextKickoff: string | null; updated: string } | null, busy: boolean, refresh: () => void) {
  useEffect(() => {
    if (!view || busy) return;
    let delay: number | null = null;
    if (view.anyLive) delay = 60_000;
    else if (view.nextKickoff) {
      const wait = Date.parse(view.nextKickoff) + 60_000 - Date.now();
      if (wait < 86_400_000) delay = Math.max(wait, 60_000);
    }
    if (delay == null) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") refresh();
    }, delay);
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - Date.parse(view.updated) > 60_000) refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [view, busy, refresh]);
}

/** when the figures were read, when they will be read again, and a button to do it now */
export function UpdatedBar({ view, busy, onRefresh }: { view: { anyLive: boolean; finished: boolean; updated: string }; busy: boolean; onRefresh: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
      <p className="text-micro text-chalk-3" aria-live="polite">
        Updated {clock(view.updated)}
        {view.anyLive ? " · refreshes every minute while matches are on" : view.finished ? "" : " · refreshes at the next kick-off"}
      </p>
      <button
        type="button"
        onClick={onRefresh}
        disabled={busy}
        className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line px-4 text-[0.85rem] text-chalk-2 hover:text-chalk disabled:opacity-60"
      >
        <RefreshCw className={cn("size-4", busy && "animate-spin")} aria-hidden />
        {busy ? "Refreshing" : "Refresh"}
      </button>
    </div>
  );
}
