import type { Metadata } from "next";
import { PageTitle } from "@/components/bits";
import { LiveBoard, type Club } from "@/components/live/live-board";
import { kitColor } from "@/lib/color";
import { getMeta } from "@/lib/data";

export const metadata: Metadata = {
  title: "Live",
  description: "Your FPL points as the gameweek is played: provisional bonus, automatic substitutions, the players still to play and the official rank.",
};

export default function LivePage() {
  const meta = getMeta();
  const clubs: Record<number, Club> = Object.fromEntries(
    meta.teams.map((t) => [t.code, { code: t.code, short: t.short, name: t.name, badge: t.badge, colors: t.colors, kit: kitColor(t) }]),
  );
  return (
    <>
      <PageTitle
        title="Live"
        sub="Your points as the gameweek is played, straight from FPL: provisional bonus while it is not yet added, automatic substitutions once they are certain, and who is still to play. Updated every minute during matches."
      />
      <LiveBoard clubs={clubs} />
    </>
  );
}
