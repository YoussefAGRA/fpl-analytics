import type { Metadata } from "next";
import { Chat } from "@/components/ask/chat";
import { Maintenance } from "@/components/ask/maintenance";
import { PageTitle } from "@/components/bits";
import { ProjectionsDate } from "@/components/projections-date";
import { ASK_OPEN } from "@/lib/assistant/open";
import { buildWorld } from "@/lib/assistant/world";
import { litColor } from "@/lib/color";
import { getBacktest, getFixtures, getMeta, getPlanner, getPlayers, getTeams } from "@/lib/data";

export const metadata: Metadata = {
  title: "Ask Edge",
  description: ASK_OPEN
    ? "Ask a question about your FPL team in English or French: captain, transfers, chips, fixtures. Answers come from the projections."
    : "Ask Edge is under maintenance.",
};

export default function AskPage() {
  if (!ASK_OPEN) return <Maintenance />;
  const teams = getTeams();
  const world = buildWorld({ meta: getMeta(), players: getPlayers(), teams, fixtures: getFixtures(), planner: getPlanner(), backtest: getBacktest() });
  return (
    <>
      <PageTitle title="Ask Edge" sub="Captain, transfers, chips, fixtures: ask in English or French. Every figure comes from our projections and your own squad.">
        <ProjectionsDate />
      </PageTitle>
      <Chat world={world} kits={Object.fromEntries(teams.map((t) => [t.code, litColor(t)]))} />
    </>
  );
}
