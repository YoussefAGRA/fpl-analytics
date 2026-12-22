import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Chips, EmptyNote, FdrCell, Opp, Section, Stat } from "@/components/bits";
import { ShotMap } from "@/components/charts/shot-map";
import { CountUp } from "@/components/count-up";
import { PlayerLine } from "@/components/player-line";
import { Stage, StageName } from "@/components/stage";
import { ProjectionsDate } from "@/components/projections-date";
import { litColor } from "@/lib/color";
import { getMeta, getPlayers, getTeamDetail, getTeams, playerByCode, teamMap } from "@/lib/data";
import { num, pct, prevSeason, signed } from "@/lib/format";
import type { Indexed } from "@/lib/types";
import { cn } from "@/lib/utils";
import { available } from "@/lib/view";

export function generateStaticParams() {
  return getTeams().map((t) => ({ id: String(t.code) }));
}

export async function generateMetadata({ params }: PageProps<"/teams/[id]">): Promise<Metadata> {
  const { id } = await params;
  const t = teamMap().get(Number(id));
  return t ? { title: t.name, description: `${t.name}: fixtures, form and where they concede.` } : { title: "Team not found" };
}

const SITUATION: Record<string, string> = {
  open_play: "Open play",
  fast_break: "Counter-attacks",
  set_piece: "Set pieces",
  corner: "Corners",
  direct_fk: "Direct free kicks",
  penalty: "Penalties",
};
const FLANK: Record<string, string> = { left: "Their left side", centre: "Through the middle", right: "Their right side" };

export default async function TeamPage({ params }: PageProps<"/teams/[id]">) {
  const { id } = await params;
  const teams = teamMap();
  const t = teams.get(Number(id));
  if (!t) notFound();
  const meta = getMeta();
  const detail = getTeamDetail(t.code);
  const v = t.vuln;
  const squad = getPlayers()
    .filter((p) => p.team === t.code && available(p))
    .toSorted((a, b) => (b.xp6 ?? 0) - (a.xp6 ?? 0))
    .slice(0, 8);
  const keeper = v?.keeper ? playerByCode().get(v.keeper.code) : undefined;
  const results = (detail?.matches ?? t.form).slice(-10).reverse();

  return (
    <>
      <Stage lit={litColor(t)} crest={t} labelledby="club-h">
        <h1 id="club-h" className="heading text-white">
          <StageName>{t.name}</StageName>
        </h1>
        <ol className="mt-5 flex gap-1.5" aria-label="Last results, oldest first">
          {t.form.slice(-6).map((f, i) => (
            <li
              key={i}
              title={`${f.res} ${f.gf}-${f.ga} v ${teams.get(f.opp)?.short ?? "?"}`}
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold",
                f.res === "W" ? "bg-white text-black" : f.res === "L" ? "bg-black/55 text-white inset-ring inset-ring-white/50" : "bg-[#a3a3ad] text-black",
              )}
            >
              {f.res}
            </li>
          ))}
        </ol>
        <div className="mt-8 flex gap-10 lg:gap-14">
          {[
            ["expected goals for, per match", t.xg_for],
            ["expected goals against", t.xg_against],
          ].map(([label, value]) => (
            <div key={label} className="max-w-36">
              <div className="num -ml-[0.04em] text-6xl text-white lg:text-7xl">
                <CountUp text={num(value as number, 2)} />
              </div>
              <p className="mt-2 text-sm text-white/85">{label}</p>
            </div>
          ))}
        </div>
        {t.chips.length > 0 && <Chips chips={t.chips} className="mt-6" />}
      </Stage>

      <Section title="Fixtures" id="fixtures" action={<ProjectionsDate />}>
        <div className="scroll-x" tabIndex={0} role="region" aria-label="Fixtures, scrolls sideways">
          <div className="grid min-w-[40rem] grid-cols-6 gap-2">
            {t.fdr.map((g) => (
              <div key={g.gw} className="rounded-md bg-stand p-3">
                <div className="mb-2 text-xs text-chalk-3">GW{g.gw}</div>
                {g.fixtures.length ? (
                  g.fixtures.map((f, k) => (
                    <div key={k} className="space-y-1">
                      <FdrCell fx={f} team={teams.get(f.opp)} mode="att" />
                      <div className="narrow text-xs whitespace-nowrap text-chalk-2 tab">
                        {num(f.xg_for, 1)} xG, {pct(f.cs)} CS
                      </div>
                    </div>
                  ))
                ) : (
                  <span className="text-xs text-chalk-3">Blank</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section
        title="Where they concede"
        sub={v ? `Non-penalty xG conceded over ${v.matches} league matches, against a league average of ${num(v.league_npxga, 2)} per match.` : undefined}
        id="vulnerability"
      >
        {!v ? (
          <EmptyNote>Not enough matches yet to profile this defence.</EmptyNote>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-lg bg-stand p-4 lg:p-6">
              {detail && detail.conceded.length > 0 ? (
                <ShotMap
                  shots={detail.conceded}
                  seasons={{ current: meta.season, previous: detail.conceded.some((s) => s[6] === 1) ? prevSeason(meta.season) : null }}
                  label={`Shots conceded by ${t.name}`}
                  emptyText="No shots conceded in this selection."
                />
              ) : (
                <EmptyNote>No conceded shots recorded.</EmptyNote>
              )}
            </div>
            <div className="space-y-5 rounded-lg bg-stand p-4 lg:p-6">
              <div className="grid grid-cols-3 gap-3">
                <Stat label="npxG against" value={num(v.npxga_per_match, 2)} sub={`${v.level_index} (100 = average)`} />
                <Stat label="Home" value={num(v.npxga_home, 2)} />
                <Stat label="Away" value={num(v.npxga_away, 2)} />
              </div>
              <Stat label="Last 6 matches" value={num(v.npxga_recent6, 2)} sub="npxG against per match" />
              <IndexBars title="By zone" items={v.zones} labels={meta.zones} />
              <IndexBars title="By situation" items={v.situations} labels={SITUATION} />
              <IndexBars title="By side" items={v.flanks} labels={FLANK} />
              <p className="text-xs text-chalk-3">Bars compare with the league average; white marks a weak spot attackers can target.</p>
              <p className="text-sm text-chalk-2">
                Headers: {pct(v.headers.share)} of chances conceded, {signed((v.headers.index - 1) * 100, 0)}% against the league average.
              </p>
              {v.keeper && (
                <p className="border-t border-line pt-3 text-base text-chalk-2">
                  Goalkeeper{" "}
                  {keeper ? (
                    <Link href={`/players/${keeper.id}`} className="text-chalk underline decoration-chalk-3 underline-offset-4">
                      {keeper.name}
                    </Link>
                  ) : (
                    "on record"
                  )}
                  : {signed(v.keeper.goals_prevented, 1)} goals prevented, saving {pct(v.keeper.save_pct)} of shots on target.
                </p>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section title="Results" id="results">
        <ul className="grid gap-2 md:grid-cols-2">
          {results.map((m, i) => (
            <li key={i} className="flex min-h-12 items-center justify-between gap-3 rounded-md bg-stand px-3 text-base">
              <span className="flex items-center gap-2">
                <span className="w-9 text-xs text-chalk-3">{m.gw ? `GW${m.gw}` : ""}</span>
                <Opp fx={m} team={teams.get(m.opp)} />
              </span>
              <span className="tab">
                <span className={cn("num text-xl", m.gf > m.ga ? "text-signal" : m.gf < m.ga ? "text-flare" : "text-chalk")}>
                  {m.gf}–{m.ga}
                </span>
                {m.xgf != null && m.xga != null && (
                  <span className="ml-2 text-xs text-chalk-3">
                    xG {m.xgf.toFixed(1)}–{m.xga.toFixed(1)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Best options" sub="Projected points over the next six gameweeks" id="squad">
        <ul className="grid gap-2 md:grid-cols-2">
          {squad.map((p) => (
            <li key={p.id}>
              <PlayerLine p={p} team={t} value={num(p.xp6)} valueLabel="next 6" />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function IndexBars({ title, items, labels }: { title: string; items: Record<string, Indexed>; labels: Record<string, string> }) {
  const rows = Object.entries(items).filter(([, x]) => x.share > 0.01);
  return (
    <div>
      <h3 className="mb-2 text-sm text-chalk-2">{title}</h3>
      <ul className="space-y-1">
        {rows.map(([k, x]) => {
          const d = Math.max(-1, Math.min(1, x.index - 1));
          return (
            <li key={k} className="grid grid-cols-[minmax(0,9rem)_1fr_3.2rem] items-center gap-2 text-sm" title={`${pct(x.share)} of xG conceded, ${num(x.per_match, 2)} per match`}>
              <span className="truncate text-chalk-2">{labels[k] ?? k}</span>
              <span className="relative h-2 rounded-full bg-stand-2">
                <span className="absolute inset-y-[-3px] left-1/2 w-px bg-chalk-3" />
                <span
                  className={cn("absolute inset-y-0 rounded-full", d > 0.1 ? "bg-chalk" : "bg-dim")}
                  style={d >= 0 ? { left: "50%", width: `${d * 50}%` } : { right: "50%", width: `${-d * 50}%` }}
                />
              </span>
              <span className={cn("tab text-right", d > 0.1 ? "font-semibold text-chalk" : "text-chalk-2")}>{signed(d * 100, 0)}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
