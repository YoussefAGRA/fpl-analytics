import type { BacktestData, Fixture, Meta, PlannerData, PlayerRow, TeamRow } from "../types";
import { horizonPoints } from "../../components/team/squad";
import type { World } from "./answer";

const r2 = (x: number) => Math.round(x * 100) / 100;

/** What the assistant knows, cut down from the published snapshots: it travels to the browser with the page. */
export function buildWorld(d: { meta: Meta; players: PlayerRow[]; teams: TeamRow[]; fixtures: Fixture[]; planner: PlannerData | null; backtest: BacktestData | null }): World {
  const { meta, planner, backtest } = d;
  const pos = meta.rules.squad.positions;
  const line = (p: keyof typeof pos) => ({ min: pos[p].min, max: pos[p].max });
  const fair = backtest?.overall.fpl_available ?? null;
  const lines = { GKP: line("GKP"), DEF: line("DEF"), MID: line("MID"), FWD: line("FWD") };
  const players = d.players
    .filter((p) => p.xp?.length)
    .map((p) => ({
      id: p.id, name: p.name, first: p.first, last: p.last, team: p.team, pos: p.pos, price: p.price, xp: p.xp.map(r2), status: p.status, chance: p.chance, news: p.news,
      start: p.start == null ? null : r2(p.start), p60: p.p60 == null ? null : r2(p.p60), p10: p.p10, own: p.own, form: p.form, pts: p.pts, photo: p.photo, tin: p.tin, tout: p.tout,
    }));
  const squad = players.filter((p) => planner?.wildcard.plan?.[0]?.squad.includes(p.id));
  return {
    players,
    clubs: Object.fromEntries(d.teams.map((t) => [t.code, { name: t.name, short: t.short }])),
    fixtures: Object.fromEntries(d.teams.map((t) => [t.code, Object.fromEntries(t.fdr.map((g) => [g.gw, g.fixtures.map((f) => ({ opp: f.opp, home: f.home, att: f.att, def: f.def }))]))])),
    games: d.fixtures.map((f) => ({ gw: f.gw, home: f.home, away: f.away, pHome: f.p_home, pDraw: f.p_draw, pAway: f.p_away, csHome: f.cs_home, csAway: f.cs_away, xgHome: f.xg_home, xgAway: f.xg_away, score: f.score })),
    gws: meta.horizon,
    deadline: meta.deadlines[String(meta.state.next)] ?? meta.state.next_deadline,
    madeAt: meta.generated_at,
    lines,
    xiSize: meta.rules.squad.xi,
    clubLimit: meta.rules.squad.club_limit,
    live: !meta.state.current_finished,
    special: (meta.calendar?.weeks ?? []).map((w) => ({ gw: w.gw, doubles: w.doubles, blanks: w.blanks })),
    best: squad.length ? r2(horizonPoints(squad, meta.horizon.length, lines)) : null,
    record: fair?.model && fair.fpl_xp ? { gws: fair.model.gws, mae: fair.model.mae, fpl: fair.fpl_xp.mae, forecasts: fair.model.n } : null,
  };
}
