"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section, PageTitle } from "@/components/bits";
import { checkedAt, rememberRanks, useOfficialRanks } from "@/components/official-ranks";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { CHIPS, fmt, LivePitch, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { Standings } from "./standings";
import { GameweekStats } from "./gameweek-stats";
import { TeamBadge } from "@/components/team-badge";
import { kickoffLabel } from "@/lib/format";
import type { LiveView } from "@/lib/live";
import { cn } from "@/lib/utils";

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
  const weeks = view && [...(view.history ?? []), {
    gw: view.gw, points: view.points, cost: view.hits, transfers: view.transfers, chip: view.chip,
    rank: ranks?.rank ?? null, gw_rank: ranks?.rankGw === view.gw ? ranks.gwRank : null,
  }];
  const entry = <EntryBar onSubmit={follow} busy={busy} label="Show live points" onReload={view || !saved ? undefined : () => void fetchLive(saved)} />;

  return (
    <div>
      {!view && <>
        <PageTitle title="Live" sub="Follow your points, automatic substitutions and mini-league. Scores refresh every minute during matches." />
        {entry}
      </>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">{error}</p>}
      {view && c && weeks && <>
        <div className="-mt-3 grid items-start gap-6 lg:mt-0 lg:grid-cols-[1.05fr_1fr] lg:gap-8">
          <section aria-labelledby="live-team" className="min-w-0">
            <div className="mb-2 flex items-center justify-between gap-2 lg:min-h-11">
              <h1 id="live-team" className="heading truncate text-2xl lg:text-3xl">{view.team}</h1>
              <span className="shrink-0 text-sm font-semibold text-chalk-2">
                {view.chip && <span className="mr-2 text-signal">{CHIPS[view.chip] ?? view.chip}</span>}
                {view.anyLive && <span className="mr-1.5 inline-block size-2 rounded-full bg-signal" />}
                GW {view.gw}
              </span>
            </div>
            <div className="rounded-[20px] bg-stand">
              <GameweekStats key={view.id} id={view.id} weeks={weeks} updated={view.updated} incomplete={!view.history} />
              <LivePitch view={view} clubs={clubs} matches={matches} />
            </div>
            <div className="mt-3 flex flex-wrap justify-evenly gap-2 text-sm text-chalk-2" aria-label="Players">
              <span><strong className="text-chalk">{c.done}</strong> played</span>
              <span><strong className="text-signal">{c.live}</strong> playing now</span>
              <span><strong className="text-chalk">{c.upcoming}</strong> still to play</span>
            </div>
            {view.pending && <p className="mt-2 text-xs text-chalk-3">An automatic substitution is waiting for a bench player to play.</p>}
            <details className="mt-2 rounded-lg bg-stand px-4 text-sm text-chalk-2">
              <summary className="min-h-11 cursor-pointer py-3">Season <b>{fmt(view.total)}</b> · Bench <b>{view.benchPoints}</b> · Team details</summary>
              <div className="space-y-2 pb-4">
                <p>{view.manager} · {view.net} points{view.hits ? ` after a ${view.hits}-point hit (${view.points} before it)` : ""}</p>
                <p>Ranks from <span>FPL · checked {checkedAt(ranks)}</span></p>
                <p>Provisional bonus starts after 20 minutes.</p>
                {entry}
              </div>
            </details>
            <UpdatedBar view={view} busy={busy} onRefresh={refresh} />
          </section>
          <Standings key={view.id} view={view} />
        </div>
        <Section title={`Gameweek ${view.gw} matches`} id="live-matches">
          <Matches view={view} clubs={clubs} />
        </Section>
      </>}
    </div>
  );
}
