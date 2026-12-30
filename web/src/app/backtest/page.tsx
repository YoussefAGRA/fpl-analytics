import { SortableRows } from "@/components/sort";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { EmptyNote, PageTitle, Section, Stat } from "@/components/bits";
import { Calibration } from "@/components/charts/calibration";
import { Miss } from "@/components/miss";
import { SeriesChart } from "@/components/charts/series";
import { getBacktest, playerByCode } from "@/lib/data";
import { num, pct, SEASON_SHORT, signed } from "@/lib/format";
import type { Agg, BacktestData, FlagStat } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Backtest",
  description: "How the projections would have done, gameweek by gameweek, over five seasons, against FPL's own forecast.",
};

const METHOD: Record<string, { label: string; note: string; color: string }> = {
  model: { label: "FPL Edge", note: "Our projections", color: "#ffffff" },
  model_matchup: { label: "FPL Edge + matchups", note: "With style-versus-weakness adjustments", color: "#8e8e98" },
  fpl_xp: { label: "FPL expected points", note: "The last figure FPL published before the deadline", color: "#338ced" },
  form: { label: "FPL form", note: "Average points over the last 30 days", color: "#e24d8b" },
  xg_only: { label: "xG and xA only", note: "Attacking numbers, no minutes or defence model", color: "#9887ef" },
  fpl_xp_post: { label: "FPL xP, archived after the gameweek", note: "Contains the result: shown only to explain the trap", color: "#a3a3ad" },
};
const ORDER = ["model", "model_matchup", "fpl_xp", "xg_only", "form"];

export default function BacktestPage() {
  const b = getBacktest();
  if (!b) {
    return (
      <>
        <PageTitle title="Backtest" />
        <EmptyNote>The backtest has not been run on this snapshot yet.</EmptyNote>
      </>
    );
  }
  const fair = b.overall.fpl_available ?? b.overall.all;
  const all = b.overall.all;
  const m = fair.model;
  const f = fair.fpl_xp;
  const seasons = b.seasons ?? Object.keys(b.by_season);
  // haul calibration: average gap between predicted and observed chance, weighted by forecasts
  const calN = b.calibration.reduce((s, r) => s + r.n, 0);
  const calGap = calN ? b.calibration.reduce((s, r) => s + r.n * Math.abs(r.hit - r.p), 0) / calN : 0;
  const calAbove = b.calibration.filter((r) => r.hit > r.p).length >= b.calibration.length / 2;
  const pairedFair = b.paired.fpl_available ?? b.paired.all;
  const series = b.series.map((r) => ({ ...r, k: `${SEASON_SHORT(String(r.season))} GW${r.gw}` }));
  const seen = new Set<string>();
  const ticks = series.filter((r) => !seen.has(String(r.season)) && seen.add(String(r.season))).map((r) => r.k);
  const byCode = playerByCode();

  return (
    <>
      <PageTitle
        title="Does it work?"
        sub={`Every gameweek of ${seasons.map(SEASON_SHORT).join(", ")} replayed: the model only sees what was known before that deadline, then we score its forecast against what happened`}
      />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-4">
        <section aria-labelledby="miss-h" className="rounded-xl bg-stand p-5 lg:p-8">
          <h2 id="miss-h" className="text-lg font-semibold">
            Average miss, in points per player
          </h2>
          <Miss label="FPL Edge" value={m.mae} of={Math.max(m.mae, f?.mae ?? 0)} ours />
          {f && <Miss label="FPL's own forecast" value={f.mae} of={Math.max(m.mae, f.mae)} />}
        </section>
        <div className="grid grid-cols-2 content-center gap-6 rounded-xl bg-stand p-5 lg:p-8">
          <Stat
            label="Weeks we beat FPL's forecast"
            value={pct(pairedFair.fpl_xp?.win_mae)}
            sub={`${pairedFair.fpl_xp?.gws ?? 0} gameweeks with a fair FPL figure`}
          />
          <Stat label="Ranking accuracy" value={num(m.spearman, 2)} sub={`rank correlation, FPL's own: ${num(f?.spearman, 2)}`} />
          <Stat className="col-span-2" label="Gameweeks replayed" value={all.model.gws} sub={`${all.model.n.toLocaleString("en-GB")} player forecasts`} />
        </div>
      </div>

      <Section
        title="Leaderboard"
        sub="Gameweeks where FPL published an expected-points figure before the deadline, so every method faces the same players. Lower miss is better; higher ranking and top-10 are better."
        id="leaderboard"
      >
        <Leaderboard aggs={fair} />
        <details className="group mt-2 rounded-lg bg-stand px-4 text-base">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-chalk-2 hover:text-chalk [&::-webkit-details-marker]:hidden">
            All gameweeks, including those without an FPL figure
            <ChevronDown className="size-4 shrink-0 text-chalk-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-2 -mx-4">
            <Leaderboard aggs={all} />
          </div>
        </details>
        <p className="mt-3 text-sm text-chalk-2">
          {Math.abs(m.bias) < 0.1
            ? `Bias ${signed(m.bias, 2)}: on average the forecasts match what players score, to within a tenth of a point.`
            : `Bias ${signed(m.bias, 2)}: we forecast ${m.bias < 0 ? "fewer" : "more"} points than players score on average (see calibration below).`}
          {fair.model_matchup && fair.model_matchup.mae >= m.mae - 0.001 && " Matchup adjustments did not improve the forecasts, so they are shown for context but not added to the projections."}
        </p>
      </Section>

      <Section title="Week by week" sub="Average miss per player in each gameweek. Lower is better." id="series">
        <div className="rounded-lg bg-stand p-4">
          <SeriesChart
            data={series}
            x="k"
            xTick="first-word"
            ticks={ticks}
            series={["model", "fpl_xp", "form"].map((k) => ({ key: `mae_${k}`, label: METHOD[k].label, color: METHOD[k].color }))}
            height={280}
            yDomain={[1, "auto"]}
            label="Average absolute error per gameweek"
          />
        </div>
        <div className="scroll-x mt-3 rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Error by season">
          <table className="data w-full min-w-[34rem] text-sm tab">
            <SortableRows
              columns={[
                { text: "Season", className: "text-left font-normal" },
                { text: "GWs" },
                ...["model", "fpl_xp", "xg_only", "form"].map(k => ({ text: METHOD[k].label, ascending: true })),
                { text: "Our ranking" },
              ]}
              rows={Object.entries(b.by_season).map(([s,d]) => ({
                values: [s, d.model?.gws, ...["model", "fpl_xp", "xg_only", "form"].map(k => d[k]?.mae), d.model?.spearman],
                cells: (
                  <tr key={s} className="border-b border-line text-right last:border-0">
                    <td className="text-left">{SEASON_SHORT(s)}</td>
                    <td>{d.model?.gws}</td>
                    {["model", "fpl_xp", "xg_only", "form"].map((k) => (
                      <td key={k} className={k === "model" ? "font-semibold text-chalk" : "text-chalk-2"}>
                        {d[k] ? num(d[k].mae, 2) : "–"}
                      </td>
                    ))}
                    <td>{num(d.model?.spearman, 2)}</td>
                  </tr>
                ),
              }))}
            />
          </table>
        </div>
        <p className="mt-2 text-xs text-chalk-3">Average miss in points per player. FPL&apos;s figure is missing where its archive has no pre-deadline value.</p>
      </Section>

      <Section title="Are the haul odds honest?" sub="Every forecast of an 8+ point haul, grouped by its predicted chance" id="calibration">
        <div className="grid items-center gap-4 rounded-lg bg-stand p-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
          <Calibration rows={b.calibration} label="Predicted against observed chance of 8 or more points" />
          <div className="space-y-2 text-base text-chalk-2">
            <p>
              Dots on the dashed line would mean a perfect match.{" "}
              {calGap < 0.01
                ? `Ours sit close to it: across all forecasts the predicted chance is off by ${num(calGap * 100, 1)} percentage points on average.`
                : `Ours sit ${calAbove ? "above" : "below"} it: hauls happened ${calAbove ? "more" : "less"} often than we said, so treat our haul chances as ${calAbove ? "cautious" : "generous"}.`}
            </p>
            <p>
              Brier score {num(b.brier_p8, 3)} (lower is better). Dot size shows how many forecasts fall in each group.
            </p>
          </div>
        </div>
      </Section>

      {b.captains && (
        <Section title="Captain picks" id="captains">
          <div className="grid gap-3 rounded-lg bg-stand p-4 sm:grid-cols-4">
            <Stat label="Our captains" value={b.captains.ours.toLocaleString("en-GB")} sub={`${b.captains.gws} gameweeks, doubled`} />
            <Stat label="Most owned or captained" value={b.captains.bench.toLocaleString("en-GB")} sub={b.captains.ours >= b.captains.bench ? `we are ${b.captains.ours - b.captains.bench} ahead` : `we are ${b.captains.bench - b.captains.ours} behind`} />
            <Stat label="Top FPL xP pick" value={b.captains.fplxp?.toLocaleString("en-GB") ?? "–"} sub={`ours ${b.captains.ours_on_fplxp_gws?.toLocaleString("en-GB") ?? "–"} over the same ${b.captains.fplxp_gws} weeks`} />
            <Stat label="Beat or tied the crowd" value={pct(b.captains.beat_bench + b.captains.tie_bench)} sub={`won outright ${pct(b.captains.beat_bench)}`} />
          </div>
          <p className="mt-2 text-sm text-chalk-2">
            Captaincy counts are only public for this season, so earlier seasons compare against the most-owned player.
          </p>
          <p>
            <Link href="/captain#backtest" className="inline-flex min-h-11 items-center text-base text-chalk underline decoration-chalk-3 underline-offset-4">
              Season by season
            </Link>
          </p>
        </Section>
      )}

      {b.team_model && <TeamModel t={b.team_model} weights={b.market_weights} />}

      {b.flags && <Flags stats={b.flags} />}

      {b.misses && (
        <Section title="Biggest misses" sub="Where the forecast was furthest from what happened. Red cards, hat-tricks and surprise benchings live here." id="misses">
          <div className="grid gap-4 lg:grid-cols-2">
            {(["under", "over"] as const).map((k) => (
              <div key={k} className="rounded-lg bg-stand p-4">
                <h3 className="mb-2 text-lg font-semibold text-chalk">{k === "under" ? "Scored far more than forecast" : "Scored far less than forecast"}</h3>
                <ul className="space-y-1 text-sm tab">
                  {b.misses![k].slice(0, 8).map((x, i) => {
                    const p = byCode.get(x.code);
                    return (
                      <li key={i} className="flex min-h-11 items-center justify-between gap-2 border-b border-line last:border-0">
                        <span className="min-w-0">
                          {p ? (
                            <Link href={`/players/${p.id}`} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                              {x.name ?? p.name}
                            </Link>
                          ) : (
                            x.name ?? `#${x.code}`
                          )}{" "}
                          <span className="text-xs text-chalk-3">
                            {SEASON_SHORT(x.season)} GW{x.gw}
                          </span>
                        </span>
                        <span className="shrink-0 text-chalk-2">
                          {num(x.pred, 1)} forecast, <span className="text-chalk">{x.actual}</span> scored
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}

      {b.fpl_xp_leak.length > 0 && <Leak rows={b.fpl_xp_leak} post={all.fpl_xp_post} fair={all.fpl_xp} />}
    </>
  );
}

function Leaderboard({ aggs }: { aggs: Record<string, Agg> }) {
  const best = Math.min(...ORDER.filter((k) => aggs[k]).map((k) => aggs[k].mae));
  return (
    <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Leaderboard">
      <table className="data w-full min-w-[40rem] text-base tab">
        <SortableRows
          columns={[
            { text: "Method", ascending: true, className: "text-left font-normal" },
            { text: "Average miss", ascending: true },
            { text: "Big-miss score", ascending: true },
            { text: "Ranking" },
            { text: "Top-10 picks scored" },
            { text: "GWs" },
          ]}
          rows={ORDER.filter(k => aggs[k]).map((k) => {
            const a = aggs[k];
            return {
              values: [METHOD[k].label, a.mae, a.rmse, a.spearman, a.top10_actual, a.gws],
              cells: (
                <tr key={k} className="border-b border-line text-right last:border-0">
                  <td className="text-left">
                    <span className="flex items-center gap-2">
                      <span className="inline-block h-0.5 w-3 shrink-0" style={{ background: METHOD[k].color }} aria-hidden />
                      <span>
                        <span className={k === "model" ? "font-semibold text-chalk" : "text-chalk"}>{METHOD[k].label}</span>
                        <span className="block text-xs text-chalk-3">{METHOD[k].note}</span>
                      </span>
                    </span>
                  </td>
                  <td className={cn(a.mae === best ? "font-semibold text-chalk" : "text-chalk-2")}>{num(a.mae, 3)}</td>
                  <td className="text-chalk-2">{num(a.rmse, 2)}</td>
                  <td className="text-chalk-2">{num(a.spearman, 3)}</td>
                  <td className="text-chalk-2">{num(a.top10_actual, 2)}</td>
                  <td className="text-chalk-3">{a.gws}</td>
                </tr>
              ),
            };
          })}
        />
      </table>
    </div>
  );
}

function TeamModel({ t, weights }: { t: NonNullable<BacktestData["team_model"]>; weights?: Record<string, number> }) {
  const blended = t.logloss.dc != null;
  const rows = (
    [
      ["model", blended ? "Our forecast (team model + odds before the deadline)" : "Our team model"],
      ["dc", "Our team model alone"],
      ["market_pre", "Bookmakers before the deadline"],
      ["market", "Bookmakers at kick-off (closing odds)"],
      ["base_rates", "League base rates"],
    ] as const
  ).filter(([k]) => t.logloss[k] != null && t.brier[k] != null);
  const gain = blended ? (t.logloss.dc ?? 0) - t.logloss.model : 0;
  const seasonWeights = Object.entries(weights ?? {});
  return (
    <Section
      title="Match outcomes"
      sub={`Home, draw and away odds for ${t.matches.toLocaleString("en-GB")} past matches (${t.with_market.toLocaleString("en-GB")} with bookmaker prices). Lower is better on both scores.`}
      id="team-model"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-lg bg-stand p-4">
          <table className="data [--edge:0px] w-full text-base tab">
            <SortableRows
              columns={[
                { text: "Forecast", ascending: true, className: "text-left font-normal" },
                { text: "Log loss", ascending: true },
                { text: "Brier", ascending: true },
              ]}
              rows={rows.map(([k, l]) => ({
                values: [l, t.logloss[k], t.brier[k]],
                cells: (
                  <tr key={k} className="border-b border-line text-right last:border-0">
                    <td className={cn("text-left", k === "model" ? "font-semibold text-chalk" : "text-chalk-2")}>{l}</td>
                    <td>{num(t.logloss[k], 3)}</td>
                    <td>{num(t.brier[k], 3)}</td>
                  </tr>
                ),
              }))}
            />
          </table>
          <p className="mt-3 text-sm text-chalk-2">
            {gain > 0.0005 &&
              `Blending in the bookmakers' odds from before the deadline cuts our log loss from ${num(t.logloss.dc, 3)} to ${num(t.logloss.model, 3)}. `}
            {t.logloss.model <= t.logloss.market
              ? "Our odds matched or beat the closing odds."
              : "Closing odds, set at kick-off with the team news known, stay sharper: they come after the FPL deadline, so they are only a yardstick here."}
          </p>
          {seasonWeights.length > 0 && blended && (
            <p className="mt-2 text-xs text-chalk-3 tab">
              Weight of the odds, chosen each season on the seasons before it only:{" "}
              {seasonWeights.map(([s, w]) => `${s} ${Math.round(w * 100)}%`).join(", ")}.
            </p>
          )}
        </div>
        <div className="rounded-lg bg-stand p-4">
          <h3 className="mb-2 text-lg font-semibold text-chalk">Clean-sheet odds</h3>
          <Calibration rows={t.cs_calibration} label="Predicted against observed clean sheets" max={0.6} />
        </div>
      </div>
    </Section>
  );
}

function Flags({ stats }: { stats: NonNullable<BacktestData["flags"]> }) {
  const label: Record<string, string> = { undervalued: "Due a turn", overvalued: "Running hot", none: "Everyone else" };
  const rows = [...stats.by_flag.filter((s) => s.flag !== "none"), ...stats.by_flag.filter((s) => s.flag === "none")];
  const conf = (f: string) => stats.by_confidence.filter((s) => s.flag === f).toSorted((a, b) => ["high", "medium", "low"].indexOf(a.confidence ?? "") - ["high", "medium", "low"].indexOf(b.confidence ?? ""));
  const Row = ({ s, sub }: { s: FlagStat; sub?: boolean }) => (
    <tr className="border-b border-line text-right last:border-0">
      <td className={cn("text-left", sub ? "pl-8 text-chalk-3" : "text-chalk")}>{sub ? `${s.confidence} confidence` : label[s.flag] ?? s.flag}</td>
      <td>{s.n.toLocaleString("en-GB")}</td>
      <td>{num(s.trailing_ppa, 2)}</td>
      <td>{num(s.future_ppa, 2)}</td>
      <td className={s.change > 0 ? "text-signal" : "text-flare"}>{signed(s.change, 2)}</td>
      <td>{pct(s.improved)}</td>
    </tr>
  );
  return (
    <Section
      title="Hidden-value flags"
      sub={`Points per match in the ${stats.horizon_gws} gameweeks before and after each flag, with the same rules applied in the past`}
      id="flags"
    >
      <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Hidden-value flags">
        <table className="data w-full min-w-[34rem] text-sm tab">
          <thead className="text-xs text-chalk-3">
            <tr className="border-b border-line text-right">
              <th className="text-left font-normal">Group</th>
              <th className="font-normal">Cases</th>
              <th className="font-normal">Before</th>
              <th className="font-normal">After</th>
              <th className="font-normal">Change</th>
              <th className="font-normal">Improved</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <FlagGroup key={s.flag} s={s} sub={s.flag === "none" ? [] : conf(s.flag)} Row={Row} />
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function FlagGroup({ s, sub, Row }: { s: FlagStat; sub: FlagStat[]; Row: (p: { s: FlagStat; sub?: boolean }) => React.ReactNode }) {
  return (
    <>
      <Row s={s} />
      {sub.map((c) => (
        <Row key={`${c.flag}-${c.confidence}`} s={c} sub />
      ))}
    </>
  );
}

function Leak({ rows, post, fair }: { rows: BacktestData["fpl_xp_leak"]; post?: Agg; fair?: Agg }) {
  return (
    <Section
      title="A trap we avoided"
      sub="Public archives store FPL's expected points after each gameweek. Used naively, that figure already knows the result."
      id="leak"
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-lg bg-stand p-4 text-base text-chalk-2">
          <p>
            The archived figure for gameweek <em>n</em> tracks points from the window that includes gameweek <em>n</em> itself far more closely than the windows
            before or after it. That is the signature of a value recorded after the matches.
          </p>
          {post && fair && (
            <p className="mt-2">
              Taken at face value it would look unbeatable (average miss {num(post.mae, 2)}). The fair version, the last figure published before each
              deadline, misses by {num(fair.mae, 2)}. We compare against the fair one, and save FPL&apos;s live figure before every deadline from now on.
            </p>
          )}
        </div>
        <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="FPL's forecast, fair and live">
          <table className="data w-full min-w-[26rem] text-sm tab">
            <SortableRows
              columns={[
                { text: "Season", className: "text-left font-normal" },
                { text: "Window ending n−1" },
                { text: "Ending n" },
                { text: "Ending n+1" },
              ]}
              rows={rows.map((r) => ({
                values: [r.season, r.ending_n_minus_1, r.ending_n, r.ending_n_plus_1],
                cells: (
                  <tr key={r.season} className="border-b border-line text-right last:border-0">
                    <td className="text-left">{SEASON_SHORT(r.season)}</td>
                    <td>{num(r.ending_n_minus_1, 2)}</td>
                    <td className="font-semibold text-chalk">{num(r.ending_n, 2)}</td>
                    <td>{num(r.ending_n_plus_1, 2)}</td>
                  </tr>
                ),
              }))}
            />
          </table>
          <p className="px-4 pb-3 text-xs text-chalk-3">Correlation between the archived figure and points per match over each window</p>
        </div>
      </div>
    </Section>
  );
}
