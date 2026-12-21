"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Section, Stat } from "@/components/bits";
import { Compare } from "@/components/leagues/compare";
import { LeagueTable } from "@/components/leagues/league-table";
import { MatchFeed } from "@/components/leagues/match-feed";
import { EntryForm, fmt, UpdatedBar, useRefresh, type Club } from "@/components/live/parts";
import { ENTRY_KEY } from "@/components/planner/my-team";
import type { LeagueList, LeagueTeam, LeagueView } from "@/lib/league";

const LEAGUE_KEY = "fpl-edge:league";
const noSubscribe = () => () => {};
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
  const saved = useSyncExternalStore(noSubscribe, () => window.localStorage.getItem(ENTRY_KEY) ?? "", () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const id = typed ?? saved;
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
        if (turn !== latest.current) return;
        window.localStorage.setItem(ENTRY_KEY, entry);
        setList(l);
        setView(null);
        setRival(null);
        setError(null);
        const last = Number(window.localStorage.getItem(LEAGUE_KEY));
        const first = l.leagues.find((x) => x.id === last) ?? l.leagues[0];
        setLeague(first?.id ?? null);
        if (first) await fetchLeague(first.id, l.id);
      } catch (err) {
        if (turn === latest.current) setError((err as Error).message);
      } finally {
        if (turn === latest.current) setBusy(false);
      }
    },
    [fetchLeague],
  );

  // a team saved on this device loads by itself
  useEffect(() => {
    const s = window.localStorage.getItem(ENTRY_KEY);
    if (!s || !/^\d+$/.test(s)) return;
    const t = window.setTimeout(() => void fetchList(s), 0);
    return () => window.clearTimeout(t);
  }, [fetchList]);

  const entry = list?.id;
  const refresh = useCallback(() => {
    if (league != null && entry != null) void fetchLeague(league, entry);
  }, [league, entry, fetchLeague]);
  useRefresh(view, busy, refresh);

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const clean = id.trim();
    if (!/^\d+$/.test(clean)) {
      setError("Enter the number from your FPL points page address, for example 1234567.");
      return;
    }
    void fetchList(clean);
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
      <EntryForm id={id} onChange={setTyped} onSubmit={submit} busy={busy} label={busy && !list ? "Loading" : list ? "Show" : "Show my leagues"} />

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
          {error}
        </p>
      )}

      {list && groups.length > 0 && (
        <label className="mt-4 block rounded-lg bg-stand p-4">
          <span className="mb-1 block text-[0.85rem] text-chalk-2">League</span>
          <select value={league ?? ""} onChange={(e) => choose(Number(e.target.value))} className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk">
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
      {list && groups.length === 0 && <p className="mt-4 text-[0.9rem] text-chalk-2">{list.team} plays in no classic league yet.</p>}
      {busy && !view && (
        <p className="mt-6 text-[0.9rem] text-chalk-2" role="status">
          Reading every team of the league from FPL…
        </p>
      )}

      {view && (
        <div className="mt-6 space-y-8">
          <section aria-labelledby="league-name" className="rounded-lg bg-stand p-4 md:p-5">
            <h2 id="league-name" className="heading text-[1.7rem] break-words text-chalk">
              {view.name}
            </h2>
            <p className="text-micro text-chalk-3">
              Gameweek {view.gw} · {view.more ? "the first 50 teams" : `${view.teams.length} team${view.teams.length === 1 ? "" : "s"}`}
              {view.start > 1 ? ` · counts from gameweek ${view.start}` : ""}
              {view.finished ? " · all matches played" : ""}
            </p>
            {me && (
              <>
                <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Stat label="Your position" value={fmt(me.liveRank ?? me.rank)} sub={me.liveRank == null ? "official, updated by FPL" : "as it stands"} />
                  <Stat label="Your gameweek" value={String(me.net)} sub={view.average == null ? undefined : `league average ${view.average.toFixed(1)}${me.hits ? `, before your ${me.hits}-point hit` : ""}`} />
                  <Stat label="Your total" value={fmt(me.total)} sub="as it stands" />
                  <Stat label="Still to come" value={String(me.counts.live + me.counts.upcoming)} sub={`${me.counts.live} playing now, ${me.counts.upcoming} to play`} />
                </div>
                <p className="mt-4 text-[0.95rem] text-chalk">
                  <span className="font-semibold">{me.team}</span>: {standing(view, me)}.
                </p>
              </>
            )}
            <UpdatedBar view={view} busy={busy} onRefresh={refresh} />
          </section>

          {view.teams.length === 0 ? (
            <p className="text-[0.9rem] text-chalk-2">FPL has not published this league&apos;s table yet: it appears once the teams have played a gameweek.</p>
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
