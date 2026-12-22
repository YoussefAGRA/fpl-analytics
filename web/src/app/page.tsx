import Link from "next/link";
import { BestPicks } from "@/components/best-picks";
import { Chips, Section } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { FixtureBoard } from "@/components/fixture-board";
import { FollowTeam } from "@/components/follow-team";
import { PlayerLine } from "@/components/player-line";
import { CutOut } from "@/components/cut-out";
import { Stage, StageName } from "@/components/stage";
import { Why } from "@/components/why";
import { getCaptain, getFixtures, getMeta, getValue, playerMap, teamMap } from "@/lib/data";
import { litColor } from "@/lib/color";
import { kickoffLabel, num, pct } from "@/lib/format";
import type { Pos } from "@/lib/types";
import { backtestHeadline, bestByPosition, teamFixtures } from "@/lib/view";
import { CountUp } from "@/components/count-up";

export default function Home() {
  const meta = getMeta();
  const gw = meta.state.next;
  const cap = getCaptain();
  const players = playerMap();
  const teams = teamMap();
  const top = cap.candidates[0];
  const topP = players.get(top.id)!;
  const topTeam = teams.get(topP.team);
  const alts = cap.candidates.slice(1, 4);
  const deadline = meta.deadlines[String(gw)] ?? meta.state.next_deadline;
  const fixtures = getFixtures().filter((f) => f.gw === gw);
  const best = bestByPosition(4);
  const value = getValue()
    .rows.filter((r) => r.flag === "undervalued")
    .slice(0, 3);
  const bt = backtestHeadline();

  const opponents = (fx: { opp: number; home: boolean }[]) => fx.map((f) => `${f.home ? "at home to" : "away at"} ${teams.get(f.opp)?.name ?? "?"}`).join(" and ");
  const short = (team: number) => teamFixtures(team, gw).map((f) => `${teams.get(f.opp)?.short ?? "?"} (${f.home ? "H" : "A"})`).join(", ");

  return (
    <>
      {/* Captain call: the one decision every manager makes each week */}
      <Stage lit={litColor(topTeam)} photo={topP.photo} labelledby="cap-h">
        <h1 className="sr-only">FPL Edge, gameweek {gw}</h1>
        <p id="cap-h" className="text-base text-white/85 lg:text-lg">
          Captain for GW{gw}. Deadline {kickoffLabel(deadline, { day: "numeric", month: "short" })}.
        </p>
        <Link href={`/players/${topP.id}`} className="heading mt-2 block min-h-11 text-white decoration-4 underline-offset-8 hover:underline">
          <StageName>{topP.name}</StageName>
        </Link>
        <p className="mt-3 text-base text-white/85 lg:text-lg">
          {topTeam?.name}, {opponents(top.fixtures) || "no fixture"}. {pct(top.own / 100)} owned, {pct(top.p60)} to play 60 minutes.
        </p>
        <div className="mt-7 flex items-end gap-5 lg:gap-9">
          <div className="shrink-0">
            <div className="num -ml-[0.04em] text-7xl text-white lg:text-8xl">
              <CountUp text={num(top.cap)} />
            </div>
            <p className="mt-3 text-sm text-white/85">
              projected points
              <br />
              with the armband
            </p>
          </div>
          <div className="min-w-0 flex-1 lg:max-w-88">
            <Histogram hist={top.hist} threshold={10} multiplier={2} height={76} label={`${topP.name} captain points`} />
            <p className="mt-1 text-sm text-white/85">
              {pct(top.p10plus)} of {meta.model.n_sims.toLocaleString("en-GB")} simulations reach 20
            </p>
          </div>
        </div>
        <div className="mt-7 flex flex-wrap gap-2">
          <Link href="/captain" className="btn">
            All captain options
          </Link>
          <Why title={`Why ${topP.name}?`} label={`Why ${topP.name}?`} summary={`Expected ${num(top.xp, 2)} points before the armband, split by source.`}>
            <Breakdown comp={top.comp} />
            <p>
              Range: 10% of simulations end at {top.p10} or fewer points, 10% at {top.p90} or more. Chance of a blank (2 or fewer): {pct(top.pblank)}.
            </p>
            {top.pen != null && <p>On penalties: order {top.pen}, taking {pct(top.pen_share)} of the club&apos;s penalties.</p>}
          </Why>
        </div>
      </Stage>

      <ul className="relative grid gap-3 lg:grid-cols-3 lg:gap-4" aria-label="Next best captains">
        {alts.map((c) => {
          const p = players.get(c.id)!;
          return (
            <li key={c.id}>
              <Link
                href={`/players/${c.id}`}
                className="lit group relative isolate flex h-28 flex-col justify-between overflow-hidden rounded-lg p-4 lg:h-36 lg:p-6"
                style={{ "--lit": litColor(teams.get(p.team)) } as React.CSSProperties}
              >
                <CutOut src={p.photo} sizes="12rem" className="absolute! right-1 -bottom-7 -z-1 h-36 transition-[scale] duration-400 ease-swift group-hover:scale-104 lg:-bottom-9 lg:h-46" />
                <span className="text-lg font-bold">{p.name}</span>
                <span className="flex items-baseline gap-2">
                  <span className="num text-4xl lg:text-5xl">{num(c.cap)}</span>
                  <span className="text-sm text-chalk-2">pts, {pct(c.own / 100)} owned</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <FollowTeam />

      <Section title="Best picks this week" sub="Highest projected points by position, players likely to play" id="best">
        <BestPicks
          picks={(["FWD", "MID", "DEF", "GKP"] as Pos[]).flatMap((pos) =>
            best[pos].map((p) => ({
              id: p.id,
              name: p.name,
              photo: p.photo,
              lit: litColor(teams.get(p.team)),
              pos,
              xp: p.xp[0] ?? 0,
              sub: `${short(p.team)}, £${p.price.toFixed(1)}m`,
            })),
          )}
        />
        <Link href="/scout" className="btn-2 mt-5">
          Scout every player
        </Link>
      </Section>

      <Section
        title={`Gameweek ${gw} predictions`}
        sub="Expected goals and outcome odds from our team model, blended with the bookmakers' odds once they are out. The big score is the likeliest score of the likeliest result."
        id="fixtures"
      >
        <FixtureBoard fixtures={fixtures} teams={teams} rail />
        <Link href="/fixtures" className="btn-2 mt-5">
          Live scores and the next gameweeks
        </Link>
      </Section>

      <div className="mt-12 grid gap-x-14 gap-y-12 lg:mt-16 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {value.length > 0 && (
          <Section title="Due a turn" sub="Getting into good positions, not yet rewarded in points" id="value">
            <ul className="space-y-2">
              {value.map((r) => {
                const p = players.get(r.id)!;
                return (
                  <li key={r.id}>
                    <PlayerLine p={p} team={teams.get(p.team)} value={num(r.xp3)} valueLabel="next 3 GWs" sub={<Chips chips={r.chips.slice(0, 2)} className="mt-1" />} />
                  </li>
                );
              })}
            </ul>
            <Link href="/scout#value" className="btn-2 mt-5">
              Hidden value list
            </Link>
          </Section>
        )}
        {bt && (
          <Section title="Does it work?" sub={`Average miss per player on ${bt.gws} past gameweeks, predicting only from what was known before each deadline. Lower is better.`} id="trust" className="mt-0 lg:mt-0">
            <Miss label="FPL Edge" value={bt.model.mae} of={Math.max(bt.model.mae, bt.fpl.mae)} ours />
            <Miss label="FPL's own forecast" value={bt.fpl.mae} of={Math.max(bt.model.mae, bt.fpl.mae)} />
            <Link href="/backtest" className="btn-2 mt-7">
              See the full backtest
            </Link>
          </Section>
        )}
      </div>
    </>
  );
}

/** one average miss, as a figure and a bar on the same scale as the other's */
function Miss({ label, value, of, ours = false }: { label: string; value: number; of: number; ours?: boolean }) {
  return (
    <div className="mt-5">
      <div className="flex items-end justify-between text-lg">
        <span>{label}</span>
        <span className="num text-4xl">
          <CountUp text={num(value, 2)} />
        </span>
      </div>
      <div className="mt-3 h-2.5 rounded-full" style={{ width: `${(value / of) * 100}%`, background: ours ? "var(--color-chalk)" : "var(--color-dim)" }} />
    </div>
  );
}
