"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { useOfficialRanks } from "@/components/official-ranks";
import type { LeagueTeam } from "@/lib/league";
import type { LiveView } from "@/lib/live";
import { GameweekStats } from "./gameweek-stats";
import { CHIPS, fmt, LivePitch, type Club } from "./parts";
import styles from "./score.module.css";

type Clubs = Record<number, Club>;

export function LiveSquad({ view, clubs }: { view: LiveView; clubs: Clubs }) {
  const ranks = useOfficialRanks(view.id, view);
  const weeks = [...(view.history ?? []), {
    gw: view.gw, points: view.points, cost: view.hits, transfers: view.transfers, chip: view.chip,
    rank: ranks?.rank ?? null, gw_rank: ranks?.rankGw === view.gw ? ranks.gwRank : null,
  }];
  return (
    <div className="rounded-[20px] bg-stand">
      <GameweekStats id={view.id} weeks={weeks} updated={view.updated} incomplete={!view.history} />
      <LivePitch view={view} clubs={clubs} matches={new Map(view.matches.map((m) => [m.id, m]))} />
    </div>
  );
}

/** Inspect a league entry without changing the saved team or its shared rank data. */
export function LeagueSquad({ team, own, clubs, close, inline }: {
  inline: boolean; team: LeagueTeam; own: LiveView; clubs: Clubs; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const title = useId();
  const [remote, setRemote] = useState<LiveView | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const mine = team.id === own.id;
  const view = mine ? own : remote?.gw === own.gw ? remote : null;

  useLayoutEffect(() => {
    if (inline) {
      back.current?.focus({ preventScroll: true });
      back.current?.scrollIntoView({ block: "start" });
      return;
    }
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [inline]);

  // A cold lookup may take longer than a pitch refresh. Only a team change,
  // gameweek change or closing the sheet should cancel the current request.
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [team.id, own.gw, mine]);
  useEffect(() => {
    if (mine || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(`/api/live/${team.id}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]), cache: "no-store" });
        if (!response.ok) throw new Error();
        const result: LiveView = await response.json();
        if (result.id !== team.id || result.gw !== own.gw) throw new Error();
        if (!signal.aborted) { setRemote(result); setFailed(false); }
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (pending.current === controller) pending.current = null;
      }
    }
    void load();
  }, [mine, team.id, own.gw, own.updated, retry]);

  const content = (
    <>
      {failed && <div role="status" className="flex items-center justify-between gap-3 py-4 text-sm text-chalk-2">
        {view ? "Refresh failed. Showing the last squad." : "This squad is unavailable."}
        <button type="button" className="btn-2" onClick={() => { setFailed(false); setRetry(retry + 1); }}>Retry</button>
      </div>}
      {!view && !failed && <p role="status" className="py-8 text-center text-chalk-2">Loading squad…</p>}
      {view && <>
        <LiveSquad view={view} clubs={clubs} />
        <div className="mt-3 flex flex-wrap justify-evenly gap-2 text-sm text-chalk-2">
          {view.chip && <b className="text-signal">{CHIPS[view.chip] ?? view.chip}</b>}
          <span>Season <b className="text-chalk">{fmt(view.total)}</b></span>
          <span>Bench <b className="text-chalk">{view.benchPoints}</b></span>
          <span>To start <b className="text-chalk">{view.counts.upcoming}</b></span>
        </div>
      </>}
    </>
  );

  if (inline) return (
    <section aria-labelledby={title} data-comparison
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target as HTMLElement).closest("dialog")) close();
      }}>
      <div className="mb-2 flex h-11 items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={title} className="heading truncate text-2xl">{team.team}</h2>
          <p className="truncate text-xs text-chalk-2">{team.manager} · GW {own.gw}</p>
        </div>
        <button ref={back} type="button" onClick={close} className="btn-2 shrink-0 scroll-mt-20">
          <ArrowLeft size={16} aria-hidden /> Standings
        </button>
      </div>
      {content}
    </section>
  );

  return (
    <dialog ref={ref} className={`${styles.dialog} ${styles.squad}`} aria-labelledby={title}
      onCancel={(e) => { if (e.target === e.currentTarget) close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <header>
          <div className="min-w-0 flex-1 pl-1">
            <h2 id={title} className="heading truncate text-xl">{team.team}</h2>
            <p className="truncate text-xs text-chalk-2">{team.manager}</p>
          </div>
          <span className="text-sm font-semibold text-chalk-2">GW {own.gw}</span>
          <button type="button" aria-label="Close squad" onClick={close}><X size={21} /></button>
        </header>
        <div className={styles.content}>
          {content}
        </div>
      </div>
    </dialog>
  );
}
