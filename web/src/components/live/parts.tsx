"use client";

// Pieces shared by the Live page (lot 8) and the mini-leagues (lot 9).
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { PitchBoard, PitchCard } from "@/components/pitch-card";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LivePlayer, LiveView, Pos } from "@/lib/live";
import type { TeamMeta } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Fixture, PlayerDialog, Returns, remaining, scoring } from "./player-returns";

export { scoring, STAT } from "./player-returns";
export type Club = Pick<TeamMeta, "code" | "short" | "name" | "badge" | "colors"> & { kit: string };

const ORDER: Pos[] = ["GKP", "DEF", "MID", "FWD"];
export const CHIPS: Record<string, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard", manager: "Assistant Manager" };
export const CHIP_SHORT: Record<string, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC", manager: "AM" };
export const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));
export const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));

/** what a player's week looks like right now, in a few characters */
export function status(p: LivePlayer, matches: Map<number, LiveMatch>): { text: string; live: boolean } {
  const own = p.matches.map((id) => matches.get(id)).filter((m): m is LiveMatch => m != null);
  const playing = own.find((m) => m.state === "live");
  if (playing) {
    const minutes = p.appearance?.minutes ?? (own.length === 1 ? p.minutes : 0);
    const live = p.appearance?.active ?? (minutes > 0 && playing.minutes <= minutes + 2);
    return { text: `${live ? "Live " : ""}${minutes}'`, live };
  }
  const next = own.find((m) => m.state === "upcoming");
  if (next && p.minutes === 0) return { text: kickoffLabel(next.kickoff), live: false };
  if (p.state === "blank") return { text: "No match", live: false };
  if (p.minutes === 0) return { text: next ? kickoffLabel(next.kickoff) : "Did not play", live: false };
  return { text: next ? `${p.minutes}', ${kickoffLabel(next.kickoff)}` : `${p.minutes}'`, live: false };
}

function playedOpponents(p: LivePlayer, matches: Map<number, LiveMatch>, clubs: Record<number, Club>) {
  return p.matches
    .map((id) => matches.get(id))
    .filter((m): m is LiveMatch => m != null && m.state !== "upcoming")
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
  const [selected, setSelected] = useState<number | null>(null);
  const player = view.players.find((p) => p.id === selected);
  const card = (p: LivePlayer) => {
    const time = status(p, matches);
    const fixtures = remaining(p, matches, clubs);
    // In a double gameweek keep any points already earned beside the remaining fixture.
    const waiting = fixtures.length > 0 && p.state !== "live" && !p.minutes && !p.points;
    const next = fixtures[waiting ? 1 : 0];
    const points = p.counting ? p.points * Math.max(1, p.mult) : p.points;
    return (
      <PitchCard
        key={p.id}
        name={p.name}
        photo={p.photo}
        kit={clubs[p.team]?.kit}
        value={points}
        armband={p.captain ? (p.mult === 3 ? "TC" : "C") : p.vice ? "V" : undefined}
        change={p.sub === "in" ? "On" : p.sub === "out" ? "Off" : undefined}
        badges={<Returns player={p} />}
        fixture={waiting ? <Fixture match={fixtures[0]} /> : undefined}
        status={{ live: time.live, text: p.state === "live" ? time.text : next ? <Fixture match={next} /> : waiting ? fixtures[0].time : time.text }}
        onInspect={() => setSelected(p.id)}
        description={[p.name, p.pos, playedOpponents(p, matches, clubs), p.captain ? (p.mult === 3 ? "triple captain" : "captain") : p.vice ? "vice-captain" : "",
          p.sub === "in" ? "came on" : p.sub === "out" ? "went off" : "", !fixtures.length || p.state === "live" ? time.text : "",
          `${points} points${p.counting ? "" : " on bench"}`, ...scoring(p.breakdown, p.bonus),
          ...fixtures.map((m) => m.description)].filter(Boolean).join(", ")}
      />
    );
  };
  return (
    <>
      <PitchBoard
        live
        rows={ORDER.map((pos) => onPitch.filter((p) => p.pos === pos).map(card))}
        bench={strip.map(card)}
        boosted={bb}
      />
      {player && <PlayerDialog player={player} fixtures={remaining(player, matches, clubs)}
        opponents={playedOpponents(player, matches, clubs)} time={status(player, matches).text} close={() => setSelected(null)} />}
    </>
  );
}

const LIVE_SECONDS = 15;

/** Check for delayed starts, final corrections and rollover even between matches. */
export function useRefresh(view: { anyLive: boolean; nextKickoff: string | null; updated: string } | null,
  busy: boolean, refresh: () => void, livePage = false) {
  useEffect(() => {
    if (!view || busy) return;
    const interval = livePage ? LIVE_SECONDS * 1000 : 60_000;
    const kickoff = view.nextKickoff ? Date.parse(view.nextKickoff) : NaN;
    const untilStart = kickoff + 5000 - Date.now();
    const idle = livePage ? 300_000 : Infinity;
    const delay = view.anyLive ? interval : Number.isFinite(untilStart)
      ? Math.min(idle, untilStart > 0 ? untilStart : interval) : idle;
    const visible = () => document.visibilityState === "visible" && navigator.onLine;
    let overdue = false;
    const timer = Number.isFinite(delay) && delay < 86_400_000
      ? window.setTimeout(() => { if (visible()) refresh(); else overdue = true; }, delay) : undefined;
    const onShow = () => {
      if (visible() && (overdue || Date.now() - Date.parse(view.updated) >= interval)) refresh();
    };
    const online = () => { if (visible()) refresh(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("online", online);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("online", online);
    };
  }, [view, busy, refresh, livePage]);
}

/** when the figures were read, when they will be read again, and a button to do it now */
export function UpdatedBar({ view, busy, onRefresh, livePage }: { livePage?: boolean; view: { anyLive: boolean; finished: boolean; updated: string }; busy: boolean; onRefresh: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
      <p className="text-xs text-chalk-3" aria-live="polite">
        {livePage ? "Checked" : "Updated"} {clock(view.updated)}
        {view.anyLive ? livePage ? ` · every ${LIVE_SECONDS}s during matches` : " · refreshes every minute while matches are on"
          : view.finished ? livePage ? " · checking for corrections" : "" : " · refreshes at the next kick-off"}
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
