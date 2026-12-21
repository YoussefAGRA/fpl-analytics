import type { Metadata } from "next";
import { PageTitle } from "@/components/bits";
import { LiveBoard } from "@/components/live/live-board";
import { LiveTabs } from "@/components/live/live-tabs";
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
        sub="Your points as the gameweek is played, straight from FPL: provisional bonus while it is not yet added, automatic substitutions once they are certain, and who is still to play. Updated every minute during matches."
      />
      <LiveTabs />
      <LiveBoard clubs={liveClubs()} />
    </>
  );
}
