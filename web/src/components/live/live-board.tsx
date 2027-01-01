"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { PullRefresh } from "./pull-refresh";
import { Section, PageTitle } from "@/components/bits";
import { checkedAt, rememberRanks, useOfficialRanks } from "@/components/official-ranks";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { CHIPS, clock, fmt, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { lastLive, LiveLoadError, loadLive, rememberLive } from "./load";
import { RANK_SECONDS, useLiveRanks } from "./use-live-ranks";
import { Standings } from "./standings";
import { LiveSquad } from "./live-squad";
import styles from "./score.module.css";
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
  const saved = useEntry();
  const [loaded, setView] = useState<LiveView | null>(null);
  const view = saved && loaded?.id === Number(saved) ? loaded : null;
  const [restoring, setRestoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [retry, setRetry] = useState<{ id: string; failures: number; delay: number } | null>(null);
  const recovering = !!saved && retry?.id === saved;
  const request = useRef<{ id: string; controller: AbortController } | null>(null);
  useEffect(() => () => {
    request.current?.controller.abort();
    request.current = null;
  }, []);
  const fetchLive = useCallback(async (entryId: string, manual = false, restore = false) => {
    if (request.current?.id === entryId) return false;
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { id: entryId, controller };
    setBusy(true);
    if (restore) {
      const backup = lastLive(entryId);
      setRestoring(!!backup);
      setView(backup);
      setError(null);
    }
    try {
      const data = await loadLive(entryId, {
        signal: controller.signal, refresh: manual,
      });
      if (controller.signal.aborted) return false;
      if (data.leaguesUnavailable) data.leagues = lastLive(entryId)?.leagues ?? [];
      rememberRanks(data.id, data);
      rememberLive(data);
      setView(data);
      setRetry(null);
      setError(null);
      return true;
    } catch (err) {
      if (controller.signal.aborted) return false;
      const status = err instanceof LiveLoadError ? err.status : 0;
      const permanent = status === 400 || status === 404;
      const throttled = err instanceof LiveLoadError && [403,429].includes(err.upstream ?? status);
      if (permanent) {
        setView(current => current?.id === Number(entryId) ? null : current);
      } else {
        const cached = lastLive(entryId);
        if (cached) setView(current => current?.id === cached.id ? current : cached);
      }
      setRetry(prev => {
        if (permanent) return null;
        const failures = prev?.id === entryId ? prev.failures + 1 : 1;
        const delay = throttled ? 60_000 : Math.min(60_000, 4000 * 2 ** (failures - 1));
        return { id: entryId, failures, delay };
      });
      setError(err instanceof TypeError || (err as Error).name === "TimeoutError"
        ? "Couldn’t reach FPL. Check your connection and try again." : (err as Error).message);
      return false;
    } finally {
      if (request.current?.controller === controller) {
        request.current = null;
        setBusy(false);
        setRestoring(false);
      }
    }
  }, []);

  // the team saved on this device loads by itself, and again when the ID changes on another page
  const fresh = useRef<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    if (fresh.current === saved) {
      fresh.current = null; // this page has just loaded it from the form
      return;
    }
    const t = window.setTimeout(() => void fetchLive(saved, false, true), 0);
    return () => window.clearTimeout(t);
  }, [saved, fetchLive]);

  // Own the retry clock even between matches, when regular polling can
  // sleep for five minutes. Never race the normal refresh or a team change.
  useEffect(() => {
    if (busy || !saved || !retry || retry.id !== saved) return;
    const resume = () => {
      if (navigator.onLine && document.visibilityState === "visible") void fetchLive(saved);
    };
    const timer = window.setTimeout(resume, retry.delay);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [busy, retry, saved, fetchLive]);

  const viewId = view?.id;
  const ranks = useOfficialRanks(viewId, view);
  const refresh = useCallback(() => {
    if (viewId != null) void fetchLive(String(viewId));
  }, [viewId, fetchLive]);
  const checkRanks = useLiveRanks(viewId, view?.gw, view?.anyLive && !recovering && !restoring);
  const manual = useCallback(() => {
    const id = viewId == null ? saved : String(viewId);
    void checkRanks(true);
    if (id) void fetchLive(id, true);
  }, [viewId, saved, fetchLive, checkRanks]);
  useRefresh(view, busy || recovering, refresh, true);

  async function follow(id: string) {
    const ok = await fetchLive(id);
    if (ok && id !== saved) {
      fresh.current = id;
      saveEntry(id);
    }
    return ok;
  }

  const c = view?.counts;
  const entry = <EntryBar onSubmit={follow} busy={busy} label="Show live points" onReload={view || !saved ? undefined : () => void fetchLive(saved)} />;

  return (
    <div>
      {!busy && (view || saved) && <PullRefresh refresh={manual} />}
      {!view && <>
        <PageTitle title="Live" sub="Follow your points, automatic substitutions and mini-league. Scores refresh automatically during matches." />
        {entry}
      </>}
      {restoring && view && <p role="status" className="mb-4 text-sm text-chalk-2">Updating saved GW{view.gw} scores…</p>}
      {error && <p role="alert" className={cn("my-4 rounded-lg px-4 py-3 text-sm text-chalk", recovering ? "bg-stand" : "bg-flare/16")}>
        {(!recovering || !view) && error} {recovering && view && <>Showing GW{view.gw} scores saved {new Date(view.updated).toLocaleString("en-GB", {
          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
        })}. </>}
        {recovering && "Retrying automatically."}
      </p>}
      {view && c && <>
        <div className={cn(styles.boards, "-mt-3 grid items-start gap-6 lg:mt-0 lg:grid-cols-2 lg:gap-8")}>
          <section aria-labelledby="live-team" className="min-w-0">
            <div className="mb-2 flex items-center justify-between gap-2 lg:min-h-11">
              <h1 id="live-team" className="heading mr-auto truncate text-2xl lg:text-3xl">{view.team}</h1>
              <span className="shrink-0 text-sm font-semibold text-chalk-2">
                {view.chip && <span className="mr-2 text-signal">{CHIPS[view.chip] ?? view.chip}</span>}
                {!recovering && !restoring && view.anyLive && <span className="mr-1.5 inline-block size-2 rounded-full bg-signal" />}
                GW {view.gw}
              </span>
              <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full bg-stand text-chalk-2 hover:text-chalk max-lg:-my-1.5"
                aria-label="Refresh live scores and ranks" onClick={manual} disabled={busy}>
                <RefreshCw aria-hidden size={17} className={busy ? "animate-spin text-signal" : ""} />
              </button>
            </div>
            <LiveSquad key={view.id} view={view} clubs={clubs} />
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
            <UpdatedBar view={view} busy={busy} onRefresh={manual} livePage />
            <p className="mt-1 text-xs text-chalk-3">{view.anyLive ? <>Checking FPL ranks every {RANK_SECONDS}s · Last checked {ranks?.rankCheckedAt ? clock(ranks.rankCheckedAt) : "–"}</> : "Official ranks update when FPL publishes them."}</p>
          </section>
          <Standings key={view.id} view={view} clubs={clubs} />
        </div>
        <Section title={`Gameweek ${view.gw} matches`} id="live-matches">
          <Matches view={view} clubs={clubs} />
        </Section>
      </>}
    </div>
  );
}
