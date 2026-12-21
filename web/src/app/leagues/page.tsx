import type { Metadata } from "next";
import { PageTitle } from "@/components/bits";
import { LeagueBoard } from "@/components/leagues/league-board";
import { LiveTabs } from "@/components/live/live-tabs";
import { liveClubs } from "@/lib/live-clubs";

export const metadata: Metadata = {
  title: "Leagues",
  description: "Your FPL mini-leagues as the gameweek is played: the live table, captains, players still to play, your team beside a rival's, and what each match changed.",
};

export default function LeaguesPage() {
  return (
    <>
      <PageTitle title="Leagues" sub="Your mini-leagues as the gameweek is played: the table with live points, who has whom left to play, and what each goal changed for you." />
      <LiveTabs />
      <LeagueBoard clubs={liveClubs()} />
    </>
  );
}
