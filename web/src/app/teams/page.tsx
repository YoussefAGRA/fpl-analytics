import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle, Section } from "@/components/bits";
import { SectionTabs } from "@/components/shell/section-tabs";
import { TeamBadge } from "@/components/team-badge";
import { FdrGrid, type FdrTeam } from "@/components/teams/fdr-grid";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getMeta, getTeams } from "@/lib/data";
import { num } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Teams", description: "Fixture difficulty from our team model, and where every defence leaks." };

export default function TeamsPage() {
  const meta = getMeta();
  const teams = getTeams();
  const slim: FdrTeam[] = teams.map(({ code, short, name, badge, colors, fdr }) => ({ code, short, name, badge, colors, fdr }));
  const all = Object.fromEntries(slim.map((t) => [t.code, t]));
  const byAttack = teams.toSorted((a, b) => b.xg_for - a.xg_for);
  const maxXg = Math.max(...teams.map((t) => Math.max(t.xg_for, t.xg_against)));

  return (
    <>
      <PageTitle title="Teams" sub="Fixture difficulty comes from our own goal model, not a fixed 1-to-5 table: it moves with form, venue and opponent">
        <ProjectionsDate />
      </PageTitle>
      <SectionTabs group="fixtures" />
      <FdrGrid teams={slim} gws={meta.horizon} all={all} />

      <Section title="Strength" sub="Expected goals for and against per match, from our model, adjusted for opponents and venue" id="strength">
        <ul className="grid gap-2 md:grid-cols-2">
          {byAttack.map((t) => (
            <li key={t.code}>
              <Link href={`/teams/${t.code}`} className="kit flex items-center gap-5 rounded-lg bg-stand p-4 transition-[background-color] hover:bg-stand-2" style={{ "--kit": litColor(t) } as React.CSSProperties}>
                <TeamBadge team={t} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-lg font-semibold">{t.name}</div>
                  <div className="mt-1 grid grid-cols-[3.25rem_1fr_2.25rem] items-center gap-x-2 text-xs text-chalk-2">
                    <span>For</span>
                    <span className="h-1.5 rounded-full bg-stand-2">
                      <span className="block h-full rounded-full bg-chalk-2" style={{ width: `${(t.xg_for / maxXg) * 100}%` }} />
                    </span>
                    <span className="tab text-right text-sm text-chalk">{num(t.xg_for, 2)}</span>
                    <span>Against</span>
                    <span className="h-1.5 rounded-full bg-stand-2">
                      <span className="block h-full rounded-full bg-flare/80" style={{ width: `${(t.xg_against / maxXg) * 100}%` }} />
                    </span>
                    <span className="tab text-right text-sm text-chalk-2">{num(t.xg_against, 2)}</span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-chalk-3">
          <span className={cn("mr-1 inline-block h-1.5 w-3 rounded-full bg-chalk-2 align-middle")} /> For,
          <span className="mx-1 inline-block h-1.5 w-3 rounded-full bg-flare/80 align-middle" /> Against. Promoted clubs start from a weaker prior.
        </p>
      </Section>
    </>
  );
}
