import { TeamBadge } from "@/components/team-badge";
import { changes, importance, type Feed, type ImpactPlayer, type ImpactRow } from "@/lib/impact";
import { clock, STAT, type Club } from "./parts";

type Clubs = Record<number, Club>;
const tone = (n: number) => Math.abs(n) < 1e-8 ? "text-chalk-2" : n > 0 ? "text-signal" : "text-[#ff818a]";
function signed(n: number, digits = 1) {
  const value = Math.abs(n).toFixed(digits);
  return Number(value) === 0 ? value : (n > 0 ? "+" : "−") + value;
}

function PlayerList({ title, players, clubs }: { title: string; players: ImpactPlayer[]; clubs: Clubs }) {
  if (!players.length) return null;
  const rows = players.map(p => (
    <li key={p.id} className="flex items-center gap-3 border-t border-line py-2.5">
      <TeamBadge team={clubs[p.team]} size={26} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold wrap-anywhere">{p.name}</div>
        <div className="text-xs text-chalk-2">{p.remaining.map(m =>
          [m.state === "live" ? "Playing" : m.state === "waiting" ? "Yet to play" : "Next",
            clubs[m.opponent]?.short, m.home ? "(H)" : "(A)"].join(" ")).join(" · ") || "Finished"}</div>
      </div>
      <div className="text-right text-xs text-chalk-2 tabular-nums">
        <div>You ×{p.mine}</div>
        <div>Rivals ×{p.rivals.toFixed(2)}</div>
      </div>
      <strong className={`w-15 text-right tabular-nums ${tone(importance(p))}`}>{signed(importance(p) * 100, 0)}%</strong>
    </li>
  ));
  return <div>
    <h3 className="py-3 text-sm font-semibold">{title}</h3>
    <ul>{rows.slice(0, 5)}</ul>
    {rows.length > 5 && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm text-chalk-2">Show {rows.length - 5} more</summary>
      <ul>{rows.slice(5)}</ul>
    </details>}
  </div>;
}

function Importance({ players, clubs }: { players: ImpactPlayer[]; clubs: Clubs }) {
  const sorted = players.filter(p => Math.abs(importance(p)) > 1e-8)
    .sort((a, b) => Math.abs(importance(b)) - Math.abs(importance(a)) || a.name.localeCompare(b.name));
  const left = sorted.filter(p => p.remaining.length);
  const done = sorted.filter(p => !p.remaining.length);
  return <>
    <p className="pb-2 text-sm text-chalk-2">Per point scored, +50% gains you half a point on the average rival. −50% costs you half. Captains count twice, triple captains three times.</p>
    {left.length ? <>
      <PlayerList title="Players who can help you" players={left.filter(p => importance(p) > 0)} clubs={clubs} />
      <PlayerList title="Players who can hurt you" players={left.filter(p => importance(p) < 0)} clubs={clubs} />
    </> : <p className="py-3 text-sm">No remaining players with a different multiplier.</p>}
    <PlayerList title="Finished" players={done} clubs={clubs} />
  </>;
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

export function Impact({ feed, clubs, showFeed }: { feed: Feed; clubs: Clubs; showFeed: boolean }) {
  const { data, updates } = feed;
  const me = data.teams.find(t => t.id === data.me) ?? data.outside;
  const rivals = data.teams.filter(t => t.id !== data.me && t.read);
  if (!me?.read || !rivals.length || !data.impact?.length) return <p className="p-4 text-sm text-chalk-2">
    This comparison needs your picks and at least one rival’s picks in this league.
  </p>;
  const gap = me.net - rivals.reduce((sum, r) => sum + r.net, 0) / rivals.length;
  const recap = showFeed ? changes(data.impact) : [];
  const summary = recap.length ? <Events rows={recap} clubs={clubs} feed={feed} /> :
    <p className="pb-3 text-sm text-chalk-3">No scoring differences yet. Changes will appear here as play unfolds.</p>;
  return <div className="px-4 pb-3">
    <div className="flex items-center justify-between gap-2 py-4">
      <div className="text-sm">GW net vs {rivals.length} {rivals.length === 1 ? "rival" : "rivals"}
        <div className="text-xs text-chalk-3">Average including hits{data.more ? " · Top 50" : ""}{data.teams.some(t => !t.read) ? " · Partial" : ""}</div>
      </div>
      <strong className={`text-2xl tabular-nums ${tone(gap)}`}>{signed(gap)} pts</strong>
    </div>
    {showFeed ? <>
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
    </> : <Importance players={data.impact} clubs={clubs} />}
  </div>;
}
