import type { Metadata } from "next";
import { LiveBoard } from "@/components/live/live-board";
import { liveClubs } from "@/lib/live-clubs";

export const metadata: Metadata = {
  title: "Live",
  description: "Your FPL points as the gameweek is played: provisional bonus, automatic substitutions, the players still to play and the official rank.",
};

export default function LivePage() {
  return <LiveBoard clubs={liveClubs()} />;
}
