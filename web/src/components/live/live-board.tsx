"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Section, Stat } from "@/components/bits";
import { CHIPS, EntryForm, fmt, LivePitch, opponents, scoring, status, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { ENTRY_KEY } from "@/components/planner/my-team";
import { TeamBadge } from "@/components/team-badge";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LiveView } from "@/lib/live";
import { cn } from "@/lib/utils";

const noSubscribe = () => () => {};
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

  const viewId = view?.id;
  const refresh = useCallback(() => {
    if (viewId != null) void fetchLive(String(viewId));
  }, [viewId, fetchLive]);
  useRefresh(view, busy, refresh);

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
      <EntryForm id={id} onChange={setTyped} onSubmit={submit} busy={busy} label={busy && !view ? "Loading" : view ? "Show" : "Show live points"} />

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
            <UpdatedBar view={view} busy={busy} onRefresh={refresh} />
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
