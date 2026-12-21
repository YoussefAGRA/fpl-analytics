import Link from "next/link";
import { Chips, Opp, Section } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { FixtureBoard } from "@/components/fixture-board";
import { FollowTeam } from "@/components/follow-team";
import { PlayerLine } from "@/components/player-line";
import { PlayerPhoto } from "@/components/player-photo";
import { Why } from "@/components/why";
import { getCaptain, getFixtures, getMeta, getValue, playerMap, teamMap } from "@/lib/data";
import { num, pct, POS_LABEL } from "@/lib/format";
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
  const fixtures = getFixtures().filter((f) => f.gw === gw);
  const best = bestByPosition(4);
  const value = getValue()
    .rows.filter((r) => r.flag === "undervalued")
    .slice(0, 3);
  const bt = backtestHeadline();

  return (
    <>
      <h1 className="sr-only">FPL Edge, gameweek {gw}</h1>

      {/* Captain call: the one decision every manager makes each week */}
      <section aria-labelledby="cap-h" className="turf relative overflow-hidden rounded-xl">
        <div className="grid gap-x-6 gap-y-4 p-4 md:p-7 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="flex min-w-0 gap-5">
            <PlayerPhoto src={topP.photo} name={topP.name} glow={topTeam?.colors.glow} size={160} priority className="self-end max-md:hidden xl:-mb-7" />
            <div className="min-w-0 flex-1 self-center">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <p id="cap-h" className="text-[0.85rem] text-chalk-2">
                    Captain call, gameweek {gw}
                  </p>
                  <Link href={`/players/${topP.id}`} className="heading mt-1 block truncate py-1 text-[2.6rem] text-chalk hover:underline md:text-[3.6rem]">
                    {topP.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.85rem] text-chalk-2">
                    <span>{topTeam?.name}</span>
                    {top.fixtures.map((f, i) => (
                      <Opp key={i} fx={f} team={teams.get(f.opp)} />
                    ))}
                    <span>{pct(top.own / 100)} owned</span>
                  </div>
                </div>
                <PlayerPhoto src={topP.photo} name={topP.name} glow={topTeam?.colors.glow} size={84} className="-mb-1 md:hidden" />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 md:flex md:flex-wrap">
                <div className="slab bg-armband py-2 pr-6 pl-3 text-night" style={{ "--cut": "12px" } as React.CSSProperties}>
                  <div className="num text-[2.1rem] md:text-[2.6rem]"><CountUp text={num(top.cap)} /></div>
                  <div className="text-[0.72rem] font-semibold">captain points</div>
                </div>
                <div className="rounded-md bg-night/55 px-3 py-2">
                  <div className="num text-[2.1rem] text-chalk md:text-[2.6rem]"><CountUp text={pct(top.p10plus)} /></div>
                  <div className="text-[0.72rem] text-chalk-2">chance of 20+</div>
                </div>
                <div className="rounded-md bg-night/55 px-3 py-2">
                  <div className="num text-[2.1rem] text-chalk md:text-[2.6rem]"><CountUp text={pct(top.p60)} /></div>
                  <div className="text-[0.72rem] text-chalk-2">plays 60 mins</div>
                </div>
              </div>
            </div>
          </div>
          <div className="rounded-lg bg-night/55 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[0.8rem] text-chalk-2">Points as captain, {meta.model.n_sims.toLocaleString("en-GB")} simulations</span>
              <Why title={`Why ${topP.name}?`} summary={`Expected ${num(top.xp, 2)} points before the armband, split by source.`}>
                <Breakdown comp={top.comp} />
                <p>
                  Range: 10% of simulations end at {top.p10} or fewer points, 10% at {top.p90} or more. Chance of a blank (2 or fewer):{" "}
                  {pct(top.pblank)}.
                </p>
                {top.pen != null && <p>On penalties: order {top.pen}, taking {pct(top.pen_share)} of the club&apos;s penalties.</p>}
              </Why>
            </div>
            <Histogram hist={top.hist} threshold={10} multiplier={2} height={92} label={`${topP.name} captain points`} />
            <ul className="mt-3 space-y-1">
              {alts.map((c) => {
                const p = players.get(c.id)!;
                return (
                  <li key={c.id}>
                    <Link href={`/players/${c.id}`} className="flex min-h-11 items-center justify-between gap-2 rounded px-1 hover:bg-stand-2">
                      <span className="truncate text-[0.9rem]">{p.name}</span>
                      <span className="tab text-[0.85rem] text-chalk-2">
                        {num(c.cap)} pts, {pct(c.own / 100)} owned
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <Link href="/captain" className="mt-1 flex min-h-11 items-center justify-center rounded-md border border-line text-[0.85rem] text-chalk hover:bg-stand-2">
              All captain options
            </Link>
          </div>
        </div>
      </section>

      <FollowTeam />

      {/* Desktop: fixtures and the backtest teaser stack on the left, picks run down the right. Phone: DOM order. */}
      <div className="mt-10 grid gap-x-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <Section title={`Gameweek ${gw} predictions`} sub="Expected goals and outcome odds from our team model, blended with the bookmakers' odds once they are out. The big score is the likeliest score of the likeliest result; the likeliest exact scores are listed under each match." id="fixtures" className="lg:col-start-1 lg:row-start-1">
          <FixtureBoard fixtures={fixtures} teams={teams} />
          <Link href="/fixtures" className="mt-3 flex min-h-11 items-center justify-center rounded-md border border-line text-[0.85rem] text-chalk hover:bg-stand-2">
            Live scores and the next gameweeks
          </Link>
        </Section>

        <div className="max-lg:mt-10 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Section title="Best picks this week" sub="Highest projected points by position, players likely to play." id="best" className="lg:mt-0">
            <div className="space-y-5">
              {(["FWD", "MID", "DEF", "GKP"] as Pos[]).map((pos) => (
                <div key={pos}>
                  <h3 className="mb-1.5 text-[0.8rem] text-chalk-3">{POS_LABEL[pos]}s</h3>
                  <ul className="space-y-1.5">
                    {best[pos].map((p) => (
                      <li key={p.id}>
                        <PlayerLine p={p} team={teams.get(p.team)} fixtures={teamFixtures(p.team, gw)} teams={teams} value={num(p.xp[0])} valueLabel="projected" />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <Link href="/scout" className="mt-3 flex min-h-11 items-center justify-center rounded-md border border-line text-[0.85rem] text-chalk hover:bg-stand-2">
              Scout every player
            </Link>
          </Section>

          {value.length > 0 && (
            <Section title="Due a turn" sub="Getting into good positions, not yet rewarded in points." id="value">
              <ul className="space-y-1.5">
                {value.map((r) => {
                  const p = players.get(r.id)!;
                  return (
                    <li key={r.id}>
                      <PlayerLine
                        p={p}
                        team={teams.get(p.team)}
                        value={num(r.xp3)}
                        valueLabel="next 3 GWs"
                        sub={<Chips chips={r.chips.slice(0, 2)} className="mt-1.5" />}
                      />
                    </li>
                  );
                })}
              </ul>
              <Link href="/scout#value" className="mt-3 flex min-h-11 items-center justify-center rounded-md border border-line text-[0.85rem] text-chalk hover:bg-stand-2">
                Hidden value list
              </Link>
            </Section>
          )}
        </div>

        {bt && (
          <Section title="Does it work?" id="trust" className="lg:col-start-1 lg:row-start-2 lg:self-start">
            <Link href="/backtest" className="block rounded-lg bg-stand p-4 hover:bg-stand-2">
              <p className="text-[0.9rem] text-chalk-2">
                Tested week by week on {bt.gws} past gameweeks, predicting only from what was known before each deadline.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <div className="text-micro text-chalk-3">Our average miss</div>
                  <div className="num mt-1 text-[2.2rem] text-armband"><CountUp text={num(bt.model.mae, 2)} /></div>
                  <div className="text-micro text-chalk-2">points per player</div>
                </div>
                <div>
                  <div className="text-micro text-chalk-3">FPL&apos;s own forecast</div>
                  <div className="num mt-1 text-[2.2rem] text-chalk"><CountUp text={num(bt.fpl.mae, 2)} /></div>
                  <div className="text-micro text-chalk-2">points per player</div>
                </div>
              </div>
              <p className="mt-3 text-[0.85rem] text-chalk underline decoration-chalk-3 underline-offset-4">See the full backtest</p>
            </Link>
          </Section>
        )}
      </div>
    </>
  );
}
