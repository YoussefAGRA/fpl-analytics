"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section, Stat } from "@/components/bits";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { Compare } from "@/components/leagues/compare";
import { LeagueTable } from "@/components/leagues/league-table";
import { MatchFeed } from "@/components/leagues/match-feed";
import { fmt, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { LitPanel } from "@/components/stage";
import type { LeagueList, LeagueTeam, LeagueView } from "@/lib/league";

const LEAGUE_KEY = "fpl-edge:league";
const NO_ANSWER = "The FPL website did not answer. Try again shortly.";

async function read<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const data = await r.json().catch(() => ({ error: NO_ANSWER }));
  if (!r.ok) throw new Error(data.error ?? NO_ANSWER);
  return data as T;
}

const points = (n: number) => `${fmt(n)} point${n === 1 ? "" : "s"}`;

/** where the reader stands, in words: the lead, or what is missing to the team above and to the leader */
function standing(view: LeagueView, me: LeagueTeam): string {
  if (me.liveRank == null) return "outside the fifty teams shown";
  const others = view.teams.filter((t) => t.id !== me.id);
  if (others.length === 0) return "the only team so far";
  const above = others.filter((t) => t.total > me.total);
  if (above.length === 0) {
    const second = Math.max(...others.map((t) => t.total));
    return second === me.total ? "level at the top" : `${points(me.total - second)} clear`;
  }
  const next = Math.min(...above.map((t) => t.total)) - me.total;
  const leader = Math.max(...above.map((t) => t.total)) - me.total;
  return next === leader ? `${points(leader)} behind the leader` : `${points(next)} behind the next team, ${fmt(leader)} behind the leader`;
}

/** The mini-leagues of the team whose FPL ID is saved on this device, as the gameweek stands (lot 9). */
export function LeagueBoard({ clubs }: { clubs: Record<number, Club> }) {
  const [list, setList] = useState<LeagueList | null>(null);
  const [league, setLeague] = useState<number | null>(null);
  const [view, setView] = useState<LeagueView | null>(null);
  const [rival, setRival] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // only the latest request may write: a slow answer for the league just left must not replace the new one
  const latest = useRef(0);

  const fetchLeague = useCallback(async (leagueId: number, entry: number) => {
    const turn = ++latest.current;
    setBusy(true);
    try {
      const v = await read<LeagueView>(`/api/league/${leagueId}?entry=${entry}`);
      if (turn !== latest.current) return;
      setView(v);
      setError(null);
    } catch (err) {
      if (turn === latest.current) setError((err as Error).message);
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, []);

  const fetchList = useCallback(
    async (entry: string) => {
      const turn = ++latest.current;
      setBusy(true);
      try {
        const l = await read<LeagueList>(`/api/leagues/${entry}`);
        if (turn !== latest.current) return false;
        setList(l);
        setView(null);
        setRival(null);
        setError(null);
        const last = Number(window.localStorage.getItem(LEAGUE_KEY));
        const first = l.leagues.find((x) => x.id === last) ?? l.leagues[0];
        setLeague(first?.id ?? null);
        if (first) await fetchLeague(first.id, l.id);
        return true;
      } catch (err) {
        if (turn === latest.current) setError((err as Error).message);
        return false;
      } finally {
        if (turn === latest.current) setBusy(false);
      }
    },
    [fetchLeague],
  );

  // the team saved on this device loads by itself, and again when the ID changes on another page
  const saved = useEntry();
  const fresh = useRef<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    if (fresh.current === saved) {
      fresh.current = null; // this page has just loaded it from the form
      return;
    }
    const t = window.setTimeout(() => void fetchList(saved), 0);
    return () => window.clearTimeout(t);
  }, [saved, fetchList]);

  const entry = list?.id;
  const refresh = useCallback(() => {
    if (league != null && entry != null) void fetchLeague(league, entry);
  }, [league, entry, fetchLeague]);
  useRefresh(view, busy, refresh);

  async function follow(id: string) {
    const ok = await fetchList(id);
    if (ok && id !== saved) {
      fresh.current = id;
      saveEntry(id);
    }
    return ok;
  }

  function choose(leagueId: number) {
    if (!list) return;
    window.localStorage.setItem(LEAGUE_KEY, String(leagueId));
    setLeague(leagueId);
    setView(null);
    setRival(null);
    void fetchLeague(leagueId, list.id);
  }

  const me = view ? ([...view.teams, ...(view.outside ? [view.outside] : [])].find((t) => t.id === view.me) ?? null) : null;
  const groups = [
    { label: "Your leagues", rows: list?.leagues.filter((l) => !l.open) ?? [] },
    { label: "FPL's own leagues", rows: list?.leagues.filter((l) => l.open) ?? [] },
  ].filter((g) => g.rows.length > 0);

  return (
    <div>
      <EntryBar onSubmit={follow} busy={busy} label="Show my leagues" onReload={list || !saved ? undefined : () => void fetchList(saved)} />

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {list && groups.length > 0 && (
        <label className="mt-3 block rounded-lg bg-stand p-4">
          <span className="mb-1 block text-base text-chalk-2">League</span>
          <select value={league ?? ""} onChange={(e) => choose(Number(e.target.value))} className="min-h-11 w-full rounded-md bg-stand-2 px-4 text-chalk sm:max-w-96">
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.rows.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.teams ? ` (${fmt(l.teams)} team${l.teams === 1 ? "" : "s"})` : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {list && groups.length === 0 && <p className="mt-4 text-base text-chalk-2">{list.team} plays in no classic league yet.</p>}
      {busy && !view && (
        <p className="mt-6 text-base text-chalk-2" role="status">
          Reading every team of the league from FPL…
        </p>
      )}

      {view && (
        <div className="mt-6 space-y-10 lg:space-y-14">
          <LitPanel labelledby="league-name">
            <h2 id="league-name" className="heading text-3xl break-words text-chalk lg:text-4xl">
              {view.name}
            </h2>
            <p className="mt-1 text-sm text-chalk-2">
              Gameweek {view.gw}, {view.more ? "the first 50 teams" : `${view.teams.length} team${view.teams.length === 1 ? "" : "s"}`}
              {view.start > 1 ? `, counts from gameweek ${view.start}` : ""}
              {view.finished ? ", all matches played" : ""}
            </p>
            {me && (
              <div className="mt-6 grid gap-x-12 gap-y-7 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-end">
                <div>
                  <div className="num -ml-[0.04em] text-7xl text-white lg:text-8xl">{fmt(me.liveRank ?? me.rank)}</div>
                  <p className="mt-3 text-sm text-chalk-2">{me.liveRank == null ? "your position, official, updated by FPL" : "your position as it stands"}</p>
                </div>
                <div>
                  <p className="mb-6 text-lg text-chalk">
                    <span className="font-semibold">{me.team}</span>: {standing(view, me)}.
                  </p>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <Stat label="Your gameweek" value={String(me.net)} sub={view.average == null ? undefined : `league average ${view.average.toFixed(1)}${me.hits ? `, before your ${me.hits}-point hit` : ""}`} />
                    <Stat label="Your total" value={fmt(me.total)} sub="as it stands" />
                    <Stat label="Still to come" value={String(me.counts.live + me.counts.upcoming)} sub={`${me.counts.live} playing now, ${me.counts.upcoming} to play`} />
                  </div>
                </div>
              </div>
            )}
            <UpdatedBar view={view} busy={busy} onRefresh={refresh} />
          </LitPanel>

          {view.teams.length === 0 ? (
            <p className="text-base text-chalk-2">FPL has not published this league&apos;s table yet: it appears once the teams have played a gameweek.</p>
          ) : (
            <Section
              title="Live table"
              sub={`Totals with this gameweek's points as they stand, hits deducted. The arrow compares with the end of the last gameweek.${view.more ? " FPL gives fifty teams at a time: positions are among those shown." : ""}`}
              id="league-table"
            >
              <LeagueTable view={view} me={me} rival={rival} onCompare={me ? (t) => setRival(t) : null} />
            </Section>
          )}

          {me && rival != null && <Compare key={`${league}-${rival}`} me={me.id} rival={rival} updated={view.updated} clubs={clubs} onClose={() => setRival(null)} />}

          <MatchFeed view={view} me={me} clubs={clubs} />
        </div>
      )}
    </div>
  );
}
