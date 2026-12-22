import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FdrCell } from "@/components/bits";
import { CountUp } from "@/components/count-up";
import { CutOut } from "@/components/cut-out";
import { FollowTeam } from "@/components/follow-team";
import { Pitch, type PitchPlayer } from "@/components/planner/pitch";
import { TeamBadge } from "@/components/team-badge";
import { litColor } from "@/lib/color";
import { dayLabel, kickoffLabel, num } from "@/lib/format";
import type { BacktestData, Fixture, PlanResult, PlayerRow, TeamRow } from "@/lib/types";
import { cn } from "@/lib/utils";

type Action = { href: string; label: string };

/** One stop of the tour: what the page does in a few very large words, one sentence, and the way in. */
export function SceneHead({ id, title, sub, actions = [], className }: { id: string; title: string; sub: string; actions?: Action[]; className?: string }) {
  return (
    <div className={cn("scene-head", className)}>
      <h2 id={`${id}-h`} className="heading text-4xl text-balance text-chalk lg:text-6xl">
        {title}
      </h2>
      <p className="mt-4 max-w-[52ch] text-lg text-pretty text-chalk-2">{sub}</p>
      {actions.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          {actions.map((a, i) => (
            <Link key={a.href} href={a.href} className={i === 0 ? "btn" : "btn-2"}>
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Scene({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cn("mt-20 scroll-mt-6 lg:mt-32 lg:scroll-mt-28", className)}>
      {children}
    </section>
  );
}

/** My team and the planner: the best squad the budget buys, laid out on the pitch, and its first transfer. */
export function SquadScene({ plan, budget, players, teams }: { plan: PlanResult; budget: number; players: Map<number, PlayerRow>; teams: Map<number, TeamRow> }) {
  const week = plan.plan?.[0];
  if (!week) return null;
  const gws = plan.gws;
  const on = (id: number): PitchPlayer | null => {
    const p = players.get(id);
    if (!p) return null;
    const t = teams.get(p.team);
    return { id, name: p.name, team: t?.short ?? "", kit: litColor(t), glow: t?.colors.glow ?? "#8e8e98", photo: p.photo, pos: p.pos, price: p.price, xp: p.xp[0] ?? 0 };
  };
  const list = (ids: number[]) => ids.map(on).filter((p): p is PitchPlayer => p != null);
  // the first week the plan trades one player for another
  const move = plan.plan.slice(1).find((w) => w.in.length > 0 && w.out.length > 0);
  const out = move && players.get(move.out[0]);
  const into = move && players.get(move.in[0]);
  return (
    <Scene id="squad">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <div>
          <SceneHead
            id="squad"
            title={`The best squad £${budget.toFixed(0)}m buys`}
            sub={`${num(plan.total_xp, 0)} projected points over gameweeks ${gws[0]} to ${gws.at(-1)}. Give your FPL ID and the planner starts from your own team: transfers, hits, captain and chips.`}
            actions={[
              { href: "/planner", label: "Plan my transfers" },
              { href: "/team", label: "My team" },
            ]}
          />
          {move && out && into && (
            <div className="mt-10">
              <p className="text-base text-chalk-2">Its first transfer, in gameweek {move.gw}</p>
              <div className="swap mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                <Traded p={out} team={teams.get(out.team)} label="Out" />
                <ArrowRight className="size-5 text-chalk-2" aria-hidden />
                <Traded p={into} team={teams.get(into.team)} label="In" />
              </div>
            </div>
          )}
        </div>
        <div className="tilt">
          <div>
            <Pitch xi={list(week.xi)} bench={list(week.bench)} captain={week.captain} vice={week.vice} />
          </div>
        </div>
      </div>
    </Scene>
  );
}

function Traded({ p, team, label }: { p: PlayerRow; team?: TeamRow; label: "In" | "Out" }) {
  const gone = label === "Out";
  return (
    <Link href={`/players/${p.id}`} className={cn("poster flex h-44 flex-col justify-end p-4 lg:h-52", gone ? "swap-out" : "swap-in")} style={{ "--lit": gone ? "#3a3a42" : litColor(team) } as React.CSSProperties}>
      <CutOut src={p.photo} sizes="12rem" className={cn("absolute! bottom-0 left-1/2 -z-1 h-40 -translate-x-1/2 lg:h-48", gone && "opacity-60 grayscale")} />
      <span className={cn("relative z-1 text-sm font-semibold", gone ? "text-chalk-2" : "text-signal")}>{label}</span>
      <span className="relative z-1 max-w-full truncate text-lg font-bold">{p.name}</span>
    </Link>
  );
}

/** Live and the mini-leagues: every kick-off of the gameweek in order, when the points come in. */
export function MatchdayScene({ gw, fixtures, teams }: { gw: number; fixtures: Fixture[]; teams: Map<number, TeamRow> }) {
  const slots = new Map<string, Fixture[]>();
  for (const f of fixtures.filter((x) => x.kickoff).toSorted((a, b) => a.kickoff!.localeCompare(b.kickoff!))) slots.set(f.kickoff!, [...(slots.get(f.kickoff!) ?? []), f]);
  return (
    <Scene id="matchday">
      <SceneHead
        id="matchday"
        title="Every point as it lands"
        sub="Your score minute by minute, with provisional bonus and automatic substitutions, and your mini-leagues re-ranked at every goal: who has whom left to play, you against a rival, what each match changed."
        actions={[
          { href: "/live", label: "Live points" },
          { href: "/leagues", label: "My mini-leagues" },
        ]}
      />
      {slots.size > 0 && (
        <ol className="kickoffs mt-10 lg:mt-14" aria-label={`Kick-offs of gameweek ${gw}`}>
          {[...slots.entries()].map(([at, list], i) => (
            <li key={at} style={{ "--i": i } as React.CSSProperties}>
              <p className="text-sm whitespace-nowrap text-chalk-2">
                <span className="lg:block">{dayLabel(at)}</span> <span className="num ml-1 text-xl text-chalk lg:mt-1.5 lg:ml-0 lg:block lg:text-2xl">{kickoffLabel(at, { weekday: undefined })}</span>
              </p>
              <ul className="flex flex-wrap gap-x-5 gap-y-3 lg:flex-col">
                {list.map((f) => (
                  <li key={f.id} className="flex items-center gap-2">
                    <TeamBadge team={teams.get(f.home)} size={32} />
                    <span className="text-xs text-chalk-3">v</span>
                    <TeamBadge team={teams.get(f.away)} size={32} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <FollowTeam />
    </Scene>
  );
}

/** Teams: the clubs with the kindest fixtures for a forward, best first, the first one in its own light. */
export function RunsScene({ teams, gws }: { teams: Map<number, TeamRow>; gws: number[] }) {
  const rows = [...teams.values()]
    .map((t) => ({ t, goals: t.fdr.filter((f) => gws.includes(f.gw)).flatMap((f) => f.fixtures).reduce((s, f) => s + f.xg_for, 0) }))
    .toSorted((a, b) => b.goals - a.goals)
    .slice(0, 6);
  const best = rows[0]?.t;
  if (!best) return null;
  return (
    <section id="runs" aria-labelledby="runs-h" className="scene-stage mt-12 scroll-mt-0 lg:mt-20" style={{ "--lit": litColor(best) } as React.CSSProperties}>
      <div className="relative grid items-center gap-10 py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:py-32">
        <TeamBadge team={best} size={620} className="runs-crest absolute -top-10 -right-28 -z-1 size-96! opacity-20 mask-[linear-gradient(#000_30%,transparent_85%)] lg:top-1/2 lg:right-auto lg:-left-64 lg:size-[44rem]! lg:-translate-y-1/2 lg:mask-[linear-gradient(90deg,#000_30%,transparent_92%)]" />
        <SceneHead
          id="runs"
          title={`${best.name} should score the most`}
          sub={`${num(rows[0].goals)} expected goals over gameweeks ${gws[0]} to ${gws.at(-1)}. See every club's run, and where on the pitch each defence gives chances away.`}
          actions={[{ href: "/teams", label: "Every club's run" }]}
        />
        <ul className="runs space-y-1.5">
          {rows.map(({ t, goals }) => (
            <li key={t.code}>
              <Link href={`/teams/${t.code}`} className="grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-md bg-night/55 p-3 hover:bg-night/80 lg:grid-cols-[auto_2.75rem_minmax(0,1fr)_auto] lg:py-2">
                <TeamBadge team={t} size={28} />
                <span className="truncate text-base font-semibold">
                  <span className="lg:hidden">{t.name}</span>
                  <span className="max-lg:hidden">{t.short}</span>
                </span>
                <span className="runs-cells grid grid-cols-6 gap-1 max-lg:order-1 max-lg:col-span-full">
                  {gws.map((g) => {
                    const fx = t.fdr.find((f) => f.gw === g)?.fixtures ?? [];
                    return (
                      <span key={g} className="grid gap-1">
                        {fx.length ? fx.map((f, k) => <FdrCell key={k} fx={f} team={teams.get(f.opp)} mode="att" />) : <span className="min-h-9 rounded-sm border border-dashed border-line" />}
                      </span>
                    );
                  })}
                </span>
                <span className="num text-right text-2xl lg:w-14">{num(goals)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Backtest: what our captains would have scored against the crowd's, and the average miss against FPL's own forecast. */
export function ProofScene({ headline, captains }: { headline: { model: number; fpl: number; gws: number }; captains: BacktestData["captains"] }) {
  const lead = captains ? captains.ours - captains.bench : 0;
  const of = Math.max(headline.model, headline.fpl);
  return (
    <Scene id="trust">
      <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
        <SceneHead
          id="trust"
          title="Does it work?"
          sub={`Replayed on past gameweeks, knowing only what was known before each deadline. On ${headline.gws} of them FPL published a forecast of its own: this is the average miss per player, lower is better.`}
          actions={[{ href: "/backtest", label: "See the full backtest" }]}
        />
        <div>
          {[
            { label: "FPL Edge", value: headline.model, bar: "bg-chalk" },
            { label: "FPL's own forecast", value: headline.fpl, bar: "bg-dim" },
          ].map((m) => (
            <div key={m.label} className="mb-8">
              <div className="flex items-end justify-between text-lg">
                <span>{m.label}</span>
                <span className="num text-5xl lg:text-6xl">
                  <CountUp text={num(m.value, 2)} whenSeen />
                </span>
              </div>
              <div className="proof-bar mt-4 h-3 rounded-full" style={{ width: `${(m.value / of) * 100}%` }}>
                <span className={cn("block h-full rounded-full", m.bar)} />
              </div>
            </div>
          ))}
          {captains && lead > 0 && (
            <p className="text-lg text-pretty text-chalk-2">
              Over {captains.gws} gameweeks, our captains scored <strong className="font-bold text-chalk">{lead.toLocaleString("en-GB")} points more</strong> than the most owned or most captained player.
            </p>
          )}
        </div>
      </div>
    </Scene>
  );
}
