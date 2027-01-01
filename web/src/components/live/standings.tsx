"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { rememberTable, savedAt, savedTable } from "@/components/leagues/recovery";
import { useLeagueSort } from "@/components/leagues/use-league-sort";
import { ChevronRight } from "lucide-react";
import { LEAGUE_KEY, type LeagueTeam, type LeagueView } from "@/lib/league";
import type { LiveView } from "@/lib/live";
import { advanceFeed, type Feed } from "@/lib/impact";
import { useOfficialRanks } from "@/components/official-ranks";
import { Impact, Importance } from "./impact";
import { LeagueSquad } from "./live-squad";
import { CHIP_SHORT, CHIPS, fmt, type Club } from "./parts";
import styles from "./score.module.css";

// Match the Live page's two-column breakpoint, including when a window is resized.
const wideScreen = () => window.matchMedia("(min-width: 64rem)");
function watchWidth(change: () => void) {
  const media = wideScreen();
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

export function Standings({ view, clubs }: { view: LiveView; clubs: Record<number, Club> }) {
  const ranks = useOfficialRanks(view.id, view);
  const [panel, setPanel] = useState("Standings");
  const [selected, setSelected] = useState<LeagueTeam | null>(null);
  const wide = useSyncExternalStore(watchWidth, () => wideScreen().matches, () => false);
  const comparing = wide && selected != null && selected.id !== view.id;
  const opener = useRef<HTMLButtonElement | null>(null);
  const open: OpenTeam = (team, button) => {
    opener.current = button;
    setSelected(team);
  };
  useLayoutEffect(() => {
    if (selected || !opener.current) return;
    opener.current.focus({ preventScroll: true });
    opener.current.scrollIntoView({ block: "nearest" });
    opener.current = null;
  }, [selected]);

  const [preferred, setPreferred] = useState(() => {
    try { return Number(window.localStorage.getItem(LEAGUE_KEY)); }
    catch { return 0; }
  });
  const league = view.leagues.find((l) => l.id === preferred) ?? view.leagues[0];
  return (
    <div className="min-w-0">
      <section aria-labelledby="live-league" hidden={comparing}>
        <div className="mb-2 flex items-center justify-between">
          <h2 id="live-league" className="heading text-2xl lg:text-3xl">{panel === "Importance" ? "Worldwide" : "Mini-league"}</h2>
          <Link href="/leagues" className="inline-flex min-h-11 items-center text-sm font-semibold text-chalk-2 hover:text-chalk">
            All leagues <ChevronRight size={16} aria-hidden />
          </Link>
        </div>
        <div className="overflow-hidden rounded-xl bg-stand">
          <div role="group" aria-label="Live view" className="grid grid-cols-3 border-b border-line px-2">
            {["Standings", "Importance", "My feed"].map(name => (
              <button key={name} type="button" aria-pressed={panel === name} onClick={() => setPanel(name)}
                className="min-h-11 cursor-pointer border-b-2 border-transparent text-sm font-semibold text-chalk-3 hover:text-chalk aria-pressed:border-chalk aria-pressed:text-chalk">
                {name}
              </button>
            ))}
          </div>
          {panel === "Importance" && <Importance key={view.gw} id={view.id} gw={view.gw} rank={ranks?.rank} live={view.anyLive} clubs={clubs} />}
          {league ? <div hidden={panel === "Importance"}>
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
            {view.leagues.length > 1 ? (
              <select aria-label="Mini-league" value={league.id} onChange={(e) => {
                setPreferred(Number(e.target.value));
                try { window.localStorage.setItem(LEAGUE_KEY, e.target.value); } catch { /* Storage is optional. */ }
              }} className="min-h-11 min-w-0 truncate rounded-lg bg-stand-2 px-3 text-base font-semibold">
                {view.leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            ) : <h3 className="min-w-0 truncate py-2 font-semibold">{league.name}</h3>}
            <span className="shrink-0 text-xs font-semibold text-chalk-2">GW {view.gw}</span>
          </div>
          <Table key={`${league.id}-${view.gw}`} league={league.id} entry={view.id} gw={view.gw} updated={view.updated} open={open} wide={wide} clubs={clubs} panel={panel} />
        </div> : panel !== "Importance" && <p className="rounded-xl bg-stand p-5 text-sm text-chalk-2">{view.leaguesUnavailable ? "League list temporarily unavailable." : "No classic mini-leagues found for this team."}</p>}
        </div>
      </section>
      {selected && <LeagueSquad inline={comparing} key={selected.id} team={selected} own={view} clubs={clubs} close={() => setSelected(null)} />}
    </div>
  );
}

type OpenTeam = (team: LeagueTeam, button: HTMLButtonElement) => void;

function Table({ league, entry, gw, updated, open, wide, clubs, panel }: { panel: string; clubs: Record<number, Club>; wide: boolean; league: number; entry: number; gw: number; updated: string; open: OpenTeam }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [backup, setBackup] = useState<LeagueView | null>(null);
  const data = feed?.data ?? backup;
  const sort = useLeagueSort();

  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const blockedUntil = useRef(0);
  // A failed squad refresh need not prevent standings from recovering.
  useEffect(() => {
    if (!error || blockedUntil.current === Infinity) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) setRetry(n => n + 1);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [error]);
  // A cold league can take longer than the next pitch refresh. Let it finish.
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [league, entry, gw]);
  useEffect(() => {
    if (pending.current || Date.now() < blockedUntil.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    async function load() {
      try {
        const r = await fetch(`/api/league/${league}?entry=${entry}&summary=1`, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), cache: "no-store" });
        const result = await r.json();
        if (signal.aborted) return;
        if (r.status === 404 || r.status === 400) {
          blockedUntil.current = Infinity;
          setFeed(null);
          setBackup(null);
          setError(result.error || "Standings unavailable.");
          return;
        }
        if ([403, 429].includes(result.failure?.status ?? r.status)) blockedUntil.current = Date.now() + 60_000;
        if (!r.ok || (result.id != null && result.id !== league) || result.gw !== gw || !Array.isArray(result.teams)) throw new Error(result.error || "Standings are updating.");
        rememberTable(entry, result);
        setFeed(previous => advanceFeed(previous, result));
        setBackup(null);
        setError(null);
      } catch (e) {
        if (signal.aborted) return;
        setBackup(savedTable(entry, league, gw));
        setError(e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError) ? e.message : "Standings unavailable.");
      } finally {
        if (pending.current === controller) pending.current = null;
      }
    }
    void load();
  }, [entry, league, gw, updated, retry]);
  return (
    <>
      {error && <div role="status" className="flex items-center justify-between gap-3 p-4 text-sm text-chalk-2">
        <span>{error} {data && savedAt(data)}</span>
        <button type="button" className="btn-2" onClick={() => { blockedUntil.current = 0; setRetry(retry + 1); }}>Retry</button>
      </div>}
      {!data && !error && <p role="status" className="p-5 text-sm text-chalk-2">Loading standings…</p>}
      {backup && !feed && panel === "My feed" && <p className="p-4 text-sm">Match updates will resume when FPL reconnects.</p>}
      {feed && panel === "My feed" && <Impact feed={feed} clubs={clubs} />}
      {data && panel === "Standings" && <>
        <div className={styles.league}>
          <table>
            <caption className="sr-only">{data.name} live standings</caption>
            <thead><tr>
              {sort.header("rank", "#", { ascending: true, label: "League position" })}
              <th scope="col" aria-sort={sort.direction("team") ?? sort.direction("captain")}>
                <div className={styles.teamSort}>
                  {sort.button("team", "Team", { ascending: true })}
                  {sort.button("captain", "Captain", { ascending: true, label: "Captain" })}
                </div>
              </th>
              {sort.header("live", <>In<br/>play</>, { label: "In play" })}
              {sort.header("upcoming", <>To<br/>start</>, { label: "To start" })}
              {sort.header("net", <>GW<br/>net</>, { label: "GW net" })}
              {sort.header("monthTotal", data.month?.slice(0, 3) ?? "Month", { title: data.month ?? "Month" })}
              {sort.header("total", "Total")}
            </tr></thead>
            <tbody>
              {sort.sorted(data.teams, data.outside, true).map((t) => <Row key={t.id} team={t} mine={t.id === entry} inline={wide && t.id !== entry} open={open} />)}
            </tbody>
          </table>
        </div>
        {data.teams.length === 0 && <p className="p-4 text-sm text-chalk-2">No teams ranked yet.</p>}
        <div className="space-y-1 border-t border-line px-4 py-3 text-xs text-chalk-3">
          <p>Tap a team to view its squad, transfers and history.</p>
          <p><span className={styles.band}>C</span> Captain still to start · GW net includes hits</p>
          {data.more && <p>Live positions cover the first 50 teams.{data.outside && " Your position is FPL’s official rank."}</p>}
          {data.start > 1 && <p>League totals start in GW{data.start}.</p>}
          {data.teams.some((t) => t.monthTotal == null) && <p>– means FPL hasn’t supplied a figure.</p>}
        </div>
      </>}
    </>
  );
}

function Row({ team: t, mine, open, inline }: { inline?: boolean; team: LeagueTeam; mine: boolean; open: OpenTeam }) {
  const rank = t.liveRank ?? t.rank;
  const delta = rank && t.lastRank ? t.lastRank - rank : 0;
  return (
    <tr data-mine={mine || undefined} data-outside={t.liveRank == null || undefined}>
      <td>{fmt(rank)}
        {delta !== 0 && <small className={delta > 0 ? "text-signal" : "text-[#ff818a]"}>{delta > 0 ? "↑" : "↓"}{Math.abs(delta)}</small>}
      </td>
      <th scope="row">
        <button type="button" className={styles.openTeam} aria-haspopup={inline ? undefined : "dialog"} onClick={(e) => open(t, e.currentTarget)}>
          <span className={styles.identity}>
            {mine && <span className="sr-only">Your team, </span>}
            <bdi>{t.team}</bdi> <span>· <bdi>{t.manager}</bdi></span>
          </span>
          <span className={styles.captain}>
            {t.captain?.upcoming && <span className={styles.band} aria-label="Captain still to start" role="img">C</span>}
            {t.read ? t.captain?.name ?? "–" : <span title="Picks unavailable"><span aria-hidden>–</span><span className="sr-only">Picks unavailable</span></span>}
          </span>
        </button>
      </th>
      <td>{t.read ? t.counts.live : "–"}</td>
      <td>{t.read ? t.counts.upcoming : "–"}</td>
      <td className={styles.net}>
        {t.read ? t.net : "–"}
        {t.chip && <strong title={CHIPS[t.chip]}>{CHIP_SHORT[t.chip] ?? t.chip}</strong>}
      </td>
      <td>{fmt(t.monthTotal)}</td>
      <td>{fmt(t.total)}</td>
    </tr>
  );
}
