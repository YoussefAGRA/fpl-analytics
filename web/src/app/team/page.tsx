import type { Metadata } from "next";
import { PageTitle } from "@/components/bits";
import type { TeamLook } from "@/components/planner/plan-view";
import { SectionTabs } from "@/components/shell/section-tabs";
import { TeamDashboard } from "@/components/team/dashboard";
import type { Fixtures, Lines, Lite } from "@/components/team/squad";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getMeta, getPlayers, teamMap } from "@/lib/data";

export const metadata: Metadata = {
  title: "My team",
  description: "Your FPL squad against the projections: best lineup and captain, warnings, what-if swaps, transfers, chips and your season so far.",
};

const r2 = (x: number) => Math.round(x * 100) / 100;

export default function TeamPage() {
  const meta = getMeta();
  const teams = teamMap();
  const look: TeamLook = Object.fromEntries([...teams.values()].map((t) => [t.code, { short: t.short, kit: litColor(t), glow: t.colors.glow }]));
  const clubs = Object.fromEntries([...teams.values()].map((t) => [t.code, { short: t.short, name: t.name }]));
  // every projected player travels to the browser (about 700 short rows): swaps and comparisons run there
  const players: Lite[] = getPlayers()
    .filter((p) => p.xp?.length)
    .map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      pos: p.pos,
      price: p.price,
      xp: p.xp.map(r2),
      status: p.status,
      chance: p.chance,
      news: p.news,
      start: p.start,
      p60: p.p60,
      own: p.own,
      form: p.form,
      pts: p.pts,
      photo: p.photo,
    }));
  const fixtures: Fixtures = Object.fromEntries(
    [...teams.values()].map((t) => [t.code, Object.fromEntries(t.fdr.map((g) => [g.gw, g.fixtures.map((f) => ({ opp: f.opp, home: f.home, att: f.att, def: f.def }))]))]),
  );
  const pos = meta.rules.squad.positions;
  const lines: Lines = { GKP: { min: pos.GKP.min, max: pos.GKP.max }, DEF: { min: pos.DEF.min, max: pos.DEF.max }, MID: { min: pos.MID.min, max: pos.MID.max }, FWD: { min: pos.FWD.min, max: pos.FWD.max } };
  // the planner's risk setting needs the spread of every projection (exported from lot 2.2 on)
  const projected = getPlayers().filter((p) => p.xp?.length);
  const riskReady = projected.length > 0 && projected.every((p) => (p.sd?.length ?? 0) >= p.xp.length);

  return (
    <>
      <PageTitle
        title="My team"
        sub={`Your FPL squad against our projections for gameweeks ${meta.horizon[0]} to ${meta.horizon.at(-1)}: the best lineup and captain, what to watch, what-if swaps, transfers and chips, and your season so far`}
      >
        <ProjectionsDate />
      </PageTitle>
      <SectionTabs group="team" />
      <TeamDashboard
        players={players}
        teams={look}
        clubs={clubs}
        fixtures={fixtures}
        gws={meta.horizon}
        lines={lines}
        xiSize={meta.rules.squad.xi}
        clubLimit={meta.rules.squad.club_limit}
        riskReady={riskReady}
        live={meta.state.current_finished ? null : meta.state.current}
        madeAt={meta.generated_at}
        deadline={meta.deadlines[String(meta.state.next)] ?? meta.state.next_deadline}
      />
    </>
  );
}
