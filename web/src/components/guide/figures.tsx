import { FDR_BG, FdrCell } from "@/components/bits";
import { Histogram } from "@/components/charts/histogram";
import { CountUp } from "@/components/count-up";
import { CutOut } from "@/components/cut-out";
import { DataAge } from "@/components/data-age";
import { num, pct, signed } from "@/lib/format";
import type { Candidate, Components, FdrFx, PlayerRow, ShotTuple, TeamRow } from "@/lib/types";
import { cn } from "@/lib/utils";

// The figure at the top of each pop-up of the guide: the word at work, with the numbers of the week. Each one plays
// once when it opens (globals.css, `.pop`: --i is its turn).

const turn = (i: number) => ({ "--i": i }) as React.CSSProperties;

export function IdFigure({ gw }: { gw: number }) {
  return (
    <div className="grid h-full content-center gap-2">
      <p className="text-sm text-white/85">fantasy.premierleague.com</p>
      <p className="flex flex-wrap items-center gap-y-2 text-lg font-semibold text-white lg:text-xl">
        /entry/
        <b className="num pop mx-1 rounded-md bg-white px-3 py-2 text-3xl text-black lg:text-4xl" style={turn(1)}>
          1234567
        </b>
        /event/{gw}
      </p>
    </div>
  );
}

const SOURCE: Partial<Record<keyof Components, string>> = { appearance: "Minutes", goals: "Goals", assists: "Assists", clean_sheet: "Clean sheet", bonus: "Bonus", saves: "Saves", defcon: "Defending" };

export function ProjectedFigure({ p, top }: { p: PlayerRow; top: Candidate }) {
  const parts = (Object.keys(SOURCE) as (keyof Components)[])
    .map((k) => ({ k, v: top.comp[k] ?? 0 }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 4);
  return (
    <>
      <CutOut src={p.photo} sizes="16rem" className="word-cutout" />
      <p className="num text-7xl text-white">
        <CountUp text={num(top.xp)} />
      </p>
      <p className="mt-2 text-sm text-white/85">points for {p.name}</p>
      <ul className="mt-4 grid max-w-42 gap-1.5 sm:max-w-46">
        {parts.map(({ k, v }, i) => (
          <li key={k} className="grid grid-cols-[4.75rem_1fr] items-center gap-2 text-sm text-white">
            {SOURCE[k]}
            <span className="flex items-center gap-2">
              <span className="pop-bar h-2 rounded-full bg-white" style={{ ...turn(i + 1), width: `${(v / parts[0].v) * 45}%` }} />
              {num(v)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function BenchFigure({ bench }: { bench: PlayerRow[] }) {
  const outfield = bench.filter((p) => p.pos !== "GKP");
  const keeper = bench.filter((p) => p.pos === "GKP");
  return (
    <ol className="grid h-full content-center gap-1.5">
      {[...outfield, ...keeper].map((p, i) => (
        <li key={p.id} className={cn("pop flex min-h-9 items-center gap-3 rounded-md px-4 text-base font-semibold", i === 0 ? "bg-white text-black" : "bg-black/45 text-white")} style={turn(i)}>
          <span className="num w-5 text-lg">{p.pos === "GKP" ? "–" : i + 1}</span>
          {p.name}
          <span className="ml-auto text-sm font-medium">{i === 0 ? "first to come in" : p.pos === "GKP" ? "for the goalkeeper only" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

export function DoubledFigure({ p, top }: { p: PlayerRow; top: Candidate }) {
  return (
    <>
      <CutOut src={p.photo} sizes="16rem" className="word-cutout" />
      <p className="pop num text-4xl text-white/85" style={turn(0)}>
        {num(top.xp)} <span className="text-white">× 2</span>
      </p>
      <p className="num mt-3 text-7xl text-white sm:text-8xl">
        <CountUp text={num(top.cap)} />
      </p>
      <p className="mt-3 max-w-36 text-sm text-white/85 sm:max-w-none">with {p.name} as captain</p>
    </>
  );
}

export function HaulFigure({ p, top }: { p: PlayerRow; top: Candidate }) {
  return (
    <>
      <div className="flex gap-10">
        {[
          ["Blank", pct(top.pblank), "2 points or fewer"],
          ["Haul", pct(top.p8), "8 points or more"],
        ].map(([k, v, sub], i) => (
          <p key={k} className="pop text-sm text-white/85" style={turn(i)}>
            {k}
            <span className="num mt-2 mb-2 block text-5xl text-white">{v}</span>
            {sub}
          </p>
        ))}
      </div>
      <div className="mt-5">
        <Histogram hist={top.hist} threshold={8} height={72} label={`${p.name}, points`} />
      </div>
    </>
  );
}

export function OwnedFigure({ p }: { p: PlayerRow }) {
  const n = Math.round(p.own);
  return (
    <div className="grid h-full grid-cols-[auto_1fr] items-center gap-6">
      <div className="grid grid-cols-10 gap-1.5" aria-hidden>
        {Array.from({ length: 100 }, (_, i) => (
          <span key={i} className={cn("size-3 rounded-full lg:size-3.5", i < n ? "pop bg-white" : "bg-white/22")} style={turn(i / 6)} />
        ))}
      </div>
      <p className="text-sm text-white/85">
        <span className="num mb-2 block text-5xl text-white">{n}</span>
        managers in 100 own {p.name}
      </p>
    </div>
  );
}

export function ShotsFigure({ shots, name }: { shots: ShotTuple[]; name: string }) {
  const near = shots.filter((s) => s[0] > 0.76);
  const best = near.toSorted((a, b) => b[2] - a[2])[0];
  const line = { stroke: "rgb(255 255 255 / 0.45)", strokeWidth: 0.25, fill: "none" };
  return (
    <svg viewBox="8 -3 52 28" className="h-full w-full" role="img" aria-label={`Shots of ${name}: a bigger circle is a better chance`}>
      <rect x={13.84} y={0} width={40.32} height={16.5} {...line} />
      <rect x={24.84} y={0} width={18.32} height={5.5} {...line} />
      <rect x={30.34} y={-1.8} width={7.32} height={1.8} {...line} />
      <path d="M 26.69 16.5 A 9.15 9.15 0 0 0 41.31 16.5" {...line} />
      <path d="M 8 0 H 60" {...line} />
      {near.map((s, i) => (
        <circle key={i} className="pop" style={{ ...turn(i / 4), transformBox: "fill-box", transformOrigin: "center" }} cx={(1 - s[1]) * 68} cy={(1 - s[0]) * 105} r={0.5 + Math.sqrt(s[2]) * 1.9} fill={s[3] === 0 ? "#fff" : "rgb(255 255 255 / 0.25)"} stroke="#fff" strokeWidth={0.2} />
      ))}
      {best && (
        <text x={(1 - best[1]) * 68 + 3} y={(1 - best[0]) * 105 + 0.9} fill="#fff" fontSize={2.6} fontWeight={700} stroke="#000" strokeWidth={0.5} paintOrder="stroke">
          {num(best[2], 2)} xG
        </text>
      )}
    </svg>
  );
}

export function TransferFigure({ most }: { most: number }) {
  return (
    <div className="grid h-full content-center gap-6">
      <div>
        <p className="text-sm text-white/85">Free transfers, one more each gameweek</p>
        <div className="mt-3 flex gap-2">
          {Array.from({ length: most }, (_, i) => (
            <span key={i} className={cn("pop num grid h-14 flex-1 place-items-center rounded-md text-2xl", i === 0 ? "bg-white text-black" : "bg-black/45 text-white")} style={turn(i)}>
              {i + 1}
            </span>
          ))}
        </div>
      </div>
      <p className="flex items-baseline gap-3 text-sm text-white/85">
        <span className="pop num text-5xl text-white" style={turn(6)}>
          −4
        </span>
        points for every transfer beyond them
      </p>
    </div>
  );
}

export function FixturesFigure({ team, teams, gws }: { team: TeamRow; teams: Map<number, TeamRow>; gws: { gw: number; fixtures: FdrFx[] }[] }) {
  return (
    <div className="grid h-full content-center gap-5">
      <p className="text-sm text-white/85">{team.name}, the next {gws.length} gameweeks</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${gws.length}, minmax(0, 1fr))` }}>
        {gws.map(({ gw, fixtures }, i) => (
          <div key={gw} className="pop grid content-start gap-1" style={turn(i)}>
            {fixtures.length ? fixtures.map((fx) => <FdrCell key={fx.opp} fx={fx} team={teams.get(fx.opp)} mode="att" />) : <span className="grid min-h-9 place-items-center text-sm text-white/85">–</span>}
            <span className="text-center text-xs text-white/85">GW{gw}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 text-sm text-white">
        Easier
        <span className="flex flex-1 gap-1" aria-hidden>
          {FDR_BG.slice(1).map((c) => (
            <span key={c} className="h-2 flex-1 rounded-full" style={{ background: c }} />
          ))}
        </span>
        Harder
      </div>
    </div>
  );
}

export function DeadlineFigure({ day, lock, first }: { day: string; lock: string; first: string | null }) {
  return (
    <div className="grid h-full content-center">
      <p className="text-sm text-white/85">{day}, London time</p>
      <div className="mt-4 grid grid-cols-[auto_1fr_auto] items-center gap-4">
        <span className="pop num text-5xl text-white lg:text-6xl" style={turn(0)}>
          {lock}
        </span>
        <span className="pop-bar h-0.5 bg-white/60" style={turn(2)} />
        <span className="pop num text-4xl text-white/85 lg:text-5xl" style={turn(5)}>
          {first ?? "–"}
        </span>
      </div>
      <p className="mt-3 flex justify-between text-sm text-white">
        <span>teams lock</span>
        <span>first match</span>
      </p>
    </div>
  );
}

export const CHIPS = [
  ["WC", "Wildcard", "Change your whole squad for free"],
  ["FH", "Free Hit", "A new squad for one gameweek only"],
  ["BB", "Bench Boost", "Your bench scores too"],
  ["TC", "Triple Captain", "Your captain scores three times"],
] as const;

export function ChipsFigure() {
  return (
    <ul className="grid h-full content-center gap-2.5">
      {CHIPS.map(([short, name, what], i) => (
        <li key={short} className="flex items-center gap-4">
          <span className="pop-flip num grid size-11 shrink-0 place-items-center rounded-full bg-white text-base text-black" style={turn(i)} aria-hidden>
            {short}
          </span>
          <span className="text-sm text-white/85">
            <span className="block text-base font-bold text-white">{name}</span>
            {what}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FreshFigure({ at, date, deadline }: { at: string; date: string; deadline: string }) {
  return (
    <div className="grid h-full content-center gap-4">
      <div className="pop rounded-md bg-black/60 px-4 py-3" style={turn(0)}>
        <DataAge what="Projections" at={at} date={date} deadline={deadline} className="text-base text-white" />
      </div>
      <p className="text-sm text-white/85">Under the title of every page with projections. London time: {date}.</p>
    </div>
  );
}

export function PointsFigure({ rows }: { rows: [string, number][] }) {
  return (
    <ul className="grid h-full content-end gap-1.5">
      {rows.map(([what, n], i) => (
        <li key={what} className="pop flex min-h-8 items-center rounded-md bg-black/45 px-4 text-base text-white" style={turn(i)}>
          {what}
          <span className="num ml-auto text-xl">{signed(n, 0)}</span>
        </li>
      ))}
    </ul>
  );
}

export function BonusFigure() {
  return (
    <div className="flex h-full items-end justify-center gap-3 pt-4" aria-hidden>
      {[
        [2, "h-28"],
        [3, "h-40"],
        [1, "h-18"],
      ].map(([n, h], i) => (
        <span key={n} className={cn("pop-rise num grid w-22 content-start justify-items-center rounded-t-lg bg-white pt-4 text-4xl text-black", h)} style={turn([1, 2, 0][i])}>
          +{n}
        </span>
      ))}
    </div>
  );
}

export function LeagueFigure() {
  const row = "flex min-h-11 items-center gap-4 rounded-md px-4 text-base font-semibold";
  return (
    <div className="grid h-full content-center gap-2">
      <p className="mb-1 text-sm text-white/85">An example: your captain scores, and you go past your friend</p>
      <p className={cn(row, "swap-up bg-white text-black")}>
        <span className="num text-lg">1</span> You <span className="num ml-auto text-xl">64</span>
      </p>
      <p className={cn(row, "swap-down bg-black/45 text-white")}>
        <span className="num text-lg">2</span> Your friend <span className="num ml-auto text-xl">58</span>
      </p>
    </div>
  );
}
