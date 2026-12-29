import { worldSwing, type World, type WorldPlayer } from "@/lib/world";
import { useEffect, useState } from "react";
import { TeamBadge } from "@/components/team-badge";
import { changes, type Feed, type ImpactRow } from "@/lib/impact";
import { clock, STAT, type Club } from "./parts";

type Clubs = Record<number, Club>;
const tone = (n: number) => Math.abs(n) < 1e-8 ? "text-chalk-2" : n > 0 ? "text-signal" : "text-[#ff818a]";
function signed(n: number, digits = 1) {
  const value = Math.abs(n).toFixed(digits);
  return Number(value) === 0 ? value : (n > 0 ? "+" : "−") + value;
}

const modes = { one: "+1 pt", goal: "Goal", assist: "Assist", ten: "+10 pts", without: "GW so far" };
type Mode = keyof typeof modes;
type PlaceRow = { player: WorldPlayer; delta: number; points: number };

function PlaceList({ title, rows, clubs, mode }: { title: string; rows: PlaceRow[]; clubs: Clubs; mode: Mode }) {
  if (!rows.length) return null;
  const items = rows.map(({ player: p, delta, points }) => {
    const role = [p.bench ? "Bench" : "Not owned", "Your XI", "Captain", "Triple captain"][p.mine];
    const fixture = p.remaining[0];
    const rounded = Number(Math.abs(delta).toPrecision(2));
    return <li key={p.id} className="flex items-center gap-2.5 border-t border-line py-2.5">
      <TeamBadge team={clubs[p.team]} size={26} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold wrap-anywhere">{p.name}</div>
        <div className="text-xs text-chalk-2">{role} · {points} pts
          {mode !== "without" && fixture && <> · {fixture.state === "live" ? "Live" : fixture.state === "waiting" ? "Waiting" : "vs"} {clubs[fixture.opponent]?.short}</>}
        </div>
      </div>
      <strong className={`text-right tabular-nums ${tone(delta)}`}>{delta > 0 ? "+" : "−"}{rounded.toLocaleString("en-GB")}</strong>
    </li>;
  });
  return <>
    <h3 className="py-3 text-sm font-semibold">{title}</h3>
    <ul>{items.slice(0, 5)}</ul>
    {items.length > 5 && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm text-chalk-2">Show {items.length - 5} more</summary>
      <ul>{items.slice(5)}</ul>
    </details>}
  </>;
}

export function Importance({ id, gw, live, rank, clubs }: { id: number; gw: number; live: boolean; rank?: number | null; clubs: Clubs }) {
  const [choice, setChoice] = useState<Mode | null>(null);
  const [world, setWorld] = useState<World>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        if (document.visibilityState !== "visible") return;
        const res = await fetch(`/api/importance/${id}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) });
        if (!res.ok) throw Error();
        const data: World = await res.json();
        if (data.gw !== gw) throw Error();
        if (!controller.signal.aborted) { setWorld(data); setFailed(false); }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (live && !controller.signal.aborted) timer = window.setTimeout(load, 120000);
      }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [id, gw, live, retry]);
  const remaining = world?.players.some(p => p.remaining.length);
  const mode = remaining ? choice ?? "goal" : "without";
  const past = mode === "without";
  const rows = world?.players.flatMap(player => {
    if (!past && !player.remaining.length) return [];
    const points = mode === "without" ? player.points : mode === "one" ? 1 : mode === "ten" ? 10 : player[mode];
    const delta = worldSwing(world, player, points, past);
    return delta ? [{ player, delta, points }] : [];
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) ?? [];
  return <div className="px-4 pb-3">
    <div className="flex items-center justify-between gap-2 py-4">
      <h3 className="font-semibold">Overall rank</h3>
      <strong className="text-2xl">{rank ? "#" + rank.toLocaleString("en-GB") : "–"}</strong>
    </div>
    {failed ? <div role="status">Worldwide estimates unavailable. <button className="btn-2" onClick={() => {setFailed(false); setRetry(retry + 1);}}>Retry</button></div>
      : !world ? <p role="status">Checking teams near your overall rank…</p> : <>
    {remaining && <div className="mb-3 flex flex-wrap justify-between gap-1" role="group" aria-label="Rank scenario">
      {(Object.keys(modes) as Mode[]).map(key => <button type="button" key={key} aria-pressed={key === mode}
        className="min-h-11 min-w-11 flex-1 cursor-pointer whitespace-nowrap rounded-lg px-1 text-xs font-semibold text-chalk-2 aria-pressed:bg-stand-2 aria-pressed:text-chalk"
        onClick={() => setChoice(key)}>{modes[key]}</button>)}
    </div>}
    <p className="pb-2 text-sm text-chalk-2">{past
      ? "Estimated worldwide places gained or lost from each player’s points this gameweek."
      : "Estimated worldwide places gained or lost if each player earns this return."}</p>
    <PlaceList title={past ? "Places gained" : "Best opportunities"} rows={rows.filter(r => r.delta > 0)} clubs={clubs} mode={mode} />
    <PlaceList title={past ? "Places lost" : "Biggest risks"} rows={rows.filter(r => r.delta < 0)} clubs={clubs} mode={mode} />
    {!rows.length && <p className="py-4 text-sm">No estimated movement in this scenario.</p>}
    <p className="border-t border-line pt-3 text-xs text-chalk-3">Based on {world.sample} teams near #{world.rank.toLocaleString("en-GB")} and the local points gap. Small samples can miss players. Captaincy and automatic subs count. Each scenario stands alone.</p>
    </>}
  </div>;
}

function eventLabel(row: ImpactRow) {
  if (row.stat === "lineup") return "Sub or captain change";
  if (row.stat === "clean_sheets" && row.points < 0) return "Clean sheet lost " + signed(row.points, 0);
  if (row.stat === "goals_scored" && row.points < 0) return "Goal removed " + signed(row.points, 0);
  if (row.stat === "assists" && row.points < 0) return "Assist removed " + signed(row.points, 0);
  const label = STAT[row.stat] ?? row.stat.replaceAll("_", " ");
  return label + (row.provisional ? " (provisional)" : "") + " " + signed(row.points, 0);
}

function Events({ rows, clubs, feed }: { rows: ImpactRow[]; clubs: Clubs; feed: Feed }) {
  const items = rows.map(r => {
    const match = feed.data.matches?.find(m => m.id === r.fixture);
    const opp = match && clubs[match.home === r.team ? match.away : match.home];
    return <li key={`${r.id}-${r.fixture}-${r.stat}`} className="flex items-center gap-3 border-t border-line py-2.5">
      <TeamBadge team={clubs[r.team]} size={26} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold wrap-anywhere">{r.name} {opp && <span className="text-xs font-normal text-chalk-3">v {opp.short}</span>}</div>
        <div className="text-xs text-chalk-2">{eventLabel(r)}</div>
      </div>
      <strong className={`text-right tabular-nums ${tone(r.change)}`}>{signed(r.change)} pts</strong>
    </li>;
  });
  return <>
    <ul>{items.slice(0, 8)}</ul>
    {items.length > 8 && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm text-chalk-2">Show {items.length - 8} more events</summary>
      <ul>{items.slice(8)}</ul>
    </details>}
  </>;
}

export function Impact({ feed, clubs }: { feed: Feed; clubs: Clubs }) {
  const { data, updates } = feed;
  const me = data.teams.find(t => t.id === data.me) ?? data.outside;
  const rivals = data.teams.filter(t => t.id !== data.me && t.read);
  if (!me?.read || !rivals.length || !data.impact?.length) return <p className="p-4 text-sm text-chalk-2">
    This comparison needs your picks and at least one rival’s picks in this league.
  </p>;
  const gap = me.net - rivals.reduce((sum, r) => sum + r.net, 0) / rivals.length;
  const recap = changes(data.impact);
  const summary = recap.length ? <Events rows={recap} clubs={clubs} feed={feed} /> :
    <p className="pb-3 text-sm text-chalk-3">No scoring differences yet. Changes will appear here as play unfolds.</p>;
  return <div className="px-4 pb-3">
    <div className="flex items-center justify-between gap-2 py-4">
      <div className="text-sm">GW net vs {rivals.length} {rivals.length === 1 ? "rival" : "rivals"}
        <div className="text-xs text-chalk-3">Average including hits{data.more ? " · Top 50" : ""}{data.teams.some(t => !t.read) ? " · Partial" : ""}</div>
      </div>
      <strong className={`text-2xl tabular-nums ${tone(gap)}`}>{signed(gap)} pts</strong>
    </div>

      <p className="text-sm text-chalk-2">Each change shows what you gained or lost against the average rival, including captains and automatic subs.</p>
      {updates.length > 0 && <div>
        <h3 className="mt-4 font-semibold">Recent changes</h3>
        {updates.map(({ at, rows, movement }) => <div key={at}>
          <div className="flex justify-between py-2 text-xs text-chalk-2">
            <span>Seen at {clock(at)}</span>
            {movement && <strong className={tone(movement.from - movement.to)} aria-label={`League position changed from ${movement.from} to ${movement.to}`}>#{movement.from} → #{movement.to}</strong>}
            <span>Net {signed(rows.reduce((sum, r) => sum + r.change, 0))} pts</span>
          </div>
          <Events rows={rows} clubs={clubs} feed={feed} />
        </div>)}
      </div>}
      {updates.length ? <details className="mt-2 border-t border-line">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">Biggest swings this gameweek</summary>
        {summary}
      </details> : <>
        <h3 className="mt-4 pb-2 font-semibold">Biggest swings this gameweek</h3>
        {summary}
      </>}

  </div>;
}
