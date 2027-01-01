"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section, Stat } from "@/components/bits";
import { EntryBar, saveEntry, useEntry } from "@/components/entry";
import { rememberList, rememberTable, savedAt, savedList, savedTable } from "./recovery";
import { Compare } from "@/components/leagues/compare";
import { LeagueTable } from "@/components/leagues/league-table";
import { MatchFeed } from "@/components/leagues/match-feed";
import { fmt, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { LitPanel } from "@/components/stage";
import { LEAGUE_KEY, type LeagueList, type LeagueTeam, type LeagueView } from "@/lib/league";

const NO_ANSWER = "The FPL website did not answer. Try again shortly.";

class LeagueError extends Error {
  constructor(message: string, readonly permanent: boolean) { super(message); }
}

async function read<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) throw new LeagueError(data?.error ?? NO_ANSWER, r.status === 400 || r.status === 404);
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
  const [retryList, setRetryList] = useState(false);
  const [retryTable, setRetryTable] = useState(false);
  // only the latest request may write: a slow answer for the league just left must not replace the new one
  const latest = useRef(0);

  const fetchLeague = useCallback(async (leagueId: number, entry: number) => {
    const turn = ++latest.current;
    setBusy(true);
    try {
      const v = await read<LeagueView>(`/api/league/${leagueId}?entry=${entry}`);
      if (turn !== latest.current) return;
      if (v.id !== leagueId || !Array.isArray(v.teams)) throw new Error(NO_ANSWER);
      rememberTable(entry, v);
      setView(v);
      setRetryTable(false);
      setError(null);
    } catch (err) {
      if (turn !== latest.current) return;
      const recover = !(err instanceof LeagueError && err.permanent);
      setRetryTable(recover);
      const backup = recover ? savedTable(entry, leagueId) : null;
      setView(current => recover && current?.id === leagueId ? current : backup);
      setError(err instanceof LeagueError ? err.message : NO_ANSWER);
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, []);

  const fetchList = useCallback(
    async (entry: string, restore = false) => {
      const turn = ++latest.current;
      setBusy(true);
      try {
        let l: LeagueList;
        try {
          l = await read<LeagueList>(`/api/leagues/${entry}`);
          if (turn !== latest.current) return false;
          if (l.id !== Number(entry) || !Array.isArray(l.leagues)) throw new Error(NO_ANSWER);
          rememberList(l);
          setRetryList(false);
        } catch (err) {
          if (turn !== latest.current) return false;
          const recover = restore && !(err instanceof LeagueError && err.permanent);
          if (restore) setRetryList(recover);
          const backup = recover ? savedList(entry) : null;
          if (!backup) {
            if (restore) { setList(null); setLeague(null); setView(null); setRetryTable(false); }
            setError(err instanceof LeagueError ? err.message : NO_ANSWER);
            return false;
          }
          l = backup;
        }
        setList(l);
        let last = 0;
        try { last = Number(window.localStorage.getItem(LEAGUE_KEY)); } catch { /* Storage is optional. */ }
        const first = l.leagues.find((x) => x.id === last) ?? l.leagues[0];
        setLeague(first?.id ?? null);
        setView(current => current?.id === first?.id && current?.me === l.id ? current : null);
        setRival(null);
        setRetryTable(false);
        setError(null);
        if (first) await fetchLeague(first.id, l.id);
        return true;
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
    const t = window.setTimeout(() => void fetchList(saved, true), 0);
    return () => window.clearTimeout(t);
  }, [saved, fetchList]);

  const entry = list?.id;
  const refresh = useCallback(() => {
    if (league != null && entry != null) void fetchLeague(league, entry);
  }, [league, entry, fetchLeague]);
  useRefresh(view, busy || retryList || retryTable, refresh);
  const retry = useCallback(() => {
    if (retryList && saved) void fetchList(saved, true);
    else refresh();
  }, [retryList, saved, fetchList, refresh]);

  useEffect(() => {
    if (busy || (!retryList && !retryTable)) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible") retry();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [busy, retryList, retryTable, retry]);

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
    try { window.localStorage.setItem(LEAGUE_KEY, String(leagueId)); } catch { /* Storage is optional. */ }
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
      <EntryBar onSubmit={follow} busy={busy} label="Show my leagues" onReload={list || !saved ? undefined : () => void fetchList(saved, true)} />

      {(error || retryList) && (
        <p role="alert" className="mt-4 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error ?? "Showing your saved league list."} {retryTable && view && savedAt(view)}
          {(retryList || retryTable) && <button className="btn-2 ml-2" type="button" disabled={busy} onClick={retry}>Retry</button>}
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
            <UpdatedBar view={view} busy={busy} onRefresh={retry} />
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

          {view.matches.length > 0 && <MatchFeed view={view} me={me} clubs={clubs} />}
        </div>
      )}
    </div>
  );
}
