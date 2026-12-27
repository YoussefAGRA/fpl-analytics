"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Section, Stat } from "@/components/bits";
import { GameweekStats } from "@/components/live/gameweek-stats";
import { checkedAt, RankStat, rememberRanks, useOfficialRanks } from "@/components/official-ranks";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { MyTeam } from "@/components/planner/my-team";
import type { TeamLook } from "@/components/planner/plan-view";
import { AskAI } from "@/components/team/ask-ai";
import { Compare } from "@/components/team/compare";
import { NextGameweek } from "@/components/team/next-gameweek";
import { Season } from "@/components/team/season";
import { LitPanel } from "@/components/stage";
import { SquadTable } from "@/components/team/squad-table";
import { applySwaps, bestXI, budgetAfter, horizonPoints, type Fixtures, type Lines, type Lite, type Swap } from "@/components/team/squad";
import type { EntryData } from "@/lib/types";

export type Clubs = Record<number, { short: string; name: string }>;

export function TeamDashboard({
  players,
  teams,
  clubs,
  fixtures,
  gws,
  lines,
  xiSize,
  clubLimit,
  riskReady,
  live,
  madeAt,
  deadline,
}: {
  players: Lite[];
  teams: TeamLook;
  clubs: Clubs;
  fixtures: Fixtures;
  gws: number[];
  lines: Lines;
  xiSize: number;
  clubLimit: number;
  riskReady: boolean;
  /** the gameweek being played, if its matches are not all finished */
  live: number | null;
  /** when the projections were made, and the next deadline (ISO) */
  madeAt: string;
  deadline: string;
}) {
  const saved = useEntry();
  const [entry, setEntry] = useState<EntryData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const [captainId, setCaptainId] = useState<number | null>(null);
  const [compare, setCompare] = useState<number[]>([]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const pick = (ids: number[]) => ids.map((i) => byId.get(i)).filter((p): p is Lite => p != null);

  /** the ID whose team is on screen: coming back to the page must not undo the what-if swaps */
  const loaded = useRef<string | null>(null);
  const load = useCallback(async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/entry/${id}`);
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      loaded.current = id;
      saveEntry(id);
      rememberRanks(data.id, data.summary);
      setEntry(data);
      setSwaps([]);
      setCaptainId(null);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  // the team saved on this device loads by itself, and again when the ID changes on another page
  useEffect(() => {
    if (!saved || loaded.current === saved) return;
    const t = window.setTimeout(() => void load(saved), 0);
    return () => window.clearTimeout(t);
  }, [saved, load]);

  const base = entry ? pick(entry.squad) : [];
  const squad = entry ? pick(applySwaps(entry.squad, swaps)) : [];
  const weeks = gws.length;
  // a few hundred additions: cheap enough to redo on every render
  const baseTotal = horizonPoints(base, weeks, lines);
  const nowTotal = horizonPoints(squad, weeks, lines);
  const next = bestXI(squad, 0, lines, xiSize);
  const money = entry ? budgetAfter(entry.bank, swaps, byId, entry.sell) : 0;
  const hits = entry ? Math.max(0, swaps.length - entry.ft) * 4 : 0;
  const ranks = useOfficialRanks(entry?.id, entry?.summary);
  const history = entry?.history?.map((h) =>
    h.gw === ranks?.rankGw ? { ...h, rank: ranks.rank, gw_rank: ranks.gwRank } : h,
  );
  const last = history?.at(-1);

  function toggleCompare(pid: number) {
    setCompare((c) => (c.includes(pid) ? c.filter((x) => x !== pid) : c.length >= 3 ? [...c.slice(1), pid] : [...c, pid]));
  }
  function removeSwap(k: number) {
    // a later swap that sold the player this one brought in goes too
    const drop = new Set([k]);
    const gone = new Set([swaps[k].in]);
    for (let j = k + 1; j < swaps.length; j++) {
      if (gone.has(swaps[j].out)) {
        drop.add(j);
        gone.add(swaps[j].in);
      }
    }
    setSwaps(swaps.filter((_, j) => !drop.has(j)));
  }

  return (
    <div>
      <EntryBar onSubmit={load} busy={busy} label="Load my team" onReload={() => saved && void load(saved)} />

      {live != null && (
        <Link href="/live" className="mt-3 flex min-h-14 items-center justify-between gap-3 rounded-[1.75rem] bg-stand px-5 py-2 text-base text-chalk hover:bg-stand-2">
          <span>
            <span aria-hidden className="mr-2 inline-block size-2 rounded-full bg-signal align-middle" />
            Gameweek {live} is being played: follow your points live
          </span>
          <ArrowRight className="size-4 shrink-0 text-chalk-3" aria-hidden />
        </Link>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {!entry && !error && (
        <p className="mt-4 text-base text-chalk-2" aria-live="polite">
          {busy ? "Reading your team from FPL." : saved === "" ? "Your best lineup, captain, warnings and season appear here." : ""}
        </p>
      )}

      {entry && (
        <div className="mt-6">
          <LitPanel labelledby="team-h" lit={next.captain ? teams[next.captain.team]?.kit : undefined} photo={next.captain?.photo}>
            <h2 id="team-h" className="heading max-w-[62%] text-4xl wrap-break-word text-chalk lg:max-w-none lg:text-6xl">
              {entry.team}
            </h2>
            <p className="mt-3 max-w-[60%] text-base text-chalk-2 lg:max-w-none">
              {entry.manager}
              {entry.picks ? `, squad from gameweek ${entry.picks.gw}` : ""}
            </p>
            {next.captain && (
              <p className="mt-1 max-w-[60%] text-base text-chalk-2 lg:max-w-none">
                Best captain for gameweek {gws[0]}: <span className="font-semibold text-chalk">{next.captain.name}</span>
              </p>
            )}
            {entry.unknown.length > 0 && <p className="mt-2 text-sm text-chalk">{entry.unknown.length} player(s) could not be matched to our data.</p>}
            {history && last && (
              <div className="mt-6 rounded-lg bg-stand">
                <div className="flex flex-wrap justify-between gap-1 px-3 pt-3 text-xs text-chalk-2">
                  <strong>GW {last.gw}</strong>
                  {ranks && <span>FPL · checked {checkedAt(ranks)}</span>}
                </div>
                <GameweekStats key={entry.id} id={entry.id} weeks={history} />
              </div>
            )}
            <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4">
              {!last && <RankStat ranks={ranks} />}
              <Stat label="Total points" value={entry.summary?.points ?? last?.total ?? "–"} />
              <Stat label="Team value" value={`£${(entry.summary?.value ?? 0).toFixed(1)}m`} sub="market prices, bank included" />
              <Stat label="In the bank" value={`£${entry.bank.toFixed(1)}m`} />
              <Stat label="Free transfers" value={entry.ft} sub="estimated from your history" />
            </div>
            <div className="mt-6">
              {/* a reload can change the squad and the budget: the plan inside starts again with them */}
              {!busy && (
                <AskAI
                  key={entry.id}
                  entry={entry}
                  squad={base}
                  pool={players}
                  swaps={swaps}
                  compare={compare}
                  gws={gws}
                  fixtures={fixtures}
                  clubs={clubs}
                  lines={lines}
                  xiSize={xiSize}
                  clubLimit={clubLimit}
                  madeAt={madeAt}
                  deadline={deadline}
                  onChoose={() => {
                    const field = document.querySelector<HTMLElement>("#compare input");
                    field?.focus({ preventScroll: true });
                    document.getElementById("compare")?.scrollIntoView({ block: "start" });
                  }}
                />
              )}
            </div>
          </LitPanel>

          <NextGameweek
            entry={entry}
            gw={gws[0]}
            lineup={next}
            squad={squad}
            base={base}
            changed={swaps.length > 0}
            lines={lines}
            xiSize={xiSize}
            teams={teams}
            byId={byId}
            captainId={captainId}
            onCaptain={setCaptainId}
          />

          <SquadTable
            squad={squad}
            pool={players}
            gws={gws}
            fixtures={fixtures}
            clubs={clubs}
            clubLimit={clubLimit}
            money={money}
            sell={entry.sell}
            swaps={swaps}
            byId={byId}
            compare={compare}
            onCompare={toggleCompare}
            onSwap={(s) => setSwaps([...swaps, s])}
            onRemoveSwap={removeSwap}
            onReset={() => setSwaps([])}
            totals={{ base: baseTotal, now: nowTotal, hits, ft: entry.ft }}
          />

          <Compare ids={compare} pool={players} byId={byId} gws={gws} fixtures={fixtures} clubs={clubs} onToggle={toggleCompare} onClear={() => setCompare([])} />

          <Section
            title="Transfers and chips"
            sub="The optimiser searches every legal squad for the best transfers over the next gameweeks, then, if you ask, the best weeks for your chips. It plans from your real squad, without the what-if swaps above."
            className="mt-12 lg:mt-16"
          >
            {/* A reload can change the squad, budget or available chips even for the same FPL ID. */}
            {!busy && <MyTeam key={entry.id} preset={entry} teams={teams} riskReady={riskReady} />}
          </Section>

          {history && history.length > 0 && <Season history={history} live={live} />}
        </div>
      )}
    </div>
  );
}
