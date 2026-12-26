import type { Metadata } from "next";
import { PageTitle } from "@/components/bits";
import { LiveBoard } from "@/components/live/live-board";
import { liveClubs } from "@/lib/live-clubs";

export const metadata: Metadata = {
  title: "Live",
  description: "Your FPL points as the gameweek is played: provisional bonus, automatic substitutions, the players still to play and the official rank.",
};

export default function LivePage() {
  return (
    <>
      <PageTitle
        title="Live"
        sub="Follow your points, automatic substitutions and players still to play. Provisional bonus starts after 20 minutes. Scores refresh every minute during matches."
      />
      <LiveBoard clubs={liveClubs()} />
    </>
  );
}
