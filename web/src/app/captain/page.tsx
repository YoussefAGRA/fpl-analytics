import { SortableRows } from "@/components/sort";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyNote, Opp, PageTitle, Section, Stat } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { SeriesChart } from "@/components/charts/series";
import { CountUp } from "@/components/count-up";
import { CutOut } from "@/components/cut-out";
import { Why } from "@/components/why";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getCaptain, getMeta, playerMap, teamMap } from "@/lib/data";
import { CAPTAIN_BLANK_LABEL, num, pct, SEASON_SHORT, signed } from "@/lib/format";
import type { Candidate } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Captain", description: "Who to give the armband this gameweek, from 10,000+ simulated matches." };

const KIND: Record<Candidate["kind"], string> = { template: "Template pick", balanced: "Balanced", differential: "Differential" };

export default function CaptainPage() {
  const meta = getMeta();
  const cap = getCaptain();
  const players = playerMap();
  const teams = teamMap();
  const podium = cap.candidates.slice(0, 3);
  const rest = cap.candidates.slice(3);
  const bt = cap.backtest;
  const benchLabel = bt && Object.keys(bt.bench_kinds).length ? benchName(bt.bench_kinds) : "the most-captained player";

  return (
    <>
      <PageTitle
        title={`Captain, gameweek ${cap.gw}`}
        sub={`Each option is played out ${meta.model.n_sims.toLocaleString("en-GB")} times: minutes, goals, assists, clean sheets and bonus. Points shown are doubled for the armband.`}
      >
        <ProjectionsDate />
      </PageTitle>

      <ol className="grid gap-3 lg:grid-cols-3">
        {podium.map((c, i) => {
          const p = players.get(c.id)!;
          const team = teams.get(p.team);
          return (
            <li key={c.id} className="overflow-hidden rounded-lg bg-stand">
              <div className="poster group h-72 rounded-none p-5 lg:h-84" style={{ "--lit": litColor(team) } as React.CSSProperties}>
                <CutOut
                  src={p.photo}
                  priority={i === 0}
                  sizes="20rem"
                  className="absolute! -right-8 bottom-0 -z-1 h-64 transition-[scale] duration-400 ease-swift group-hover:scale-104 lg:h-76"
                />
                <div className="num text-6xl text-white lg:text-7xl">
                  <CountUp text={num(c.cap)} />
                </div>
                <p className="mt-2 text-sm text-white/85">captain points</p>
                <div className="absolute inset-x-5 bottom-4 z-1">
                  <Link href={`/players/${c.id}`} className="heading block min-h-11 truncate py-1 text-4xl text-white hover:underline">
                    {p.name}
                  </Link>
                  <div className="flex flex-wrap items-center gap-x-3 text-sm text-white/85">
                    {c.fixtures.map((f, k) => (
                      <Opp key={k} fx={f} team={teams.get(f.opp)} />
                    ))}
                    {!c.fixtures.length && <span>No fixture</span>}
                    <span>{pct(c.own / 100)} owned</span>
                    <span>{KIND[c.kind]}</span>
                  </div>
                </div>
              </div>
              <div className="p-5">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="20+ chance" value={pct(c.p10plus)} />
                  <Stat label="Blank risk" value={pct(c.pblank)} sub={CAPTAIN_BLANK_LABEL} />
                  <Stat label="60+ mins" value={pct(c.p60)} />
                </div>
                <div className="mt-4">
                  <Histogram hist={c.hist} threshold={10} multiplier={2} height={72} label={`${p.name} captain points distribution`} />
                </div>
                <p className="mt-4 text-sm text-chalk-2">
                  Floor <span className="text-chalk">{c.p10 * 2}</span>, ceiling <span className="text-chalk">{c.p90 * 2}</span>. Penalties:{" "}
                  <span className="text-chalk">{c.pen == null ? "not on them" : c.pen === 1 ? `first choice, ${pct(c.pen_share)}` : `order ${c.pen}`}</span>
                </p>
                <div className="mt-4">
                  <Why title={`${p.name}: where the points come from`} summary={`${num(c.xp, 2)} expected points before the armband.`}>
                    <Breakdown comp={c.comp} />
                    <p>Floor and ceiling are the 10th and 90th percentile of simulated captain points.</p>
                  </Why>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <Section title="Every option" sub={`Template picks are owned by ${cap.template_own}%+ of managers; differentials by under ${cap.differential_own}%`} id="all">
        <div className="scroll-x rounded-lg bg-stand">
          <table className="data w-full min-w-[40rem] text-base">
            <SortableRows headClass="text-left text-xs text-chalk-3" rowClass="border-b border-line" bodyClass="tab"
              columns={[
                { text: "Player", ascending: true },
                { text: "Fixture", ascending: true },
                { text: "Captain pts", className: "text-right font-normal" },
                { text: "20+", className: "text-right font-normal" },
                { text: CAPTAIN_BLANK_LABEL, ascending: true, className: "text-right font-normal" },
                { text: "Owned", className: "text-right font-normal" },
                { text: "Type", ascending: true, className: "text-right font-normal" },
              ]}
              rows={rest.map((c) => {
                const p = players.get(c.id)!;
                return {
                  values: [p.name, c.fixtures.map(f => teams.get(f.opp)?.short).join(", "), c.cap, c.p10plus, c.pblank, c.own, KIND[c.kind]],
                  cells: (
                    <tr key={c.id} className="border-b border-line last:border-0 hover:bg-stand-2">
                      <td className="py-0">
                        <Link href={`/players/${c.id}`} className="flex min-h-11 items-center font-medium text-chalk hover:underline">
                          {p.name}
                        </Link>
                      </td>
                      <td className="text-chalk-2">
                        {c.fixtures.map((f, k) => (
                          <Opp key={k} fx={f} team={teams.get(f.opp)} compact />
                        ))}
                      </td>
                      <td className="text-right text-chalk">{num(c.cap)}</td>
                      <td className="text-right">{pct(c.p10plus)}</td>
                      <td className="text-right">{pct(c.pblank)}</td>
                      <td className="text-right">{pct(c.own / 100)}</td>
                      <td className="text-right text-chalk-2">{KIND[c.kind]}</td>
                    </tr>
                  ),
                };
              })}
            />
          </table>
        </div>
      </Section>

      <Section
        title="Would it have worked?"
        sub={`Our captain each past gameweek, picked from data known before the deadline, against ${benchLabel}. Captain points, doubled.`}
        id="backtest"
      >
        {!bt ? (
          <EmptyNote>The captain backtest runs with the full model backtest.</EmptyNote>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="rounded-lg bg-stand p-4 lg:p-6">
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Our captains" value={bt.ours.toLocaleString("en-GB")} sub={`over ${bt.gws} gameweeks`} />
                <Stat
                  label="Benchmark"
                  value={bt.bench.toLocaleString("en-GB")}
                  sub={bt.ours >= bt.bench ? `we are ${bt.ours - bt.bench} ahead` : `we are ${bt.bench - bt.ours} behind`}
                />
                <Stat label="Beat or tied it" value={pct(bt.beat_bench + bt.tie_bench)} sub={`won ${pct(bt.beat_bench)} outright`} />
                <Stat label="Perfect hindsight" value={bt.best.toLocaleString("en-GB")} sub="best captain every week" />
              </div>
              {bt.fplxp != null && bt.ours_on_fplxp_gws != null && (
                <p className="mt-4 text-sm text-chalk-2">
                  Against the top FPL expected-points pick ({bt.fplxp_gws} gameweeks with a fair figure): ours {bt.ours_on_fplxp_gws}, theirs {bt.fplxp}.
                </p>
              )}
              <table className="data [--edge:0px] mt-4 w-full text-sm tab">
                <SortableRows rowClass="border-b border-line text-left"
                  columns={[
                    { text: "Season" },
                    { text: "GWs", className: "text-right font-normal" },
                    { text: "Ours", className: "text-right font-normal" },
                    { text: "Benchmark", className: "text-right font-normal" },
                    { text: "Diff", className: "text-right font-normal" },
                  ]}
                  rows={bt.by_season.map((s) => ({
                    values: [s.season, s.gws, s.ours, s.bench, s.ours - s.bench],
                    cells: (
                      <tr key={s.season} className="border-b border-line last:border-0">
                        <td>
                          {SEASON_SHORT(s.season)}
                          {s.bench_kind && <span className="ml-1 text-xs text-chalk-3 max-sm:ml-0 max-sm:block">({s.bench_kind === "most_captained" ? "most captained" : "most owned"})</span>}
                        </td>
                        <td className="text-right">{s.gws}</td>
                        <td className="text-right text-chalk">{s.ours}</td>
                        <td className="text-right">{s.bench}</td>
                        <td className={cn("text-right", s.ours >= s.bench ? "text-signal" : "text-flare")}>{signed(s.ours - s.bench, 0)}</td>
                      </tr>
                    ),
                  }))}
                />
              </table>
            </div>
            <div className="rounded-lg bg-stand p-4 lg:p-6">
              <h3 className="mb-2 text-lg font-semibold text-chalk">Running points gap to the benchmark</h3>
              <SeriesChart
                data={bt.cumulative.map((r) => ({ k: `${SEASON_SHORT(r.season)} GW${r.gw}`, diff: r.diff }))}
                x="k"
                xTick="first-word"
                ticks={seasonStarts(bt.cumulative)}
                series={[{ key: "diff", label: "Our captains minus benchmark", color: "#ffffff" }]}
                digits={0}
                zero
                height={260}
                label="Cumulative captain points gap against the benchmark"
              />
              <p className="mt-2 text-xs text-chalk-3">Above zero: our captains had scored more in total by that point</p>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}

/** One x tick per season, at its first gameweek. */
function seasonStarts(rows: { season: string; gw: number }[]) {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.season) && seen.add(r.season)).map((r) => `${SEASON_SHORT(r.season)} GW${r.gw}`);
}

function benchName(kinds: Record<string, number>) {
  const hasCaptained = (kinds.most_captained ?? 0) > 0;
  const hasOwned = (kinds.most_owned ?? 0) > 0;
  if (hasCaptained && hasOwned) return "the most-captained player (most-owned where captaincy data is missing)";
  return hasOwned ? "the most-owned player (captaincy data is not archived for past seasons)" : "the most-captained player";
}
