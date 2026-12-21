"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { Section, Stat } from "@/components/bits";
import { ENTRY_KEY } from "@/components/planner/my-team";
import { PlayerPhoto } from "@/components/player-photo";
import { TeamBadge } from "@/components/team-badge";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LivePlayer, LiveView, Pos } from "@/lib/live";
import type { TeamMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

export type Club = Pick<TeamMeta, "code" | "short" | "name" | "badge" | "colors"> & { kit: string };

const noSubscribe = () => () => {};
const ORDER: Pos[] = ["GKP", "DEF", "MID", "FWD"];
const CHIPS: Record<string, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard", manager: "Assistant Manager" };
const STAT: Record<string, string> = {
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
const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));
const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));

/** what a player's week looks like right now, in a few characters */
function status(p: LivePlayer, matches: Map<number, LiveMatch>): { text: string; live: boolean } {
  const own = p.matches.map((id) => matches.get(id)).filter((m): m is LiveMatch => m != null);
  const playing = own.find((m) => m.state === "live");
  if (playing) return { text: `Live ${playing.minutes}'`, live: true };
  const next = own.find((m) => m.state === "upcoming");
  if (next && p.minutes === 0) return { text: kickoffLabel(next.kickoff), live: false };
  if (p.state === "blank") return { text: "No match", live: false };
  if (p.minutes === 0) return { text: next ? kickoffLabel(next.kickoff) : "Did not play", live: false };
  return { text: next ? `${p.minutes}', ${kickoffLabel(next.kickoff)}` : `${p.minutes}'`, live: false };
}

function opponents(p: LivePlayer, matches: Map<number, LiveMatch>, clubs: Record<number, Club>) {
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
    <div className="flex w-[4.4rem] flex-col items-center sm:w-[5.6rem]">
      <span className="relative">
        <PlayerPhoto src={p.photo} name={p.name} glow={club?.colors.glow} size={46} className="sm:hidden" />
        <PlayerPhoto src={p.photo} name={p.name} glow={club?.colors.glow} size={58} className="max-sm:hidden" />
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

function LivePitch({ view, clubs, matches }: { view: LiveView; clubs: Record<number, Club>; matches: Map<number, LiveMatch> }) {
  const bb = view.chip === "bboost";
  // the pitch shows who counts; the strip beneath, the bench and anyone substituted off
  const onPitch = bb ? view.players.filter((p) => p.position <= 11) : view.players.filter((p) => p.counting);
  const strip = bb ? view.players.filter((p) => p.position > 11) : view.players.filter((p) => !p.counting);
  return (
    <div className="overflow-hidden rounded-lg" aria-hidden>
      <div className="turf relative space-y-3 px-1 py-4 sm:space-y-5 sm:py-6">
        <div className="absolute inset-x-[12%] top-0 h-[16%] border-x-2 border-b-2 border-white/15" />
        {ORDER.map((pos) => (
          <div key={pos} className="relative flex justify-center gap-1 sm:gap-3">
            {onPitch
              .filter((p) => p.pos === pos)
              .map((p) => (
                <Card key={p.id} p={p} club={clubs[p.team]} matches={matches} counting />
              ))}
          </div>
        ))}
      </div>
      <div className="flex items-start justify-center gap-1 bg-stand-2 px-1 py-3 sm:gap-3">
        <span className="self-center pr-1 text-micro text-chalk-3">{bb ? "Bench (boosted)" : "Bench"}</span>
        {strip.map((p) => (
          <Card key={p.id} p={p} club={clubs[p.team]} matches={matches} counting={bb} />
        ))}
      </div>
    </div>
  );
}

function PointsTable({ view, clubs, matches }: { view: LiveView; clubs: Record<number, Club>; matches: Map<number, LiveMatch> }) {
  const groups = [
    { label: "Counting", rows: view.players.filter((p) => p.counting) },
    { label: "Not counting", rows: view.players.filter((p) => !p.counting) },
  ].filter((g) => g.rows.length > 0);
  return (
    <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Points table">
      <table className="w-full min-w-[34rem] text-[0.85rem]">
        <caption className="sr-only">Points player by player, with how they were scored</caption>
        <thead className="text-left text-micro text-chalk-3">
          <tr>
            <th scope="col" className="px-3 py-2 font-normal">Player</th>
            <th scope="col" className="px-2 py-2 font-normal">Match</th>
            <th scope="col" className="px-2 py-2 text-right font-normal">Mins</th>
            <th scope="col" className="px-2 py-2 text-right font-normal">Points</th>
            <th scope="col" className="px-3 py-2 font-normal">How</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.label} className="border-t border-line">
            <tr>
              <th scope="rowgroup" colSpan={5} className="px-3 pt-2 pb-1 text-left text-micro font-normal text-chalk-3">
                {g.label}
              </th>
            </tr>
            {g.rows.map((p) => {
              const s = status(p, matches);
              const how = [
                ...p.breakdown.map((b) => `${STAT[b.stat] ?? b.stat}${b.stat === "minutes" ? ` ${b.value}` : b.value > 1 ? ` ×${b.value}` : ""} ${b.points > 0 ? "+" : ""}${b.points}`),
                ...(p.bonus > 0 ? [`Bonus (provisional) +${p.bonus}`] : []),
              ];
              return (
                <tr key={p.id} className="border-t border-line/60 align-top">
                  <th scope="row" className="px-3 py-2 text-left font-semibold text-chalk">
                    {p.name}
                    <span className="ml-1 font-normal text-chalk-3">
                      {clubs[p.team]?.short} {p.pos}
                      {p.captain ? (p.mult === 3 ? ", triple captain" : ", captain") : p.vice ? ", vice-captain" : ""}
                      {p.sub === "in" ? ", came on" : p.sub === "out" ? ", went off" : ""}
                    </span>
                  </th>
                  <td className="px-2 py-2 text-chalk-2">
                    {opponents(p, matches, clubs) || "No match"}
                    <span className={cn("block text-micro", s.live ? "text-signal" : "text-chalk-3")}>{s.text}</span>
                  </td>
                  <td className="px-2 py-2 text-right tab text-chalk-2">{p.minutes}</td>
                  <td className="px-2 py-2 text-right tab font-semibold text-chalk">
                    {p.counting && p.mult > 1 ? `${p.points} ×${p.mult} = ${p.points * p.mult}` : p.points}
                  </td>
                  <td className="px-3 py-2 text-micro text-chalk-2">{how.length ? how.join(" · ") : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Matches({ view, clubs }: { view: LiveView; clubs: Record<number, Club> }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {view.matches.map((m) => {
        const h = clubs[m.home];
        const a = clubs[m.away];
        const state = m.state === "live" ? `Live ${m.minutes}'` : m.state === "done" ? "Full time" : kickoffLabel(m.kickoff);
        return (
          <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-md bg-stand px-3 py-2">
            <span className="flex min-w-0 items-center gap-2">
              <TeamBadge team={h} size={22} />
              <span className="truncate font-semibold">{h?.short}</span>
            </span>
            <span className="text-center">
              <span className="num block text-[1.3rem] tab">{m.score ? `${m.score[0]}–${m.score[1]}` : "v"}</span>
              <span className={cn("block text-micro", m.state === "live" ? "text-signal" : "text-chalk-3")}>{state}</span>
            </span>
            <span className="flex min-w-0 items-center justify-end gap-2">
              <span className="truncate font-semibold">{a?.short}</span>
              <TeamBadge team={a} size={22} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Live points for the team whose FPL ID is saved on this device (shared with My team and the planner). */
export function LiveBoard({ clubs }: { clubs: Record<number, Club> }) {
  const saved = useSyncExternalStore(noSubscribe, () => window.localStorage.getItem(ENTRY_KEY) ?? "", () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const id = typed ?? saved;
  const [view, setView] = useState<LiveView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchLive = useCallback(async (entryId: string) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/live/${entryId}`, { cache: "no-store" });
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      window.localStorage.setItem(ENTRY_KEY, entryId);
      setView(data as LiveView);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  // a team saved on this device loads by itself
  useEffect(() => {
    const s = window.localStorage.getItem(ENTRY_KEY);
    if (!s || !/^\d+$/.test(s)) return;
    const t = window.setTimeout(() => void fetchLive(s), 0);
    return () => window.clearTimeout(t);
  }, [fetchLive]);

  // every minute while a match is on; otherwise once, a minute after the next kick-off (if within a day)
  useEffect(() => {
    if (!view) return;
    let delay: number | null = null;
    if (view.anyLive) delay = 60_000;
    else if (view.nextKickoff) {
      const wait = Date.parse(view.nextKickoff) + 60_000 - Date.now();
      if (wait < 86_400_000) delay = Math.max(wait, 60_000);
    }
    if (delay == null) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void fetchLive(String(view.id));
    }, delay);
    // back on a tab left in the background: catch up if the figures are more than a minute old
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - Date.parse(view.updated) > 60_000) void fetchLive(String(view.id));
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [view, fetchLive]);

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const clean = id.trim();
    if (!/^\d+$/.test(clean)) {
      setError("Enter the number from your FPL points page address, for example 1234567.");
      return;
    }
    void fetchLive(clean);
  }

  const matches = new Map((view?.matches ?? []).map((m) => [m.id, m]));
  const c = view?.counts;

  return (
    <div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-lg bg-stand p-4">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-[0.85rem] text-chalk-2">Your FPL ID</span>
          <input
            value={id}
            onChange={(e) => setTyped(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 1234567"
            className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none"
          />
        </label>
        <button type="submit" disabled={busy} className="min-h-11 rounded-md bg-armband px-5 font-semibold text-night disabled:opacity-60">
          {busy && !view ? "Loading" : view ? "Show" : "Show live points"}
        </button>
        <p className="w-full text-micro text-chalk-3">
          The number in the address of your Points page: fantasy.premierleague.com/entry/<strong className="text-chalk-2">1234567</strong>/event/16. It stays
          on this device, shared with My team and the planner.
        </p>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
          {error}
        </p>
      )}

      {view && c && (
        <div className="mt-6 space-y-8">
          <section aria-labelledby="live-team" className="rounded-lg bg-stand p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="live-team" className="heading truncate text-[1.7rem] text-chalk">
                  {view.team}
                </h2>
                <p className="text-micro text-chalk-3">
                  {view.manager} · Gameweek {view.gw}
                  {view.chip ? ` · ${CHIPS[view.chip] ?? view.chip}` : ""}
                  {view.finished ? " · all matches played" : ""}
                </p>
              </div>
              <div className="text-right">
                <div className="num text-[3.6rem] leading-none text-armband tab">{view.net}</div>
                <div className="mt-1 text-micro text-chalk-2">
                  {view.hits ? `points, after a ${view.hits}-point hit (${view.points} before it)` : "points this gameweek"}
                </div>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Season total" value={fmt(view.total)} sub="as it stands" />
              <Stat label="Overall rank" value={fmt(view.rank)} sub="official, updated by FPL" />
              <Stat label="Gameweek rank" value={fmt(view.gwRank)} sub="official, updated by FPL" />
              <Stat label="Bench" value={String(view.benchPoints)} sub={view.chip === "bboost" ? "boosted: counted above" : "points not counting"} />
            </div>
            <p className="mt-5 flex flex-wrap gap-2 text-[0.85rem]" aria-label="Players">
              <span className="rounded-full bg-stand-2 px-3 py-1 text-chalk-2">
                <strong className="text-chalk">{c.done}</strong> played
              </span>
              <span className="rounded-full bg-signal/15 px-3 py-1 text-chalk-2">
                <strong className="text-signal">{c.live}</strong> playing now
              </span>
              <span className="rounded-full bg-stand-2 px-3 py-1 text-chalk-2">
                <strong className="text-chalk">{c.upcoming}</strong> still to play
              </span>
            </p>
            {view.pending && (
              <p className="mt-3 text-micro text-chalk-3">
                A starter who did not play waits for a bench player who still can: the substitution is settled once that bench player has played.
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <p className="text-micro text-chalk-3" aria-live="polite">
                Updated {clock(view.updated)}
                {view.anyLive ? " · refreshes every minute while matches are on" : view.finished ? "" : " · refreshes at the next kick-off"}
              </p>
              <button
                type="button"
                onClick={() => void fetchLive(String(view.id))}
                disabled={busy}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line px-4 text-[0.85rem] text-chalk-2 hover:text-chalk disabled:opacity-60"
              >
                <RefreshCw className={cn("size-4", busy && "animate-spin")} aria-hidden />
                {busy ? "Refreshing" : "Refresh"}
              </button>
            </div>
          </section>

          <LivePitch view={view} clubs={clubs} matches={matches} />

          <Section title="Points, player by player" sub="FPL's own breakdown. Bonus marked provisional comes from the bonus points system while FPL has not added it yet." id="live-points">
            <PointsTable view={view} clubs={clubs} matches={matches} />
          </Section>

          <Section title={`Gameweek ${view.gw} matches`} id="live-matches">
            <Matches view={view} clubs={clubs} />
          </Section>
        </div>
      )}
    </div>
  );
}
