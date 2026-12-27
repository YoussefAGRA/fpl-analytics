import type { Metadata } from "next";
import { Chips, EmptyNote, FdrCell, Opp, PageTitle, Section } from "@/components/bits";
import { ValueScatter } from "@/components/charts/value-scatter";
import { PlayerLine } from "@/components/player-line";
import { PlayerTable, type ScoutRow } from "@/components/scout/player-table";
import { VulnerabilityChart } from "@/components/scout/vulnerability-chart";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getMatchups, getMeta, getPlayers, getValue, playerMap, teamMap } from "@/lib/data";
import { num, pct, signed } from "@/lib/format";
import type { FlagStat, ValueRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { covered, type VulnPoint } from "@/lib/vulnerability";
import { available, teamFixtures } from "@/lib/view";

export const metadata: Metadata = { title: "Scout", description: "Every player projected six gameweeks ahead, matchup edges and players due a turn." };

const FLAG_LABEL: Record<string, string> = { undervalued: "Due a turn", overvalued: "Running hot", none: "Everyone else (control)" };

export default function ScoutPage() {
  const meta = getMeta();
  const teams = teamMap();
  const players = playerMap();
  const rows: ScoutRow[] = getPlayers()
    .filter((p) => p.minutes > 0 || p.xp6 != null)
    .map((p) => {
      const t = teams.get(p.team);
      const six = p.xp6 ?? p.xp.reduce((a, b) => a + b, 0);
      return {
        id: p.id,
        name: p.name,
        team: t?.short ?? "",
        kit: litColor(t),
        pos: p.pos,
        price: p.price,
        own: p.own,
        next: p.xp[0] ?? 0,
        six,
        form: p.form,
        pts: p.pts,
        ppm: six / p.price,
        avail: available(p),
        doubt: p.status !== "a" ? `${p.chance ?? 0}%` : null,
        flag: p.flag,
      };
    });
  const mu = getMatchups();
  const fixtures = mu.index ?? [];
  const tactical = fixtures[0]?.tactical !== undefined;
  const perPlayer = Map.groupBy(fixtures, (r) => r.id);
  const vulnerable: VulnPoint[] = fixtures.flatMap((r) => {
    const p = players.get(r.id);
    if (!p || !covered(p.own) || !Number.isFinite(p.xp?.[0]) || p.pos === "GKP" || p.npxg90 == null || p.xa90 == null) return [];
    const t = teams.get(p.team);
    return {
      key: `${r.id}-${r.opp}-${r.home ? "h" : "a"}`,
      id: p.id,
      name: p.name,
      team: t?.short ?? "",
      kit: litColor(t),
      pos: p.pos,
      price: p.price,
      minutes: p.minutes,
      own: p.own,
      xp: p.xp[0],
      expectedMinutes: p.mins,
      p8: p.p8,
      pReturn: p.p_return ?? null,
      double: (perPlayer.get(r.id)?.length ?? 0) > 1,
      avail: available(p),
      opp: teams.get(r.opp)?.short ?? "?",
      home: r.home,
      index: r.index,
      tactical: r.tactical,
      rate: r.rate,
      mult: r.mult,
      np: p.npxg90,
      ga: p.npxg90 + p.xa90,
    };
  });
  const value = getValue();
  const under = value.rows.filter((r) => r.flag === "undervalued");
  const over = value.rows.filter((r) => r.flag === "overvalued");
  const points = value.scatter
    .filter((s) => s.proc90 != null && s.res90 != null && s.pos !== "GKP")
    .map((s) => {
      const p = players.get(s.id);
      return { id: s.id, name: p?.name ?? "", team: teams.get(p?.team ?? 0)?.short ?? "", x: s.proc90!, y: s.res90!, flag: s.flag };
    });

  return (
    <>
      <PageTitle
        title="Scout"
        sub={`Projected points for gameweeks ${meta.horizon[0]} to ${meta.horizon.at(-1)}, built from shot-level data, minutes and our fixture model`}
      >
        <ProjectionsDate />
      </PageTitle>

      <nav aria-label="On this page" className="mb-5 flex flex-wrap gap-2">
        {[
          ...(vulnerable.length ? [{ href: "#vulnerability", label: "Vulnerability chart" }] : []),
          { href: "#matchups", label: "Matchup edges" },
          { href: "#value", label: "Hidden value" },
        ].map((l) => (
          <a key={l.href} href={l.href} className="btn-2">
            {l.label}
          </a>
        ))}
      </nav>

      <PlayerTable rows={rows} horizon={meta.horizon} />

      {vulnerable.length > 0 && (
        <Section
          title="Positional vulnerability"
          sub={`GW${mu.gw} · Players selected by over 1% of managers. ${tactical ? "PVI shows historical shot patterns. 50 is neutral. Use xP for the points forecast." : "Fixture ratings include opponent strength."}`}
          id="vulnerability"
        >
          <VulnerabilityChart points={vulnerable} gw={mu.gw} />
          <details className="group mt-2 max-w-[72ch] text-sm text-chalk-2">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium text-chalk before:content-['+'] group-open:before:content-['−']">
              How PVI and projections work
            </summary>
            {tactical ? <>
              <p>We compare each player’s share of shots and non-penalty xG with the league. We then check whether the opponent allows an unusual share in the same areas, accounting for the teams they faced. PVI combines these patterns. Higher scores mean more overlap. The shortlist starts at 60. PVI scores are on a 0–100 scale and do not represent probabilities.</p>
              <p className="mt-2">In a 44-gameweek replay, high PVI did not translate into more shots in the highlighted pattern. The shortlist averaged 4.32 points per pick compared with 4.60 when ranking by xP alone.</p>
              <p className="mt-2">We use a year of completed matches, giving recent games more weight. Small samples lean towards 50. We separate set pieces, counters and headers from other shots. Shot locations show where chances ended. We can’t track off-ball runs or passes behind the line.</p>
            </> : <p>This earlier index ranks each fixture by opponent strength and shooting style.</p>}
            <p className="mt-2">The model learns playing time from past lineups and substitutions. Match simulations estimate gameweek points (xP), the chance of a goal or assist and the chance of scoring at least eight points. Venue and opponent strength already count in xP. PVI adds no extra points.</p>
            <p className="mt-2">Each dot represents one fixture. In double gameweeks, the forecasts cover both matches. The per-90 views exclude penalties from expected goals.</p>
          </details>
        </Section>
      )}

      <Section
        title={`Matchup edges, gameweek ${mu.gw}`}
        sub={
          mu.applied
            ? "How a player's style meets this opponent's weak spots. Already included in the projections."
            : "How a player's style meets this opponent's weak spots. Shown for context only: in the backtest these adjustments did not improve the projections, so they are not added in."
        }
        id="matchups"
      >
        {!mu.rows.length ? (
          <EmptyNote>No standout matchups this gameweek.</EmptyNote>
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {mu.rows.slice(0, 12).map((r) => {
              const p = players.get(r.id);
              if (!p) return null;
              return (
                <li key={r.id}>
                  <PlayerLine
                    p={p}
                    team={teams.get(p.team)}
                    value={`×${r.mult.toFixed(2)}`}
                    valueLabel={`${signed(r.delta, 2)} pts`}
                    sub={
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {teamFixtures(p.team, mu.gw)
                          .filter((f) => f.opp === r.opp)
                          .map((f, k) => (
                            <Opp key={k} fx={f} team={teams.get(r.opp)} compact />
                          ))}
                        <Chips chips={r.reasons.slice(0, 2)} />
                      </div>
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        title="Hidden value"
        sub={`Regulars (${value.rules.min_minutes_last10}+ minutes in their last 10 matches) whose returns are out of line with their chances`}
        id="value"
      >
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="rounded-lg bg-stand p-4">
            <ValueScatter points={points} />
            <p className="mt-2 text-xs text-chalk-3">Outfield players, last 10 matches. Tap a dot to open the player.</p>
          </div>
          {value.backtest && <FlagsBacktest stats={value.backtest.by_flag} horizon={value.backtest.horizon_gws} />}
        </div>
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
          <ValueList title="Due a turn" rows={under} teams={teams} players={players} />
          <ValueList title="Running hot" rows={over} teams={teams} players={players} />
        </div>
      </Section>
    </>
  );
}

function ValueList({
  title,
  rows,
  teams,
  players,
}: {
  title: string;
  rows: ValueRow[];
  teams: ReturnType<typeof teamMap>;
  players: ReturnType<typeof playerMap>;
}) {
  return (
    <div>
      <h3 className="mb-2 text-lg font-semibold text-chalk">
        {title} <span className="font-normal text-chalk-3">({rows.length})</span>
      </h3>
      {!rows.length ? (
        <EmptyNote>No player meets the bar right now.</EmptyNote>
      ) : (
        <ul className="space-y-2">
          {rows.slice(0, 6).map((r) => {
            const p = players.get(r.id);
            if (!p) return null;
            return (
              <li key={r.id}>
                <PlayerLine
                  p={p}
                  team={teams.get(p.team)}
                  value={num(r.xp3)}
                  valueLabel="next 3 GWs"
                  sub={
                    <>
                      <Chips chips={r.chips.slice(0, 2)} className="mt-2" />
                      <div className="mt-2 grid max-w-56 grid-cols-3 gap-1">
                        {r.next.map((g) =>
                          g.fixtures.length ? (
                            <FdrCell key={g.gw} fx={g.fixtures[0]} team={teams.get(g.fixtures[0].opp)} mode="att" />
                          ) : (
                            <span key={g.gw} className="flex min-h-9 items-center justify-center rounded-sm bg-stand-2 text-xs text-chalk-3">
                              Blank
                            </span>
                          ),
                        )}
                      </div>
                    </>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FlagsBacktest({ stats, horizon }: { stats: FlagStat[]; horizon: number }) {
  const order = ["undervalued", "none", "overvalued"];
  const rows = order.map((f) => stats.find((s) => s.flag === f)).filter(Boolean) as FlagStat[];
  return (
    <div className="rounded-lg bg-stand p-4">
      <h3 className="text-lg font-semibold text-chalk">Did the flags work in the past?</h3>
      <p className="mt-1 text-sm text-chalk-2">
        Every past gameweek we flagged players with the same rules, using only data known at the time, then compared their points per match over the
        next {horizon} gameweeks with the {horizon} before.
      </p>
      <div className="scroll-x mt-3" tabIndex={0} role="region" aria-label="Past results of the flags">
        <table className="data [--edge:0px] w-full min-w-[24rem] text-sm tab">
          <thead className="text-xs text-chalk-3">
            <tr className="border-b border-line text-left">
              <th className="font-normal">Group</th>
              <th className="text-right font-normal">Cases</th>
              <th className="text-right font-normal">Before</th>
              <th className="text-right font-normal">After</th>
              <th className="text-right font-normal">Change</th>
              <th className="text-right font-normal">Improved</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.flag} className="border-b border-line last:border-0">
                <td className="text-chalk">{FLAG_LABEL[s.flag] ?? s.flag}</td>
                <td className="text-right">{s.n.toLocaleString("en-GB")}</td>
                <td className="text-right">{num(s.trailing_ppa, 2)}</td>
                <td className="text-right">{num(s.future_ppa, 2)}</td>
                <td className={cn("text-right", s.change > 0 ? "text-signal" : "text-flare")}>{signed(s.change, 2)}</td>
                <td className="text-right">{pct(s.improved)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-chalk-3">Points per match. Everyone drifts down a little (the control group): what matters is the gap to it.</p>
    </div>
  );
}
