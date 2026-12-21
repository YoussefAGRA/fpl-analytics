import "server-only";
import { getMeta } from "./data";
import { bootstrap, entry, entryPicks, gwFixtures, gwLive } from "./fpl";
import {
  liveTotal,
  matchState,
  playerState,
  POS_OF_TYPE,
  provisionalBonus,
  scoreTeam,
  type FplFixture,
  type Lines,
  type LiveMatch,
  type LivePlayer,
  type LiveView,
  type PlayerLive,
} from "./live";

const PHOTO = (code: number) => `https://resources.premierleague.com/premierleague25/photos/players/110x140/${code}.png`;

/** One team's gameweek as it stands (lot 8): FPL's live points, provisional bonus, projected substitutions. */
export async function buildLive(id: number): Promise<LiveView> {
  const boot = await bootstrap();
  if (boot.gw == null) throw Object.assign(new Error("no gameweek"), { status: 425 });
  const gw = boot.gw;
  const [who, picks, fixtures, live] = await Promise.all([entry(id), entryPicks(id, gw), gwFixtures(gw), gwLive(gw)]);

  const meta = getMeta();
  const pos = meta.rules.squad.positions;
  const lines: Lines = { GKP: pos.GKP, DEF: pos.DEF, MID: pos.MID, FWD: pos.FWD };
  const code = (teamId: number) => boot.teams.get(teamId)?.code ?? 0;

  const byTeam = new Map<number, FplFixture[]>();
  for (const f of fixtures) for (const t of [f.team_h, f.team_a]) byTeam.set(t, [...(byTeam.get(t) ?? []), f]);
  const bonus = provisionalBonus(fixtures);

  const players = new Map<number, PlayerLive>();
  for (const p of picks.picks) {
    const el = boot.elements.get(p.element);
    const lv = live.get(p.element);
    players.set(p.element, {
      id: p.element,
      pos: POS_OF_TYPE[el?.type ?? 3],
      minutes: lv?.stats.minutes ?? 0,
      points: (lv?.stats.total_points ?? 0) + (bonus.get(p.element) ?? 0),
      state: playerState(byTeam.get(el?.team ?? -1) ?? []),
    });
  }
  const t = scoreTeam(picks.picks, picks.active_chip, players, lines, meta.rules.squad.xi);
  const subIn = new Set(t.subs.map((s) => s.in));
  const subOut = new Set(t.subs.map((s) => s.out));
  const captainPick = picks.picks.find((p) => p.is_captain)?.element;

  const rows: LivePlayer[] = picks.picks
    .toSorted((a, b) => a.position - b.position)
    .map((p) => {
      const el = boot.elements.get(p.element);
      const pl = players.get(p.element)!;
      const lv = live.get(p.element);
      const sums = new Map<string, { value: number; points: number }>();
      for (const ex of lv?.explain ?? [])
        for (const s of ex.stats) {
          const cur = sums.get(s.identifier) ?? { value: 0, points: 0 };
          sums.set(s.identifier, { value: cur.value + s.value, points: cur.points + s.points });
        }
      return {
        id: p.element,
        name: el?.name ?? `#${p.element}`,
        pos: pl.pos,
        team: code(el?.team ?? -1),
        photo: el ? PHOTO(el.code) : "",
        position: p.position,
        counting: t.counting.includes(p.element),
        mult: t.multiplier.get(p.element) ?? 0,
        captain: t.captain === p.element,
        vice: p.is_vice_captain,
        points: pl.points,
        bonus: bonus.get(p.element) ?? 0,
        minutes: pl.minutes,
        state: pl.state,
        sub: subIn.has(p.element) ? "in" : subOut.has(p.element) ? "out" : null,
        breakdown: [...sums].filter(([, v]) => v.points !== 0).map(([stat, v]) => ({ stat, ...v })),
        matches: (byTeam.get(el?.team ?? -1) ?? []).map((f) => f.id),
      };
    });
  // the armband as picked, when it has moved to the vice-captain
  if (captainPick != null && t.captain !== captainPick) for (const r of rows) if (r.id === captainPick) r.captain = false;

  const matches: LiveMatch[] = fixtures
    .toSorted((a, b) => (a.kickoff_time ?? "~").localeCompare(b.kickoff_time ?? "~") || a.id - b.id)
    .map((f) => ({
      id: f.id,
      home: code(f.team_h),
      away: code(f.team_a),
      kickoff: f.kickoff_time,
      state: matchState(f),
      minutes: f.minutes,
      score: f.team_h_score == null || f.team_a_score == null ? null : [f.team_h_score, f.team_a_score],
    }));
  const eh = picks.entry_history;
  const hits = eh.event_transfers_cost ?? 0;
  const upcoming = matches.filter((m) => m.state === "upcoming" && m.kickoff).map((m) => m.kickoff!);
  return {
    gw,
    id,
    team: who.name,
    manager: `${who.player_first_name} ${who.player_last_name}`.trim(),
    chip: picks.active_chip,
    hits,
    points: t.points,
    net: t.points - hits,
    benchPoints: t.benchPoints,
    total: liveTotal(eh.total_points, eh.points, t.points),
    rank: eh.overall_rank,
    gwRank: eh.rank,
    counts: t.counts,
    pending: t.pending,
    players: rows,
    matches,
    anyLive: matches.some((m) => m.state === "live"),
    nextKickoff: upcoming.toSorted()[0] ?? null,
    finished: matches.length > 0 && matches.every((m) => m.state === "done"),
    updated: new Date().toISOString(),
  };
}
