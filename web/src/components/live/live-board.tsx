"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section, Stat } from "@/components/bits";
import { RankStat, rememberRanks, useOfficialRanks } from "@/components/official-ranks";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { CHIPS, fmt, LivePitch, opponents, scoring, status, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { LitPanel } from "@/components/stage";
import { TeamBadge } from "@/components/team-badge";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LiveView } from "@/lib/live";
import { cn } from "@/lib/utils";


function PointsTable({ view, clubs, matches }: { view: LiveView; clubs: Record<number, Club>; matches: Map<number, LiveMatch> }) {
  const groups = [
    { label: "Counting", rows: view.players.filter((p) => p.counting) },
    { label: "Not counting", rows: view.players.filter((p) => !p.counting) },
  ].filter((g) => g.rows.length > 0);
  return (
    <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Points table">
      <table className="w-full text-base sm:min-w-[34rem]">
        <caption className="sr-only">Points player by player, with how they were scored</caption>
        <thead className="text-left text-xs text-chalk-3">
          <tr>
            <th scope="col" className="px-3 py-2 font-normal">Player</th>
            <th scope="col" className="px-2 py-2 font-normal">Match</th>
            <th scope="col" className="hidden px-2 py-2 text-right font-normal sm:table-cell">Mins</th>
            <th scope="col" className="py-2 pr-3 pl-2 text-right font-normal sm:pr-2">Points</th>
            <th scope="col" className="hidden px-3 py-2 font-normal sm:table-cell">How</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.label} className="border-t border-line">
            <tr>
              <th scope="rowgroup" colSpan={5} className="px-3 pt-2 pb-1 text-left text-xs font-normal text-chalk-3">
                {g.label}
              </th>
            </tr>
            {g.rows.map((p) => {
              const s = status(p, matches);
              const how = scoring(p.breakdown, p.bonus);
              return (
                <tr key={p.id} className="border-t border-line/60 align-top">
                  <th scope="row" className="px-3 py-2 text-left font-semibold text-chalk">
                    {p.name}
                    <span className="ml-1 font-normal text-chalk-3">
                      {clubs[p.team]?.short} {p.pos}
                      {p.captain ? (p.mult === 3 ? ", triple captain" : ", captain") : p.vice ? ", vice-captain" : ""}
                      {p.sub === "in" ? ", came on" : p.sub === "out" ? ", went off" : ""}
                    </span>
                    <span className="block text-xs font-normal text-chalk-2 sm:hidden">{how.length ? how.join(" · ") : null}</span>
                  </th>
                  <td className="px-2 py-2 whitespace-nowrap text-chalk-2">
                    {opponents(p, matches, clubs) || "No match"}
                    <span className={cn("block text-xs", s.live ? "text-signal" : "text-chalk-3")}>{s.text}</span>
                  </td>
                  <td className="hidden px-2 py-2 text-right tab text-chalk-2 sm:table-cell">{p.minutes}</td>
                  <td className="py-2 pr-3 pl-2 text-right font-semibold whitespace-nowrap tab text-chalk sm:pr-2">
                    {p.counting && p.mult > 1 ? `${p.points} ×${p.mult} = ${p.points * p.mult}` : p.points}
                  </td>
                  <td className="hidden px-3 py-2 text-xs text-chalk-2 sm:table-cell">{how.length ? how.join(" · ") : "–"}</td>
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
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {view.matches.map((m) => {
        const h = clubs[m.home];
        const a = clubs[m.away];
        const state = m.state === "live" ? `Live ${m.minutes}'` : m.state === "done" ? "Full time" : kickoffLabel(m.kickoff);
        return (
          <li
            key={m.id}
            className="versus grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-lg px-4 py-3"
            style={{ "--home": h?.kit, "--away": a?.kit } as React.CSSProperties}
          >
            <span className="flex min-w-0 items-center gap-2">
              <TeamBadge team={h} size={32} />
              <span className="truncate font-semibold">{h?.short}</span>
            </span>
            <span className="text-center">
              <span className="num block text-2xl">{m.score ? `${m.score[0]}–${m.score[1]}` : "v"}</span>
              <span className={cn("block text-xs", m.state === "live" ? "font-semibold text-signal" : "text-chalk-2")}>{state}</span>
            </span>
            <span className="flex min-w-0 items-center justify-end gap-2">
              <span className="truncate font-semibold">{a?.short}</span>
              <TeamBadge team={a} size={32} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Live points for the team whose FPL ID is saved on this device. */
export function LiveBoard({ clubs }: { clubs: Record<number, Club> }) {
  const [view, setView] = useState<LiveView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchLive = useCallback(async (entryId: string) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/live/${entryId}`, { cache: "no-store" });
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      rememberRanks(data.id, data);
      setView(data as LiveView);
      setError(null);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  // the team saved on this device loads by itself, and again when the ID changes on another page
  const saved = useEntry();
  const fresh = useRef<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    if (fresh.current === saved) {
      fresh.current = null; // this page has just loaded it from the form
      return;
    }
    const t = window.setTimeout(() => void fetchLive(saved), 0);
    return () => window.clearTimeout(t);
  }, [saved, fetchLive]);

  const viewId = view?.id;
  const ranks = useOfficialRanks(viewId, view);
  const refresh = useCallback(() => {
    if (viewId != null) void fetchLive(String(viewId));
  }, [viewId, fetchLive]);
  useRefresh(view, busy, refresh);

  async function follow(id: string) {
    const ok = await fetchLive(id);
    if (ok && id !== saved) {
      fresh.current = id;
      saveEntry(id);
    }
    return ok;
  }

  const matches = new Map((view?.matches ?? []).map((m) => [m.id, m]));
  const c = view?.counts;
  // the light and the cut-out of the panel: whoever wears the armband
  const captain = view?.players.find((p) => p.captain);

  return (
    <div>
      <EntryBar onSubmit={follow} busy={busy} label="Show live points" onReload={view || !saved ? undefined : () => void fetchLive(saved)} />

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {view && c && (
        <div className="mt-6 space-y-10 lg:space-y-14">
          <LitPanel labelledby="live-team" lit={captain && clubs[captain.team]?.kit} photo={captain?.photo}>
            <h2 id="live-team" className="heading max-w-[58%] text-3xl wrap-break-word text-chalk lg:max-w-none lg:text-4xl">
              {view.team}
            </h2>
            <p className="mt-2 max-w-[58%] text-sm text-chalk-2 lg:max-w-none">
              {view.manager}, gameweek {view.gw}
              {view.chip ? `, ${CHIPS[view.chip] ?? view.chip}` : ""}
              {view.finished ? ", all matches played" : ""}
            </p>
            <div className="num mt-6 -ml-[0.04em] text-8xl text-white">{view.net}</div>
            <p className="mt-3 text-sm text-chalk-2">
              {view.hits ? `points, after a ${view.hits}-point hit (${view.points} before it)` : "points this gameweek"}
              {captain ? `. Captain: ${captain.name}` : ""}
            </p>
            <div className="mt-7 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Season total" value={fmt(view.total)} sub="as it stands" />
              <RankStat ranks={ranks} />
              <RankStat ranks={ranks} gw={view.gw} />
              <Stat label="Bench" value={String(view.benchPoints)} sub={view.chip === "bboost" ? "boosted: counted above" : "points not counting"} />
            </div>
            <p className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-base text-chalk-2" aria-label="Players">
              <span>
                <strong className="text-chalk">{c.done}</strong> played
              </span>
              <span>
                <strong className="text-signal">{c.live}</strong> playing now
              </span>
              <span>
                <strong className="text-chalk">{c.upcoming}</strong> still to play
              </span>
            </p>
            {view.pending && (
              <p className="mt-3 text-xs text-chalk-3">
                A starter who did not play waits for a bench player who still can: the substitution is settled once that bench player has played.
              </p>
            )}
            <UpdatedBar view={view} busy={busy} onRefresh={refresh} />
          </LitPanel>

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
