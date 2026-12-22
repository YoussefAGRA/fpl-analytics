import type { Metadata } from "next";
import { EmptyNote, PageTitle } from "@/components/bits";
import { FixtureBoard } from "@/components/fixture-board";
import { FixtureWeeks, type Week } from "@/components/fixtures/fixture-weeks";
import { SectionTabs } from "@/components/shell/section-tabs";
import { ProjectionsDate } from "@/components/projections-date";
import { getFixtures, getMeta, teamMap } from "@/lib/data";
import { liveClubs } from "@/lib/live-clubs";

export const metadata: Metadata = {
  title: "Fixtures",
  description: "Live Premier League scores with scorers, assists and bonus, and predicted scores for the next six gameweeks.",
};

export default function FixturesPage() {
  const meta = getMeta();
  const teams = teamMap();
  const all = getFixtures();
  const weeks: Week[] = meta.horizon.map((gw) => {
    const list = all.filter((f) => f.gw === gw);
    return {
      gw,
      deadline: meta.deadlines[String(gw)] ?? null,
      board: list.length ? <FixtureBoard fixtures={list} teams={teams} /> : <EmptyNote>No matches known for this gameweek yet.</EmptyNote>,
    };
  });
  return (
    <>
      <PageTitle title="Fixtures" sub="Scores as they happen, with scorers, assists and bonus, then our predictions for the next gameweeks">
        <ProjectionsDate what="Predictions" />
      </PageTitle>
      <SectionTabs group="fixtures" />
      <FixtureWeeks weeks={weeks} current={meta.state.current} over={meta.state.current_finished} clubs={liveClubs()} />
    </>
  );
}
