import type { Metadata } from "next";
import Link from "next/link";
import { EmptyNote, PageTitle, Section } from "@/components/bits";
import { MyTeam } from "@/components/planner/my-team";
import { PlanView, type Person, type TeamLook } from "@/components/planner/plan-view";
import { TeamBadge } from "@/components/team-badge";
import { kitColor } from "@/lib/color";
import { getMeta, getPlanner, playerMap, teamMap } from "@/lib/data";
import { num } from "@/lib/format";
import type { PlanResult } from "@/lib/types";

export const metadata: Metadata = {
  title: "Planner",
  description: "Transfer plans for your own FPL team, a Wildcard draft and the best Free Hit XI for each gameweek.",
};

export default function PlannerPage() {
  const meta = getMeta();
  const planner = getPlanner();
  const players = playerMap();
  const teams = teamMap();
  const look: TeamLook = Object.fromEntries([...teams.values()].map((t) => [t.code, { short: t.short, kit: kitColor(t), glow: t.colors.glow }]));

  // only the players that appear in a precomputed plan travel to the browser
  const ids = new Set<number>();
  const fhPlans: PlanResult["plan"] = [];
  if (planner) {
    for (const w of planner.wildcard.plan ?? []) w.squad.forEach((i) => ids.add(i));
    for (const g of planner.gws) {
      const w = planner.free_hit[String(g)]?.plan?.[0];
      if (w) {
        fhPlans.push(w);
        w.squad.forEach((i) => ids.add(i));
      }
    }
  }
  const people: Record<number, Person> = {};
  for (const i of ids) {
    const p = players.get(i);
    if (p) people[i] = { name: p.name, team: p.team, pos: p.pos, price: p.price, photo: p.photo, xp: p.xp };
  }
  // the planner's risk setting needs the spread of every projection (exported from lot 2.2 on)
  const projected = [...players.values()].filter((p) => p.xp?.length);
  const riskReady = projected.length > 0 && projected.every((p) => (p.sd?.length ?? 0) >= p.xp.length);
  const freeHit: PlanResult = { status: "optimal", gws: planner?.gws ?? [], plan: fhPlans, total_xp: 0, hits: 0, seconds: 0 };

  return (
    <>
      <PageTitle
        title="Planner"
        sub={`Transfers solved exactly over gameweeks ${meta.horizon[0]} to ${meta.horizon.at(-1)}: budget, three per club, formations, free transfers, hits and selling prices all respected.`}
      />

      <Section title="My team" sub="Load your squad and get the transfer plan that maximises projected points, hits included." id="my-team">
        <MyTeam teams={look} riskReady={riskReady} />
      </Section>

      {!planner ? (
        <Section title="Wildcard and Free Hit" id="drafts">
          <EmptyNote>The Wildcard and Free Hit drafts are produced with the next data refresh.</EmptyNote>
        </Section>
      ) : (
        <>
          <Section
            title="Chip calendar"
            sub="Double and blank gameweeks in the window, and how much a Free Hit team could score in each."
            id="chips"
          >
            <div className="scroll-x">
              <ol className="grid min-w-[40rem] grid-cols-6 gap-1.5">
                {planner.signals.map((s) => (
                  <li key={s.gw} className="rounded-md bg-stand p-3">
                    <div className="heading text-[1.3rem]">GW{s.gw}</div>
                    <div className="text-micro text-chalk-3">{s.fixtures} matches</div>
                    <div className="mt-2 text-micro text-chalk-3">Free Hit XI</div>
                    <div className="num text-[1.6rem] text-chalk">{num(s.free_hit_xp)}</div>
                    {s.doubles.length > 0 && (
                      <div className="mt-2">
                        <div className="text-micro text-signal">Double</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.doubles.map((c) => (
                            <TeamBadge key={c} team={teams.get(c)} size={18} />
                          ))}
                        </div>
                      </div>
                    )}
                    {s.blanks.length > 0 && (
                      <div className="mt-2">
                        <div className="text-micro text-flare">Blank</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.blanks.map((c) => (
                            <TeamBadge key={c} team={teams.get(c)} size={18} />
                          ))}
                        </div>
                      </div>
                    )}
                    {s.top_captain[0] && (
                      <div className="mt-2 text-micro text-chalk-3">
                        Top pick
                        <Link href={`/players/${s.top_captain[0].id}`} className="block truncate py-3 text-[0.82rem] leading-5 text-chalk-2 hover:text-chalk hover:underline">
                          {players.get(s.top_captain[0].id)?.name}
                        </Link>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
            {planner.signals.every((s) => !s.doubles.length && !s.blanks.length) && (
              <p className="mt-2 text-micro text-chalk-3">Every club plays once in each of these gameweeks, so no chip has a fixture edge yet.</p>
            )}
          </Section>

          <Section
            title="Wildcard draft"
            sub={`The best £${planner.budget.toFixed(1)}m squad from scratch, with its own transfer plan for the following weeks.`}
            id="wildcard"
          >
            {planner.wildcard.plan?.length ? (
              <PlanView plan={planner.wildcard} people={people} teams={look} gws={planner.gws} fromScratch />
            ) : (
              <EmptyNote>No Wildcard draft in this snapshot.</EmptyNote>
            )}
          </Section>

          <Section title="Free Hit, week by week" sub="The best one-week team for each gameweek, on the full budget." id="free-hit">
            {fhPlans.length ? <PlanView plan={freeHit} people={people} teams={look} gws={planner.gws} showTransfers={false} /> : <EmptyNote>No Free Hit drafts in this snapshot.</EmptyNote>}
          </Section>
        </>
      )}
    </>
  );
}
