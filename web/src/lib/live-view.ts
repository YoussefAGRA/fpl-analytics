import "server-only";
import { gameweekTransfers } from "./deadline-transfers";
import { getMeta } from "./data";
import { bootstrap, entry, entryPicks, entryTransfers, previousWeeks, FplError, gwFixtures, gwLive, type Boot } from "./fpl";
import { matchSides, type GameweekView } from "./gameweek";
import {
  appearance,
  bonusAwarded,
  bonusByMatch,
  finalDefcon,
  liveDefcon,
  seasonTotal,
  matchState,
  playerState,
  POS_OF_TYPE,
  provisionalBonus,
  scoreTeam,
  type FplFixture,
  type FplPick,
  type Lines,
  type LiveMatch,
  type LivePlayer,
  type LiveView,
  type PlayerLive,
  type TransferPair,
} from "./live";

const PHOTO = (code: number) => `https://resources.premierleague.com/premierleague25/photos/players/110x140/${code}.png`;

/** FPL's gameweek, and its number; an error with status 425 before the season starts */
export async function currentGameweek(): Promise<{ boot: Boot; gw: number }> {
  const boot = await bootstrap();
  if (boot.gw == null) throw Object.assign(new Error("no gameweek"), { status: 425 });
  return { boot, gw: boot.gw };
}

/** What every live view shares: the gameweek's matches and each player's points as they stand. */
export async function readGameweek(boot: Boot, gw: number, maxAge?: number) {
  const [fixtures, live] = await Promise.all([gwFixtures(gw, maxAge), gwLive(gw, maxAge)]);
  const { positions: pos, xi } = getMeta().rules.squad;
  const lines: Lines = { GKP: pos.GKP, DEF: pos.DEF, MID: pos.MID, FWD: pos.FWD };
  /** a club's code, as in the snapshots */
  const code = (teamId: number) => boot.teams.get(teamId)?.code ?? 0;

  const byTeam = new Map<number, FplFixture[]>();
  for (const f of fixtures) for (const t of [f.team_h, f.team_a]) byTeam.set(t, [...(byTeam.get(t) ?? []), f]);
  const awarded = bonusAwarded(live.values());
  const bonus = provisionalBonus(fixtures, awarded);

  const player = (id: number): PlayerLive => {
    const el = boot.elements.get(id);
    const lv = live.get(id);
    const games = byTeam.get(el?.team ?? -1) ?? [];
    return {
      id,
      pos: POS_OF_TYPE[el?.type ?? 3],
      minutes: lv?.stats.minutes ?? 0,
      points: (lv?.stats.total_points ?? 0) + (bonus.get(id) ?? 0),
      state: playerState(games),
      appearance: appearance(games, lv),
    };
  };
  const score = (picks: FplPick[], chip: string | null) => {
    if (picks.some(p => !live.has(p.element))) throw new FplError(502, "scores", "partial squad");
    const players = new Map(picks.map((p) => [p.element, player(p.element)]));
    return { players, ...scoreTeam(picks, chip, players, lines, xi) };
  };

  const matches: LiveMatch[] = fixtures
    .toSorted((a, b) => (a.kickoff_time ?? "~").localeCompare(b.kickoff_time ?? "~") || a.id - b.id)
    .map((f) => ({
      id: f.id,
      home: code(f.team_h),
      away: code(f.team_a),
      homeDifficulty: f.team_h_difficulty,
      awayDifficulty: f.team_a_difficulty,
      kickoff: f.kickoff_time,
      state: matchState(f),
      minutes: f.minutes,
      score: f.team_h_score == null || f.team_a_score == null ? null : [f.team_h_score, f.team_a_score],
    }));
  const upcoming = matches.filter((m) => m.state === "upcoming" && m.kickoff).map((m) => m.kickoff!);
  const clock = {
    anyLive: matches.some((m) => m.state === "live"),
    nextKickoff: upcoming.toSorted()[0] ?? null,
    finished: matches.length > 0 && matches.every((m) => m.state === "done"),
    updated: new Date().toISOString(),
  };
  return { fixtures, live, awarded, bonus, byTeam, code, score, matches, clock };
}

/** Compare unmultiplied points from the same scoring feed as the pitch, including players who left. */
export async function buildTransfers(id: number, gw: number): Promise<TransferPair[]> {
  const { boot, gw: current } = await currentGameweek();
  if (gw > current) throw new FplError(404);
  const transfers = await gameweekTransfers(
    gw,
    week => entryPicks(id, week, 300, true),
    () => entryTransfers(id, current),
    element => boot.elements.get(element)?.type ?? 0,
  );
  if (!transfers.length) return [];
  const { live, bonus } = await readGameweek(boot, gw);
  const player = (element: number) => {
    const el = boot.elements.get(element);
    const points = live.get(element)?.stats.total_points;
    return {
      name: el?.name ?? `#${element}`,
      photo: el ? PHOTO(el.code) : "",
      points: points == null ? null : points + (bonus.get(element) ?? 0),
    };
  };
  return transfers.map((t) => ({ out: player(t.element_out), in: player(t.element_in) }));
}

/** One team's gameweek as it stands (lot 8): FPL's live points, provisional bonus, projected substitutions. */
export async function buildLive(id: number, refresh = false): Promise<LiveView> {
  const { boot, gw } = await currentGameweek();
  const maxAge = refresh ? 3 : undefined;
  const [who, picks, g, history] = await Promise.all([
    entry(id, maxAge), entryPicks(id, gw, 300, true), readGameweek(boot, gw, maxAge), previousWeeks(id, gw).catch(() => null),
  ]);
  if (!picks) throw new FplError(503, "picks", "pending");
  const { live, bonus, byTeam, code } = g;
  const t = g.score(picks.picks, picks.active_chip);
  const players = t.players;
  const subIn = new Set(t.subs.map((s) => s.in));
  const subOut = new Set(t.subs.map((s) => s.out));
  const captainPick = picks.picks.find((p) => p.is_captain)?.element;

  const rules = getMeta().rules.scoring;
  const rows: LivePlayer[] = picks.picks
    .toSorted((a, b) => a.position - b.position)
    .map((p) => {
      const el = boot.elements.get(p.element);
      const pl = players.get(p.element)!;
      const lv = live.get(p.element);
      const fixtures = byTeam.get(el?.team ?? -1) ?? [];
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
        appearance: pl.appearance,
        sub: subIn.has(p.element) ? "in" : subOut.has(p.element) ? "out" : null,
        breakdown: [...sums].filter(([, v]) => v.points !== 0).map(([stat, v]) => ({ stat, ...v })),
        defcon: liveDefcon(fixtures, lv, pl.pos, rules),
        finalDefcon: finalDefcon(fixtures, lv, pl.pos, rules).map(result => {
          if (fixtures.length === 1) return result;
          const match = fixtures.find(f => f.id === result.fixture)!;
          const opponent = boot.teams.get(match.team_h === el?.team ? match.team_a : match.team_h)?.short;
          return { ...result, opponent };
        }),
        matches: fixtures.map((f) => f.id),
      };
    });
  // the armband as picked, when it has moved to the vice-captain
  if (captainPick != null && t.captain !== captainPick) for (const r of rows) if (r.id === captainPick) r.captain = false;

  const eh = picks.entry_history;
  const hits = eh.event_transfers_cost ?? 0;
  // Picks may still contain last week's total with no hit deducted. Prefer the closed week as a baseline.
  const previous = history?.find((h) => h.gw === gw - 1);
  const total = seasonTotal(eh, t.points, previous?.total);
  return {
    gw,
    id,
    team: who.name,
    manager: who.manager,
    chip: picks.active_chip,
    hits,
    points: t.points,
    net: t.points - hits,
    benchPoints: t.benchPoints,
    total,
    transfers: eh.event_transfers,
    history,
    leaguesUnavailable: !who.leaguesAvailable || undefined,
    leagues: who.leagues.filter((l) => !l.open)
      .sort((a, b) => (a.teams ?? Infinity) - (b.teams ?? Infinity))
      .map(({ id, name }) => ({ id, name })),
    ...who.ranks,
    // The bootstrap and the team summary can roll over at different times.
    gwRank: who.ranks.rankGw === gw ? who.ranks.gwRank : null,
    counts: t.counts,
    pending: t.pending,
    players: rows,
    matches: g.matches,
    ...g.clock,
  };
}

/** The gameweek's matches for everyone, no FPL ID needed (lot 11): scores, scorers, assists, red cards and bonus. */
export async function buildGameweek(): Promise<GameweekView> {
  const { boot, gw } = await currentGameweek();
  const g = await readGameweek(boot, gw);
  const raw = new Map(g.fixtures.map((f) => [f.id, f]));
  const provisional = bonusByMatch(g.fixtures, g.awarded);
  const name = (id: number) => boot.elements.get(id)?.name ?? `#${id}`;
  const team = (id: number) => boot.elements.get(id)?.team;
  return {
    gw,
    matches: g.matches.map((m) => {
      const bonusFinal = g.awarded.has(m.id);
      // An empty map suppresses the fixture feed's bonus until the points or the clock confirm it.
      const bonus = bonusFinal ? undefined : provisional.get(m.id) ?? new Map();
      return { ...m, sides: matchSides(raw.get(m.id)!, name, team, bonus), bonusFinal };
    }),
    ...g.clock,
  };
}
