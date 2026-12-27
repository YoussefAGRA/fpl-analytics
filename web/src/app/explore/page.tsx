import Link from "next/link";
import { BestPicks } from "@/components/best-picks";
import { Chips } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { FixtureBoard } from "@/components/fixture-board";
import { LineUpNames, Opening } from "@/components/home/opening";
import { MatchdayScene, ProofScene, RunsScene, Scene, SceneHead, SquadScene } from "@/components/home/scenes";
import { PlayerLine } from "@/components/player-line";
import { ProjectionsDate } from "@/components/projections-date";
import { CutOut } from "@/components/cut-out";
import { Stage, StageName } from "@/components/stage";
import { Why } from "@/components/why";
import { getBacktest, getCaptain, getFixtures, getMeta, getPlanner, getValue, playerMap, teamMap } from "@/lib/data";
import { litColor } from "@/lib/color";
import { kickoffLabel, num, pct } from "@/lib/format";
import type { Pos } from "@/lib/types";
import { available, backtestHeadline, bestByPosition, teamFixtures } from "@/lib/view";
import { CountUp } from "@/components/count-up";

export const metadata = { title: "Explore" };

export default function Explore() {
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
    .rows.filter((r) => r.flag === "undervalued" && available(players.get(r.id)!))
    .slice(0, 3);
  const bt = backtestHeadline();
  const planner = getPlanner();
  // on the opening stage: the captain pick, then the next highest projections
  const lineUp = cap.candidates.slice(0, 5).map((c) => {
    const p = players.get(c.id)!;
    return { id: p.id, name: p.name, photo: p.photo, lit: litColor(teams.get(p.team)), value: num(c.xp) };
  });

  const opponents = (fx: { opp: number; home: boolean }[]) => fx.map((f) => `${f.home ? "at home to" : "away at"} ${teams.get(f.opp)?.name ?? "?"}`).join(" and ");
  const short = (team: number) => teamFixtures(team, gw).map((f) => `${teams.get(f.opp)?.short ?? "?"} (${f.home ? "H" : "A"})`).join(", ");

  return (
    <>
      <Opening gw={gw} players={lineUp}>
        <p className="max-w-[44ch] text-lg leading-snug font-medium text-pretty text-white lg:text-xl">
          Who to captain, who to buy and how your <span className="whitespace-nowrap">mini-league</span> stands.
        </p>
        <div className="mt-4 flex flex-wrap gap-2 lg:mt-5">
          <Link href="#captain" className="btn">
            Captain pick
          </Link>
          <Link href="/live" className="btn-2">
            Follow my team
          </Link>
        </div>
        <LineUpNames players={lineUp} label={`Projected points, gameweek ${gw}`} className="mt-2 lg:mt-3" />
        <ProjectionsDate className="text-white/85" />
      </Opening>

      {/* Captain call: the one decision every manager makes each week */}
      <Stage id="captain" lit={litColor(topTeam)} photo={topP.photo} labelledby="cap-h" lead={false}>
        <h2 id="cap-h" className="text-base text-white/85 lg:text-lg">
          Captain for GW{gw}. Deadline {kickoffLabel(deadline, { day: "numeric", month: "short" })}.
        </h2>
        <Link href={`/players/${topP.id}`} className="heading mt-2 block min-h-11 text-white decoration-4 underline-offset-8 hover:underline">
          <StageName>{topP.name}</StageName>
        </Link>
        <p className="mt-3 text-base text-white/85 lg:text-lg">
          {topTeam?.name}, {opponents(top.fixtures) || "no fixture"}. {pct(top.own / 100)} owned, {pct(top.p60)} to play 60 minutes.
        </p>
        <div className="mt-7 flex items-end gap-5 lg:gap-9">
          <div className="shrink-0">
            <div className="num -ml-[0.04em] text-7xl text-white lg:text-8xl">
              <CountUp text={num(top.cap)} whenSeen />
            </div>
            <p className="mt-3 text-sm text-white/85">
              projected points
              <br />
              with the armband
            </p>
          </div>
          <div className="grow-bars min-w-0 flex-1 lg:max-w-88">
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
              Before doubling, the 10th and 90th percentiles are {top.p10} and {top.p90} points. A blank means 2 points or fewer, or 4 or fewer as captain. The chance is {pct(top.pblank)}.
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
                <span className="flex items-baseline gap-2 lg:max-xl:flex-col lg:max-xl:gap-0">
                  <span className="num text-4xl xl:text-5xl">{num(c.cap)}</span>
                  <span className="text-sm text-chalk-2">pts, {pct(c.own / 100)} owned</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      {planner && <SquadScene plan={planner.wildcard} budget={planner.budget} players={players} teams={teams} />}

      <MatchdayScene gw={gw} fixtures={fixtures} teams={teams} />

      <Scene id="fixtures">
        <SceneHead
          id="fixtures"
          title={`Gameweek\u00a0${gw} projections`}
          sub="See how many goals each team is expected to score on average, plus the chances of a win or draw. We factor in bookmaker odds when available."
          actions={[{ href: "/fixtures", label: "Live scores and the next gameweeks" }]}
          className="mb-10"
        />
        <FixtureBoard fixtures={fixtures} teams={teams} rail />
      </Scene>

      <Scene id="best">
        <SceneHead
          id="best"
          title="Scout every player"
          sub="The highest projected points of the week by position, among players likely to play. In Scout, sort and filter the whole league."
          actions={[{ href: "/scout", label: "Open Scout" }]}
          className="mb-8"
        />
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
        {value.length > 0 && (
          <div className="mt-12">
            <h3 id="value" className="heading text-2xl text-chalk lg:text-3xl">
              Due a turn
            </h3>
            <p className="mt-2 text-base text-chalk-3">Getting into good positions, not yet rewarded in points</p>
            <ul className="mt-5 grid gap-2 lg:grid-cols-3 lg:gap-4">
              {value.map((r) => {
                const p = players.get(r.id)!;
                return (
                  <li key={r.id}>
                    <PlayerLine p={p} team={teams.get(p.team)} value={num(r.xp3)} valueLabel="next 3 GWs" sub={<Chips chips={r.chips.slice(0, 2)} className="mt-1" />} className="h-full" />
                  </li>
                );
              })}
            </ul>
            <Link href="/scout#value" className="btn-2 mt-5">
              Hidden value list
            </Link>
          </div>
        )}
      </Scene>

      <RunsScene teams={teams} gws={meta.horizon} />

      {bt && <ProofScene headline={{ model: bt.model.mae, fpl: bt.fpl.mae, gws: bt.gws }} captains={getBacktest()?.captains ?? null} />}
    </>
  );
}
