import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Chips, EmptyNote, Opp, Section, Stat } from "@/components/bits";
import { Breakdown } from "@/components/breakdown";
import { Histogram } from "@/components/charts/histogram";
import { ShotMap } from "@/components/charts/shot-map";
import { MinutesStrip, Radar, Sparkline, XpColumns } from "@/components/charts/small";
import { PlayerPhoto } from "@/components/player-photo";
import { TeamBadge } from "@/components/team-badge";
import { Why } from "@/components/why";
import { kitColor } from "@/lib/color";
import { getMeta, getPlayers, getProfile, playerMap, teamMap } from "@/lib/data";
import { AXIS_LABEL, num, pct, POS_LABEL, prevSeason, price, SEASON_SHORT, signed } from "@/lib/format";
import type { Profile, WindowStats } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/count-up";

export function generateStaticParams() {
  return getPlayers().map((p) => ({ id: String(p.id) }));
}

export async function generateMetadata({ params }: PageProps<"/players/[id]">): Promise<Metadata> {
  const { id } = await params;
  const p = getProfile(Number(id));
  if (!p) return { title: "Player not found" };
  const next = p.projection[0];
  return {
    title: `${p.first} ${p.last}`,
    description: next ? `${p.name}: ${next.xp.toFixed(1)} projected points in gameweek ${next.gw}.` : `${p.name} profile`,
  };
}

export default async function PlayerPage({ params }: PageProps<"/players/[id]">) {
  const { id } = await params;
  const p = getProfile(Number(id));
  if (!p) notFound();
  const meta = getMeta();
  const teams = teamMap();
  const row = playerMap().get(p.id);
  const team = teams.get(p.team);
  const next = p.projection[0];
  const gk = p.pos === "GKP";
  const hasPrev = p.shots.some((s) => s[6] === 1);
  const recentPts = p.games.slice(-10).map((g) => g.pts);
  const doubt = p.status !== "a";

  return (
    <>
      {/* Header: the player under the floodlights */}
      <header className="relative overflow-hidden rounded-xl bg-stand">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{ background: `radial-gradient(60% 90% at 85% 100%, ${kitColor(team)}40, transparent 70%), linear-gradient(180deg, #1a2f4b, #13233a)` }}
        />
        <div className="relative flex items-end gap-4 px-4 pt-5 md:px-7 md:pt-7">
          <div className="min-w-0 flex-1 pb-5 md:pb-7">
            <div className="flex items-center gap-2 text-[0.85rem] text-chalk-2">
              <TeamBadge team={team} size={22} />
              <Link href={`/teams/${p.team}`} className="inline-flex min-h-11 items-center hover:text-chalk hover:underline">
                {team?.name}
              </Link>
              <span>{POS_LABEL[p.pos]}</span>
            </div>
            <h1 className="heading mt-2 text-[2.6rem] text-chalk md:text-[4rem]">
              <span className="block text-[0.5em] text-chalk-2">{p.first}</span>
              {p.last}
            </h1>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[0.85rem] text-chalk-2">
              <span>
                <span className="num text-[1.5rem] text-chalk">{price(p.price)}</span>
                {row && row.dprice !== 0 && <span className="ml-1 tab">({signed(row.dprice)} this season)</span>}
              </span>
              <span>
                <span className="num text-[1.5rem] text-chalk">{pct(p.own / 100, 1)}</span> owned
              </span>
              {row && (
                <span>
                  <span className="num text-[1.5rem] text-chalk">{row.pts}</span> points
                </span>
              )}
            </div>
            {doubt && (
              <p className="mt-3 inline-block rounded-md border border-armband/50 bg-armband/10 px-3 py-1.5 text-[0.85rem] text-chalk">
                {p.chance != null ? `${p.chance}% chance of playing` : "Unavailable"}
                {p.news && `: ${p.news}`}
              </p>
            )}
            {p.value?.chips.length ? <Chips chips={p.value.chips} className="mt-3" /> : null}
          </div>
          <PlayerPhoto src={p.photo} name={p.name} glow={team?.colors.glow} size={150} priority className="shrink-0 max-sm:w-[104px]! max-sm:h-[132px]!" />
        </div>
      </header>

      {/* Projection */}
      <Section title="Projection" sub={`Expected points per gameweek, from ${meta.model.n_sims.toLocaleString("en-GB")} simulated matches each.`} id="projection">
        {!next ? (
          <EmptyNote>No upcoming fixture in the projection window.</EmptyNote>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-lg bg-stand p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[0.8rem] text-chalk-2">Gameweek {next.gw}</div>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {next.fixtures.map((f, i) => (
                      <Opp key={i} fx={f} team={teams.get(f.opp)} />
                    ))}
                  </div>
                </div>
                <div className="slab bg-armband py-1.5 pr-6 pl-3 text-night" style={{ "--cut": "12px" } as React.CSSProperties}>
                  <div className="num text-[2.4rem]"><CountUp text={num(next.xp)} /></div>
                  <div className="text-[0.7rem] font-semibold">projected</div>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <Stat label="Plays 60 mins" value={pct(next.p60)} />
                <Stat label="Haul (8+)" value={pct(next.p8)} />
                <Stat label="Blank (2 or less)" value={pct(next.pblank)} />
              </div>
              {p.hist && (
                <div className="mt-4">
                  <Histogram hist={p.hist} threshold={8} label={`${p.name} gameweek ${next.gw} points distribution`} />
                </div>
              )}
              <div className="mt-1 -ml-2">
                <Why title={`Gameweek ${next.gw}: where the points come from`} summary={`${num(next.xp, 2)} expected points, ${num(next.mins, 0)} expected minutes.`}>
                  <Breakdown comp={next.comp} />
                  <p>
                    Middle 80% of outcomes: {next.p10} to {next.p90} points. Chance of featuring at all: {pct(next.p_play)}.
                  </p>
                  {p.ep_fpl > 0 && <p>FPL&apos;s own expected points for the same gameweek: {num(p.ep_fpl)}.</p>}
                </Why>
              </div>
            </div>
            <div className="rounded-lg bg-stand p-4">
              <h3 className="mb-3 text-[0.9rem] text-chalk">Next {p.projection.length} gameweeks</h3>
              <XpColumns
                items={p.projection.map((g) => ({
                  gw: g.gw,
                  xp: g.xp,
                  label: g.fixtures.length ? g.fixtures.map((f) => `${teams.get(f.opp)?.short ?? "?"}${f.home ? "" : " (A)"}`).join(", ") : "Blank",
                }))}
              />
              <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3 text-[0.85rem] text-chalk-2">
                <span>Total over the window</span>
                <span className="num text-[1.8rem] text-chalk">{num(p.projection.reduce((a, g) => a + g.xp, 0))}</span>
              </div>
              {p.matchups.length > 0 && (
                <div className="mt-3 border-t border-line pt-3">
                  <h4 className="mb-2 text-[0.8rem] text-chalk-2">Matchup notes</h4>
                  <ul className="space-y-2">
                    {p.matchups.slice(0, 3).map((m, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-2">
                        <Opp fx={m} team={teams.get(m.opp)} compact />
                        <span className={cn("tab text-[0.8rem]", m.mult >= 1 ? "text-signal" : "text-flare")}>×{m.mult.toFixed(2)}</span>
                        <Chips chips={m.reasons} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </Section>

      {/* Form */}
      <Section title="Recent form" sub="Underlying numbers over different windows. Per-90 figures need some minutes to mean much." id="form">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Recent form">
            <WindowsTable w={p.windows} gk={gk} />
          </div>
          <div className="space-y-4 rounded-lg bg-stand p-4">
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 text-[0.8rem] text-chalk-2">
                <span>Points, last {recentPts.length} matches</span>
                <span className="tab text-chalk">{recentPts.join(" ")}</span>
              </div>
              <Sparkline values={recentPts} width={320} height={56} color="#ffb81c" label={`Points in the last ${recentPts.length} matches`} />
            </div>
            <div>
              <div className="mb-2 text-[0.8rem] text-chalk-2">Minutes, last {p.minutes_last10.length} matches (teal: 60+)</div>
              <MinutesStrip minutes={p.minutes_last10} />
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-line pt-3">
              <Stat label="Penalties" value={p.setpieces.pen_order ? `#${p.setpieces.pen_order}` : "–"} sub={p.setpieces.pen_share ? `${pct(p.setpieces.pen_share)} of club pens` : undefined} />
              <Stat label="Corners" value={p.setpieces.corner_order ? `#${p.setpieces.corner_order}` : "–"} />
              <Stat label="Free kicks" value={p.setpieces.fk_order ? `#${p.setpieces.fk_order}` : "–"} />
            </div>
          </div>
        </div>
      </Section>

      {/* Shots */}
      {!gk && (
        <Section title="Shots" sub="Every shot, sized by its chance quality (xG). Penalties hidden by default." id="shots">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-lg bg-stand p-4">
              <ShotMap
                shots={p.shots}
                seasons={{ current: meta.season, previous: hasPrev ? prevSeason(meta.season) : null }}
                label={`${p.name} shot map`}
              />
            </div>
            <ShootingPanel p={p} zones={meta.zones} />
          </div>
        </Section>
      )}

      {/* Style */}
      {p.radar && p.radar.axes.length > 0 && (
        <Section
          title="Profile against peers"
          sub={`Percentile among ${p.radar.peers} ${POS_LABEL[p.pos].toLowerCase()}s with ${p.radar.min_minutes}+ minutes this season, per 90. 50 is the median.`}
          id="radar"
        >
          <div className="grid items-center gap-4 rounded-lg bg-stand p-4 lg:grid-cols-[minmax(0,20rem)_1fr]">
            <Radar axes={p.radar.axes} label={`${p.name} percentiles`} />
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {p.radar.axes.map((a) => (
                <li key={a.axis}>
                  <Stat label={AXIS_LABEL[a.axis] ?? a.axis} value={a.pct == null ? "–" : Math.round(a.pct * 100)} sub={`${num(a.value, 2)} per 90, median ${num(a.median, 2)}`} />
                </li>
              ))}
            </ul>
          </div>
        </Section>
      )}

      {/* Match log */}
      <Section title="Match by match" id="games">
        <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Match by match">
          <table className="w-full min-w-[40rem] text-[0.82rem] tab">
            <thead className="text-micro text-chalk-3">
              <tr className="border-b border-line text-right">
                <th className="py-2 pl-4 text-left font-normal">GW</th>
                <th className="text-left font-normal">Opponent</th>
                <th className="font-normal">Mins</th>
                <th className="font-normal">Pts</th>
                <th className="font-normal">G</th>
                <th className="font-normal">A</th>
                {gk ? <th className="font-normal">Saves</th> : <th className="font-normal">npxG</th>}
                {gk ? <th className="font-normal">CS</th> : <th className="font-normal">xA</th>}
                <th className="font-normal">Shots</th>
                <th className="font-normal">Def. actions</th>
                <th className="pr-4 font-normal">Bonus</th>
              </tr>
            </thead>
            <tbody>
              {p.games
                .slice()
                .reverse()
                .map((g) => (
                  <tr key={`${g.gw}-${g.opp}`} className="border-b border-line text-right last:border-0">
                    <td className="py-2 pl-4 text-left text-chalk-3">{g.gw}</td>
                    <td className="text-left">
                      <Opp fx={g} team={teams.get(g.opp)} compact />
                    </td>
                    <td className={g.min === 0 ? "text-chalk-3" : undefined}>{g.min}</td>
                    <td className={cn("font-semibold", g.pts >= 8 ? "text-armband" : "text-chalk")}>{g.pts}</td>
                    <td>{g.g || ""}</td>
                    <td>{g.a || ""}</td>
                    <td>{gk ? (g.sv ?? "–") : num(g.npxg, 2)}</td>
                    <td>{gk ? (g.cs ? "Yes" : "") : num(g.xa, 2)}</td>
                    <td>{g.shots ?? "–"}</td>
                    <td>{g.dc ?? "–"}</td>
                    <td className="pr-4">{g.bonus || ""}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!p.games.length && <p className="px-4 py-8 text-center text-chalk-3">No appearances this season yet.</p>}
        </div>
      </Section>

      {p.history.length > 0 && (
        <Section title="Past seasons" id="history">
          <div className="scroll-x rounded-lg bg-stand" tabIndex={0} role="region" aria-label="Past seasons">
            <table className="w-full min-w-[36rem] text-[0.82rem] tab">
              <thead className="text-micro text-chalk-3">
                <tr className="border-b border-line text-right">
                  <th className="py-2 pl-4 text-left font-normal">Season</th>
                  <th className="font-normal">Apps</th>
                  <th className="font-normal">Mins</th>
                  <th className="font-normal">Points</th>
                  <th className="font-normal">Per match</th>
                  <th className="font-normal">G</th>
                  <th className="font-normal">A</th>
                  <th className="font-normal">npxG</th>
                  <th className="font-normal">xA</th>
                  <th className="pr-4 font-normal">End price</th>
                </tr>
              </thead>
              <tbody>
                {p.history
                  .slice()
                  .reverse()
                  .map((h) => (
                    <tr key={h.season} className="border-b border-line text-right last:border-0">
                      <td className="py-2 pl-4 text-left">{SEASON_SHORT(h.season)}</td>
                      <td>{h.apps}</td>
                      <td>{h.minutes?.toLocaleString("en-GB") ?? "–"}</td>
                      <td className="font-semibold text-chalk">{h.points ?? "–"}</td>
                      <td>{num(h.ppg)}</td>
                      <td>{h.goals ?? "–"}</td>
                      <td>{h.assists ?? "–"}</td>
                      <td>{num(h.npxg)}</td>
                      <td>{num(h.xa)}</td>
                      <td className="pr-4">{h.price_end ? price(h.price_end) : "–"}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </>
  );
}

const WINDOWS = [
  ["last3", "Last 3"],
  ["last6", "Last 6"],
  ["last10", "Last 10"],
  ["season", "Season"],
] as const;

function WindowsTable({ w, gk }: { w: Profile["windows"]; gk: boolean }) {
  type Row = [string, (s: WindowStats) => string];
  const p90 = (k: string, d = 2) => (s: WindowStats) => num(s.per90[k], d);
  const rows: Row[] = [
    ["Starts / games", (s) => `${s.starts} / ${s.games}`],
    ["Minutes per game", (s) => num(s.mins_per_game, 0)],
    ["Points per 90", p90("points")],
    ...(gk
      ? ([
          ["Saves per 90", p90("saves")],
          ["Goals prevented", (s) => signed(s.goals_prevented, 2)],
          ["Clean sheets", (s) => String(s.cs ?? "–")],
        ] as Row[])
      : ([
          ["Goals / assists", (s) => `${s.goals ?? 0} / ${s.assists ?? 0}`],
          ["npxG per 90", p90("npxg")],
          ["xA per 90", p90("xa")],
          ["Shots per 90", p90("np_shots")],
          ["Box touches per 90", p90("box_touches")],
          ["Key passes per 90", p90("chances_created")],
        ] as Row[])),
    ["Def. actions per 90", p90("defcon", 1)],
    ["Bonus per 90", p90("bonus")],
  ];
  return (
    <table className="w-full min-w-[30rem] text-[0.84rem] tab">
      <thead className="text-micro text-chalk-3">
        <tr className="border-b border-line">
          <th className="py-2 pl-4 text-left font-normal">
            <span className="sr-only">Measure</span>
          </th>
          {WINDOWS.map(([k, l]) => (
            <th key={k} className="pr-4 text-right font-normal last:pr-4">
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, f]) => (
          <tr key={label} className="border-b border-line last:border-0">
            <td className="py-2 pl-4 text-chalk-2">{label}</td>
            {WINDOWS.map(([k]) => (
              <td key={k} className="pr-4 text-right text-chalk">
                {w[k] ? f(w[k]) : "–"}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ShootingPanel({ p, zones }: { p: Profile; zones: Record<string, string> }) {
  const s = p.shooting.season;
  const maxXg = Math.max(...s.zones.map((z) => z.xg), 0.1);
  return (
    <div className="rounded-lg bg-stand p-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Shots" value={s.shots} sub={`${s.goals} goals`} />
        <Stat label="npxG" value={num(s.npxg)} sub={`${num(s.xg_per_shot, 2)} per shot`} />
        <Stat
          label="Finishing"
          value={<span className={s.finishing >= 0 ? "text-signal" : "text-flare"}>{signed(s.finishing)}</span>}
          sub="goals minus xG"
        />
        <Stat label="On target" value={pct(s.on_target_pct)} />
        <Stat label="In the box" value={pct(s.box_share)} />
        <Stat label="Headers" value={pct(s.head_share)} />
      </div>
      <h3 className="mt-5 mb-2 text-[0.8rem] text-chalk-2">Where the chances come from (xG by zone)</h3>
      <ul className="space-y-1.5">
        {s.zones
          .filter((z) => z.shots > 0)
          .map((z) => (
            <li key={z.zone} className="grid grid-cols-[minmax(0,8.5rem)_1fr_5.5rem] items-center gap-2 text-[0.8rem]">
              <span className="truncate text-chalk-2">{zones[z.zone] ?? z.zone}</span>
              <span className="relative h-2 rounded-full bg-stand-2">
                <span className="absolute inset-y-0 left-0 rounded-full bg-armband" style={{ width: `${(z.xg / maxXg) * 100}%` }} />
              </span>
              <span className="tab text-right text-chalk">
                {num(z.xg)} <span className="text-chalk-3">({z.shots})</span>
              </span>
            </li>
          ))}
      </ul>
      {s.pens_taken > 0 && (
        <p className="mt-3 text-[0.8rem] text-chalk-2">
          Penalties: {s.pens_scored} scored from {s.pens_taken}.
        </p>
      )}
      {p.shooting.last_season && (
        <p className="mt-3 border-t border-line pt-3 text-[0.8rem] text-chalk-2">
          Last season: {p.shooting.last_season.shots} shots, {p.shooting.last_season.goals} goals from {num(p.shooting.last_season.npxg)} npxG.
        </p>
      )}
    </div>
  );
}
