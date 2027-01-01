import { lastLive } from "@/components/live/load";
import type { LeagueList, LeagueView } from "@/lib/league";

// One directory and the most recent table on this device. Never use a saved
// response to validate a new team ID or carry a table into a different live GW.
const LIST = "fpl-edge:leagues:v1";
const TABLE = "fpl-edge:standings:v1";
const recent = (time: number) => time <= Date.now() + 60_000 && time >= Date.now() - 86_400_000;

export function rememberList(list: LeagueList) {
  try { localStorage.setItem(LIST, JSON.stringify({ list, at: Date.now() })); }
  catch { /* Storage is optional. */ }
}

export function savedList(entry: string): LeagueList | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LIST) ?? "null");
    if (saved?.list?.id === Number(entry) && recent(saved.at) && Array.isArray(saved.list.leagues)) return saved.list;
  } catch { /* The Live squad can still supply the mini-league selector. */ }
  const live = lastLive(entry);
  if (!live?.leagues.length) return null;
  return { id: live.id, team: live.team, manager: live.manager,
    leagues: live.leagues.map(l => ({ ...l, rank: null, teams: null, open: false })) };
}

export function rememberTable(entry: number, data: LeagueView) {
  if (!data.teams?.length || !recent(Date.parse(data.updated)) || !data.teams.some(t => t.read)) return;
  try {
    // Share the table across both screens without storing every match event.
    localStorage.setItem(TABLE, JSON.stringify({ entry, data: { ...data, matches: [], impact: undefined } }));
  } catch { /* Keep showing in-memory data. */ }
}

export function savedTable(entry: number, league: number, gw?: number): LeagueView | null {
  try {
    const saved = JSON.parse(localStorage.getItem(TABLE) ?? "null");
    const data: LeagueView = saved?.data;
    if (saved?.entry !== entry || data?.id !== league || !Number.isInteger(data.gw) ||
        (gw != null && data.gw !== gw) || !recent(Date.parse(data.updated)) ||
        !Array.isArray(data.teams) || !data.teams.every(t => t?.counts && t.team && t.id)) return null;
    return data;
  } catch { return null; }
}

export function savedAt(data: LeagueView) {
  return `Showing GW${data.gw} standings saved ${new Date(data.updated).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  })}.`;
}
