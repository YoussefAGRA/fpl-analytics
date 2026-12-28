import "server-only";
import { getMeta } from "./data";
import { entry, entryPicks, previousWeeks, leagueTable, mapLimit } from "./fpl";
import { playerImpact } from "./impact";
import { matchPlayers, ownership, rankTeams, totalBefore, type LeagueList, type LeagueTeam, type LeagueView } from "./league";
import { bonusByMatch, liveTotal, POS_OF_TYPE, seasonTotal } from "./live";
import { currentGameweek, readGameweek } from "./live-view";

/** FPL's calls under way at once for one league */
const AT_ONCE = 8;
/** Picks and transfer costs are settled at the deadline. */
const PICKS_MAX_AGE = 6 * 3600;

/** The classic leagues of a team: those created by managers first, smallest first, then FPL's own. */
export async function buildLeagueList(id: number): Promise<LeagueList> {
  const e = await entry(id, 600);
  const leagues = e.leagues
    .toSorted((a, b) => Number(a.open) - Number(b.open) || (a.open ? 0 : (a.teams ?? 0) - (b.teams ?? 0)))
    .map(({ id, name, open, rank, teams }) => ({ id, name, open, rank, teams }));
  return { id: e.id, team: e.name, manager: e.manager, leagues };
}

type Row = Pick<LeagueTeam, "id" | "team" | "manager" | "lastRank"> & { rank: number | null; total: number; week: number };

/** A league's first fifty teams as the gameweek stands (lot 9), and the team `me` if it plays there further down. */
export async function buildLeague(id: number, me: number | null, summary = false): Promise<LeagueView> {
  const { boot, gw } = await currentGameweek();
  const phase = summary && boot.phases.find((p) => p.id !== 1 && p.start_event <= gw && gw <= p.stop_event);
  const [table, g, who, month] = await Promise.all([
    leagueTable(id), readGameweek(boot, gw), me == null ? null : entry(me, 600).catch(() => null),
    phase ? leagueTable(id, phase.id).catch(() => null) : null,
  ]);
  // FPL orders each phase separately. A team in the season top 50 may be absent from the month's first page.
  const monthly = new Map(month?.rows.map((r) => [r.id, r]));
  if (table.start > gw) throw Object.assign(new Error("league not started"), { status: 425, start: table.start });

  const rows: Row[] = [...table.rows];
  const listed = me != null && rows.some((r) => r.id === me);
  const mine = who?.leagues.find((l) => l.id === id);
  if (who && mine && !listed) rows.push({ id: who.id, team: who.name, manager: who.manager, rank: mine.rank, lastRank: mine.lastRank ?? 0, total: 0, week: 0 });

  const read = await mapLimit(rows, AT_ONCE, async (r) => {
    const official = { points: r.week, hits: 0, net: r.week, total: r.total, chip: null, captain: null, counts: { done: 0, live: 0, upcoming: 0 }, read: false };
    const base = { id: r.id, team: r.team, manager: r.manager, rank: r.rank, lastRank: r.lastRank, liveRank: null };
    try {
      // no picks may only mean that FPL has not published them yet: ask again after five minutes
      const p = (await entryPicks(r.id, gw, PICKS_MAX_AGE)) ?? (await entryPicks(r.id, gw));
      if (!p) return { team: { ...base, ...official }, multiplier: null };
      const outside = !listed && r.id === me;
      const offset = outside && table.start > 1 ? totalBefore(await previousWeeks(r.id, gw), table.start) : 0;
      const period = monthly.get(r.id);
      const t = g.score(p.picks, p.active_chip);
      const eh = p.entry_history;
      const hits = eh.event_transfers_cost ?? 0;
      const picked = p.picks.find((x) => x.is_captain)?.element;
      const mult = t.captain == null ? 0 : (t.multiplier.get(t.captain) ?? 0);
      const team: LeagueTeam = {
        ...base,
        points: t.points,
        hits,
        net: t.points - hits,
        // Standings already account for the league start and hits. Replace only the gross gameweek score.
        total: outside && who ? seasonTotal(who, eh, t.points) - offset : liveTotal(r.total, r.week, t.points),
        monthTotal: period ? liveTotal(period.total, period.week, t.points) : null,
        chip: p.active_chip,
        captain:
          t.captain == null
            ? null
            : {
                name: boot.elements.get(t.captain)?.name ?? `#${t.captain}`,
                mult,
                upcoming: t.players.get(t.captain)?.state === "upcoming",
                points: (t.players.get(t.captain)?.points ?? 0) * mult,
                moved: t.captain !== picked,
              },
        counts: t.counts,
        read: true,
      };
      return { team, multiplier: t.multiplier };
    } catch {
      return { team: { ...base, ...official }, multiplier: null };
    }
  });

  const shown = read.slice(0, table.rows.length);
  const known = shown.filter((r) => r.multiplier != null);
  const owned = ownership(known.map((r) => r.multiplier!));
  const reader = me == null ? null : (read.find((r) => r.team.id === me && r.multiplier != null) ?? null);
  const bonus = bonusByMatch(g.fixtures, g.awarded);
  const live = [...g.live.values()];
  const { goal, assist } = getMeta().rules.scoring;
  const info = (el: number) => {
    const e = boot.elements.get(el);
    return { name: e?.name ?? `#${el}`, pos: POS_OF_TYPE[e?.type ?? 3], team: g.code(e?.team ?? -1) };
  };
  return {
    gw,
    id,
    name: table.name,
    month: phase ? phase.name : undefined,
    more: table.more,
    start: table.start,
    teams: rankTeams(shown.map((r) => r.team)),
    outside: read.length > table.rows.length ? read[table.rows.length].team : null,
    me: reader ? me : null,
    average: known.length ? known.reduce((t, r) => t + r.team.points, 0) / known.length : null,
    impact: summary && reader ? playerImpact(reader, shown, g, bonus, el => {
      const player = info(el);
      return { ...player, goal: (goal as Record<string, number>)[player.pos], assist: Number(assist) };
    }) : undefined,
    matches: g.matches.map((m) => ({
      ...m,
      players: summary || m.state === "upcoming" ? [] : matchPlayers(m.id, live, bonus.get(m.id) ?? new Map(), owned, reader?.multiplier ?? null, info),
    })),
    ...g.clock,
  };
}
