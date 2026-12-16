import type { Metadata } from "next";
import Link from "next/link";
import { EmptyNote, Opp, PageTitle, Section, Stat } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { SeriesChart } from "@/components/charts/series";
import { PlayerPhoto } from "@/components/player-photo";
import { Why } from "@/components/why";
import { kitColor } from "@/lib/color";
import { getCaptain, getMeta, playerMap, teamMap } from "@/lib/data";
import { num, pct, SEASON_SHORT, signed } from "@/lib/format";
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
      />

      <ol className="grid gap-3 lg:grid-cols-3">
        {podium.map((c, i) => {
          const p = players.get(c.id)!;
          const team = teams.get(p.team);
          return (
            <li key={c.id} className={cn("relative overflow-hidden rounded-xl bg-stand", i === 0 && "ring-2 ring-armband")}>
              <div className="flex items-end gap-3 px-4 pt-4" style={{ background: `linear-gradient(180deg, ${kitColor(team)}22, transparent)` }}>
                <div className="min-w-0 flex-1 pb-3">
                  <div className="flex items-center gap-2 text-[0.8rem] text-chalk-2">
                    <span className={cn("num rounded-sm px-1.5 py-0.5 text-[1rem]", i === 0 ? "bg-armband text-night" : "bg-stand-2 text-chalk")}>{i + 1}</span>
                    {KIND[c.kind]}
                  </div>
                  <Link href={`/players/${c.id}`} className="heading mt-1 block min-h-11 truncate py-1.5 text-[2rem] hover:underline">
                    {p.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.8rem] text-chalk-2">
                    {c.fixtures.map((f, k) => (
                      <Opp key={k} fx={f} team={teams.get(f.opp)} />
                    ))}
                    {!c.fixtures.length && <span>No fixture</span>}
                    <span>{pct(c.own / 100)} owned</span>
                  </div>
                </div>
                <PlayerPhoto src={p.photo} name={p.name} glow={team?.colors.glow} size={84} priority={i === 0} />
              </div>
              <div className="border-t border-line px-4 pt-3 pb-4">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Captain pts" value={<span className={i === 0 ? "text-armband" : undefined}>{num(c.cap)}</span>} />
                  <Stat label="20+ chance" value={pct(c.p10plus)} />
                  <Stat label="Blank risk" value={pct(c.pblank)} sub="2 pts or fewer" />
                </div>
                <div className="mt-4">
                  <Histogram hist={c.hist} threshold={10} multiplier={2} height={72} label={`${p.name} captain points distribution`} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[0.8rem] text-chalk-2">
                  <span>
                    Floor <span className="tab text-chalk">{c.p10 * 2}</span>, ceiling <span className="tab text-chalk">{c.p90 * 2}</span>
                  </span>
                  <span>
                    60+ mins <span className="tab text-chalk">{pct(c.p60)}</span>
                  </span>
                  <span>
                    Penalties{" "}
                    <span className="text-chalk">{c.pen == null ? "not on them" : c.pen === 1 ? `first choice, ${pct(c.pen_share)}` : `order ${c.pen}`}</span>
                  </span>
                </div>
                <div className="mt-2 -ml-2">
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

      <Section title="Every option" sub={`Template picks are owned by ${cap.template_own}%+ of managers; differentials by under ${cap.differential_own}%.`} id="all">
        <div className="scroll-x rounded-lg bg-stand">
          <table className="w-full min-w-[40rem] text-[0.85rem]">
            <thead className="text-left text-micro text-chalk-3">
              <tr className="border-b border-line">
                <th className="py-2 pl-4 font-normal">Player</th>
                <th className="font-normal">Fixture</th>
                <th className="text-right font-normal">Captain pts</th>
                <th className="text-right font-normal">20+</th>
                <th className="text-right font-normal">Blank</th>
                <th className="text-right font-normal">Owned</th>
                <th className="pr-4 text-right font-normal">Type</th>
              </tr>
            </thead>
            <tbody className="tab">
              {rest.map((c) => {
                const p = players.get(c.id)!;
                return (
                  <tr key={c.id} className="border-b border-line last:border-0 hover:bg-stand-2">
                    <td className="py-0 pl-4">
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
                    <td className="pr-4 text-right text-chalk-2">{KIND[c.kind]}</td>
                  </tr>
                );
              })}
            </tbody>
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
            <div className="rounded-lg bg-stand p-4">
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Our captains" value={<span className="text-armband">{bt.ours.toLocaleString("en-GB")}</span>} sub={`over ${bt.gws} gameweeks`} />
                <Stat
                  label="Benchmark"
                  value={bt.bench.toLocaleString("en-GB")}
                  sub={bt.ours >= bt.bench ? `we are ${bt.ours - bt.bench} ahead` : `we are ${bt.bench - bt.ours} behind`}
                />
                <Stat label="Beat or tied it" value={pct(bt.beat_bench + bt.tie_bench)} sub={`won ${pct(bt.beat_bench)} outright`} />
                <Stat label="Perfect hindsight" value={bt.best.toLocaleString("en-GB")} sub="best captain every week" />
              </div>
              {bt.fplxp != null && bt.ours_on_fplxp_gws != null && (
                <p className="mt-4 text-[0.82rem] text-chalk-2">
                  Against the top FPL expected-points pick ({bt.fplxp_gws} gameweeks with a fair figure): ours {bt.ours_on_fplxp_gws}, theirs {bt.fplxp}.
                </p>
              )}
              <table className="mt-4 w-full text-[0.82rem] tab">
                <thead className="text-micro text-chalk-3">
                  <tr className="border-b border-line text-left">
                    <th className="py-1.5 font-normal">Season</th>
                    <th className="text-right font-normal">GWs</th>
                    <th className="text-right font-normal">Ours</th>
                    <th className="text-right font-normal">Benchmark</th>
                    <th className="text-right font-normal">Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {bt.by_season.map((s) => (
                    <tr key={s.season} className="border-b border-line last:border-0">
                      <td className="py-1.5">
                        {SEASON_SHORT(s.season)}
                        {s.bench_kind && <span className="ml-1 text-micro text-chalk-3">({s.bench_kind === "most_captained" ? "most captained" : "most owned"})</span>}
                      </td>
                      <td className="text-right">{s.gws}</td>
                      <td className="text-right text-chalk">{s.ours}</td>
                      <td className="text-right">{s.bench}</td>
                      <td className={cn("text-right", s.ours >= s.bench ? "text-signal" : "text-flare")}>{signed(s.ours - s.bench, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-lg bg-stand p-4">
              <h3 className="mb-2 text-[0.9rem] text-chalk">Running points gap to the benchmark</h3>
              <SeriesChart
                data={bt.cumulative.map((r) => ({ k: `${SEASON_SHORT(r.season)} GW${r.gw}`, diff: r.diff }))}
                x="k"
                xTick="first-word"
                ticks={seasonStarts(bt.cumulative)}
                series={[{ key: "diff", label: "Our captains minus benchmark", color: "#d28e05" }]}
                digits={0}
                zero
                height={260}
                label="Cumulative captain points gap against the benchmark"
              />
              <p className="mt-2 text-micro text-chalk-3">Above zero: our captains had scored more in total by that point.</p>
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
