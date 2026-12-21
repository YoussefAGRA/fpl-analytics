"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Section, Stat } from "@/components/bits";
import { ENTRY_KEY, MyTeam } from "@/components/planner/my-team";
import type { TeamLook } from "@/components/planner/plan-view";
import { Compare } from "@/components/team/compare";
import { NextGameweek } from "@/components/team/next-gameweek";
import { Season } from "@/components/team/season";
import { SquadTable } from "@/components/team/squad-table";
import { applySwaps, bestXI, budgetAfter, horizonPoints, type Fixtures, type Lines, type Lite, type Swap } from "@/components/team/squad";
import type { EntryData } from "@/lib/types";

export type Clubs = Record<number, { short: string; name: string }>;

const noSubscribe = () => () => {};
const rank = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));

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
}) {
  // the last ID used on this device (shared with the planner) pre-fills the field after hydration
  const saved = useSyncExternalStore(noSubscribe, () => window.localStorage.getItem(ENTRY_KEY) ?? "", () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const id = typed ?? saved;
  const [entry, setEntry] = useState<EntryData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const [captainId, setCaptainId] = useState<number | null>(null);
  const [compare, setCompare] = useState<number[]>([]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const pick = (ids: number[]) => ids.map((i) => byId.get(i)).filter((p): p is Lite => p != null);

  async function load(ev?: React.FormEvent) {
    ev?.preventDefault();
    const clean = id.trim();
    if (!/^\d+$/.test(clean)) {
      setError("Enter the number from your FPL points page address, for example 1234567.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/entry/${clean}`);
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      window.localStorage.setItem(ENTRY_KEY, clean);
      setEntry(data);
      setSwaps([]);
      setCaptainId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const base = entry ? pick(entry.squad) : [];
  const squad = entry ? pick(applySwaps(entry.squad, swaps)) : [];
  const weeks = gws.length;
  // a few hundred additions: cheap enough to redo on every render
  const baseTotal = horizonPoints(base, weeks, lines);
  const nowTotal = horizonPoints(squad, weeks, lines);
  const next = bestXI(squad, 0, lines, xiSize);
  const money = entry ? budgetAfter(entry.bank, swaps, byId, entry.sell) : 0;
  const hits = entry ? Math.max(0, swaps.length - entry.ft) * 4 : 0;
  const last = entry?.history?.at(-1);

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
      <form onSubmit={load} className="flex flex-wrap items-end gap-2 rounded-lg bg-stand p-4">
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
          {busy ? "Loading team" : entry ? "Reload" : "Load my team"}
        </button>
        <p className="w-full text-micro text-chalk-3">
          Find it in the address of your Points page: fantasy.premierleague.com/entry/<strong className="text-chalk-2">1234567</strong>/event/14. Only public
          team data is read from FPL; the ID stays on this device and nothing is stored on our side.
        </p>
      </form>

      {live != null && (
        <Link href="/live" className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-signal/40 bg-signal/10 px-4 text-[0.9rem] text-chalk hover:bg-signal/15">
          <span>
            <span aria-hidden className="mr-2 inline-block size-2 animate-pulse rounded-full bg-signal align-middle" />
            Gameweek {live} is being played: follow your points live
          </span>
          <span aria-hidden>→</span>
        </Link>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
          {error}
        </p>
      )}

      {!entry && !error && (
        <p className="mt-4 text-[0.9rem] text-chalk-2" aria-live="polite">
          {busy ? "Reading your team from FPL." : "Load your team to see your best lineup, captain, warnings and season."}
        </p>
      )}

      {entry && (
        <div className="mt-6">
          <div className="rounded-lg bg-stand p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <h2 className="heading truncate text-[1.9rem] text-chalk">{entry.team}</h2>
                <p className="text-[0.85rem] text-chalk-2">
                  {entry.manager}
                  {entry.picks ? `, squad from gameweek ${entry.picks.gw}` : ""}
                </p>
              </div>
              {entry.unknown.length > 0 && <p className="text-[0.8rem] text-armband">{entry.unknown.length} player(s) could not be matched to our data.</p>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Overall rank" value={rank(entry.summary?.rank ?? last?.rank)} />
              <Stat label="Total points" value={entry.summary?.points ?? last?.total ?? "–"} />
              <Stat
                label={last ? `GW${last.gw} points` : "Last gameweek"}
                value={last?.points ?? "–"}
                sub={last?.gw === live ? "so far, still being played" : last?.cost ? `after a ${last.cost}-point hit` : undefined}
              />
              <Stat label="Team value" value={`£${(entry.summary?.value ?? 0).toFixed(1)}m`} sub="market prices, bank included" />
              <Stat label="In the bank" value={`£${entry.bank.toFixed(1)}m`} />
              <Stat label="Free transfers" value={entry.ft} sub="estimated from your history" />
            </div>
          </div>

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
            className="mt-10"
          >
            <MyTeam key={entry.id} preset={entry} teams={teams} riskReady={riskReady} />
          </Section>

          {entry.history && entry.history.length > 0 && <Season history={entry.history} live={live} />}
        </div>
      )}
    </div>
  );
}
