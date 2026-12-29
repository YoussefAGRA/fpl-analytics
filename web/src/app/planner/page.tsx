import type { Metadata } from "next";
import Link from "next/link";
import { EmptyNote, Section } from "@/components/bits";
import { MyTeam } from "@/components/planner/my-team";
import { PlanView, type Person, type TeamLook } from "@/components/planner/plan-view";
import { SectionTabs } from "@/components/shell/section-tabs";
import { TeamBadge } from "@/components/team-badge";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getFixtures, getMeta, getPlanner, playerMap, teamMap } from "@/lib/data";
import type { Calendar } from "@/lib/draft";
import { num } from "@/lib/format";
import type { PlanResult } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Planner",
  description: "Transfer plans for your own FPL team, a Wildcard draft and the best Free Hit XI for each gameweek.",
};

export default function PlannerPage() {
  const meta = getMeta();
  const planner = getPlanner();
  const players = playerMap();
  const teams = teamMap();
  const look: TeamLook = Object.fromEntries([...teams.values()].map((t) => [t.code, { short: t.short, kit: litColor(t), glow: t.colors.glow }]));

  // Keep the read-only draft cards separate from the editable player market.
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
  // the rest of the season (lot 3): doubles, blanks and the half-season chip reset
  const calendar = meta.calendar;
  const chipEnd = Math.min(...meta.rules.squad.chips.filter((c) => c.start <= meta.state.next && c.stop >= meta.state.next).map((c) => c.stop), 99);
  // the week the current chips expire, marked only when a new set opens the week after (the half-season reset)
  const firstHalfEnd = calendar?.weeks.some((w) => w.gw === chipEnd + 1) ? chipEnd : null;
  const clubs = (codes: number[]) => codes.map((c) => teams.get(c)?.short ?? c).join(", ");
  const freeHit: PlanResult = { status: "optimal", gws: planner?.gws ?? [], plan: fhPlans, total_xp: 0, hits: 0, seconds: 0 };

  const fixtures: Calendar["fixtures"] = {};
  for (const f of getFixtures()) {
    const round = fixtures[f.gw] ??= {};
    for (const team of [f.home, f.away]) {
      const opp = teams.get(team === f.home ? f.away : f.home)?.short;
      round[team] = [round[team], opp + (team === f.home ? " H" : " A")].filter(Boolean).join(" · ");
    }
  }
  const editor: Calendar = {
    season: meta.season, weeks: meta.horizon, deadlines: meta.deadlines, rules: meta.rules.squad, fixtures,
    players: Object.fromEntries([...players].map(([id, p]) => [id, {
      id, name: p.name, team: p.team, price: p.price, pos: p.pos, photo: p.photo, status: p.status, xp: p.xp ?? [],
    }])),
  };
  return (
    <>
      <h1 className="heading mb-3 text-3xl max-lg:sr-only">Planner</h1>
      <SectionTabs group="team" />
      <section aria-label="My team" id="my-team">
        <MyTeam teams={look} riskReady={riskReady} editor={editor} />
      </section>
      <div className="mt-5"><ProjectionsDate /></div>

      {!planner ? (
        <Section title="Wildcard and Free Hit" id="drafts">
          <EmptyNote>The Wildcard and Free Hit drafts are produced with the next data refresh.</EmptyNote>
        </Section>
      ) : (
        <>
          <Section
            title="Chip calendar"
            sub="Chips pay most when clubs play twice (a double) or not at all (a blank)"
            id="chips"
          >
            <div className="scroll-x">
              <ol className="grid min-w-[40rem] grid-cols-6 gap-2">
                {planner.signals.map((s) => (
                  <li key={s.gw} className="rounded-lg bg-stand p-3 lg:p-4">
                    <div className="heading text-xl">GW{s.gw}</div>
                    <div className="text-xs text-chalk-3">{s.fixtures} matches</div>
                    <div className="mt-2 text-xs text-chalk-3">Best team, points</div>
                    <div className="num mt-1 text-2xl text-chalk">{num(s.free_hit_xp)}</div>
                    {s.doubles.length > 0 && (
                      <div className="mt-2">
                        <div className="text-xs text-signal">Double</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.doubles.map((c) => (
                            <TeamBadge key={c} team={teams.get(c)} size={20} />
                          ))}
                        </div>
                      </div>
                    )}
                    {s.blanks.length > 0 && (
                      <div className="mt-2">
                        <div className="text-xs text-flare">Blank</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.blanks.map((c) => (
                            <TeamBadge key={c} team={teams.get(c)} size={20} />
                          ))}
                        </div>
                      </div>
                    )}
                    {s.top_captain[0] && (
                      <div className="mt-2 text-xs text-chalk-3">
                        Top pick
                        <Link href={`/players/${s.top_captain[0].id}`} className="narrow block truncate py-3 text-sm leading-5 text-chalk-2 hover:text-chalk hover:underline">
                          {players.get(s.top_captain[0].id)?.name}
                        </Link>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
            {planner.signals.every((s) => !s.doubles.length && !s.blanks.length) && (
              <p className="mt-2 text-xs text-chalk-3">Every club plays once in each of these gameweeks, so no chip has a fixture edge yet.</p>
            )}
            {calendar && calendar.weeks.length > 0 && (
              <div className="mt-5">
                <h3 className="text-lg font-semibold text-chalk">Rest of the season</h3>
                <p className="mt-1 text-sm text-chalk-2">
                  {firstHalfEnd ? `Chips not played by the GW${firstHalfEnd} deadline are lost; a new set opens in GW${firstHalfEnd + 1}. ` : ""}
                  Doubles (D) and blanks (B) are those known today.
                </p>
                <ol className="mt-2 flex flex-wrap gap-1" aria-label="Gameweeks left">
                  {calendar.weeks.map((w) => {
                    const d = w.doubles.length;
                    const b = w.blanks.length;
                    const label = [`GW${w.gw}`, d ? `${d} club${d > 1 ? "s" : ""} play twice: ${clubs(w.doubles)}` : "", b ? `${b} club${b > 1 ? "s" : ""} without a match: ${clubs(w.blanks)}` : ""]
                      .filter(Boolean)
                      .join(". ");
                    return (
                      <li
                        key={w.gw}
                        title={label}
                        aria-label={label}
                        className={cn(
                          "w-[3.4rem] rounded-md bg-stand px-1 py-2 text-center",
                          firstHalfEnd && w.gw === firstHalfEnd && "ring-1 ring-flare/70",
                          firstHalfEnd && w.gw === firstHalfEnd + 1 && "ml-3",
                        )}
                      >
                        <div className="text-xs font-semibold text-chalk tab">{w.gw}</div>
                        <div className="h-4 text-xs leading-4">
                          {d > 0 && <span className="text-signal">D{d}</span>}
                          {d > 0 && b > 0 && " "}
                          {b > 0 && <span className="text-flare">B{b}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-2 text-xs text-chalk-3">
                  {calendar.weeks.every((w) => !w.doubles.length && !w.blanks.length) ? "No double or blank gameweek is scheduled yet. " : ""}
                  {calendar.unscheduled > 0
                    ? `${calendar.unscheduled} postponed match${calendar.unscheduled > 1 ? "es have" : " has"} no gameweek yet: a double follows when FPL sets the date.`
                    : "Cup ties usually create blanks and doubles from February on."}
                </p>
              </div>
            )}
          </Section>

          <Section
            title="Wildcard draft"
            sub={`Playing your Wildcard? This is the best squad for £${planner.budget.toFixed(1)}m, and the transfers to make after it`}
            id="wildcard"
          >
            {planner.wildcard.plan?.length ? (
              <PlanView plan={planner.wildcard} people={people} teams={look} gws={planner.gws} fromScratch />
            ) : (
              <EmptyNote>No Wildcard draft in this snapshot.</EmptyNote>
            )}
          </Section>

          <Section title="Free Hit, week by week" sub="Playing your Free Hit? This is the best team for a single gameweek, on the full budget" id="free-hit">
            {fhPlans.length ? <PlanView plan={freeHit} people={people} teams={look} gws={planner.gws} showTransfers={false} /> : <EmptyNote>No Free Hit drafts in this snapshot.</EmptyNote>}
          </Section>
        </>
      )}
    </>
  );
}
