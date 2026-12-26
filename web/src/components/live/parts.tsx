"use client";

// Pieces shared by the Live page (lot 8) and the mini-leagues (lot 9).
import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { PitchBoard, PitchCard } from "@/components/pitch-card";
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

export function LivePitch({ view, clubs, matches }: { view: LiveView; clubs: Record<number, Club>; matches: Map<number, LiveMatch> }) {
  const bb = view.chip === "bboost";
  // the pitch shows who counts; the strip beneath, the bench and anyone substituted off
  const onPitch = bb ? view.players.filter((p) => p.position <= 11) : view.players.filter((p) => p.counting);
  const strip = bb ? view.players.filter((p) => p.position > 11) : view.players.filter((p) => !p.counting);
  const card = (p: LivePlayer) => (
    <PitchCard
      key={p.id}
      name={p.name}
      photo={p.photo}
      kit={clubs[p.team]?.kit}
      value={p.counting ? p.points * Math.max(1, p.mult) : p.points}
      armband={p.captain ? (p.mult === 3 ? "TC" : "C") : p.vice ? "V" : undefined}
      change={p.sub === "in" ? "On" : p.sub === "out" ? "Off" : undefined}
      status={status(p, matches)}
      description={[p.name, p.pos, opponents(p, matches, clubs), p.captain ? (p.mult === 3 ? "triple captain" : "captain") : p.vice ? "vice-captain" : "",
        p.sub === "in" ? "came on" : p.sub === "out" ? "went off" : "", status(p, matches).text,
        p.counting ? `${p.points * p.mult} points` : `${p.points} points on bench`].filter(Boolean).join(", ")}
    />
  );
  return (
    <PitchBoard
      live
      rows={ORDER.map((pos) => onPitch.filter((p) => p.pos === pos).map(card))}
      bench={strip.map(card)}
      boosted={bb}
    />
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
      <p className="text-xs text-chalk-3" aria-live="polite">
        Updated {clock(view.updated)}
        {view.anyLive ? " · refreshes every minute while matches are on" : view.finished ? "" : " · refreshes at the next kick-off"}
      </p>
      <button
        type="button"
        onClick={onRefresh}
        disabled={busy}
        className="btn-2 disabled:opacity-60"
      >
        <RefreshCw className={cn("size-4", busy && "animate-spin")} aria-hidden />
        {busy ? "Refreshing" : "Refresh"}
      </button>
    </div>
  );
}
