import { TeamBadge } from "@/components/team-badge";
import { litColor } from "@/lib/color";
import { dayLabel, kickoffLabel, num, pct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Fixture, TeamRow } from "@/lib/types";

/** Pre-match projections. Live and final scores are rendered separately in FixtureWeeks. */
export function FixtureRow({ f, teams }: { f: Fixture; teams: Map<number, TeamRow> }) {
  const h = teams.get(f.home);
  const a = teams.get(f.away);
  const label = `${h?.name} v ${a?.name}: home win ${pct(f.p_home)}, draw ${pct(f.p_draw)}, away win ${pct(f.p_away)}`;
  // the picked result reads brighter; older snapshots have no pick, and nothing is emphasised
  const picked = (side: "home" | "draw" | "away") => (f.pick === side ? "font-semibold text-chalk" : undefined);
  return (
    <li data-fixture={f.id} className="versus rounded-lg px-4 pt-5 pb-4" style={{ "--home": litColor(h), "--away": litColor(a) } as React.CSSProperties}>
      <div className="flex items-center justify-between gap-2">
        <TeamBadge team={h} size={48} />
        <span className="text-sm text-chalk-2">{kickoffLabel(f.kickoff)}</span>
        <TeamBadge team={a} size={48} />
      </div>
      <dl className="mt-3 grid grid-cols-[1fr_4.5rem_1fr] items-center">
        <dt className="order-2 text-center text-xs font-medium text-chalk-2">Projected goals</dt>
        <dd className="num order-1 text-3xl">
          <span className="sr-only">{h?.name} </span>
          {num(f.xg_home, 2)}
        </dd>
        <dd className="num order-3 text-right text-3xl">
          <span className="sr-only">{a?.name} </span>
          {num(f.xg_away, 2)}
        </dd>
      </dl>
      <div className="mt-4 flex h-1 gap-[3px]" role="img" aria-label={label}>
        {(["home", "draw", "away"] as const).map((side) => (
          <span key={side} className={cn("rounded-full", f.pick === side ? "bg-chalk" : "bg-white/30")} style={{ width: `${{ home: f.p_home, draw: f.p_draw, away: f.p_away }[side] * 100}%` }} />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-2 text-sm text-chalk-2">
        <div className={picked("home")}>
          <span className="font-semibold text-chalk">{h?.short}</span> {pct(f.p_home)}
        </div>
        <div className={cn("text-center", picked("draw"))}>{pct(f.p_draw)} draw</div>
        <div className={cn("text-right", picked("away"))}>
          {pct(f.p_away)} <span className="font-semibold text-chalk">{a?.short}</span>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-[1fr_auto_1fr] border-t border-line pt-3 text-xs text-chalk-2">
        <dt className="order-2 text-center text-chalk-3">Clean sheet</dt>
        <dd className="order-1">{pct(f.cs_home)}</dd>
        <dd className="order-3 text-right">{pct(f.cs_away)}</dd>
      </dl>
      {f.market && (
        <p className="mt-1 text-xs text-chalk-2">
          Bookmakers: {pct(f.market.p_home)} / {pct(f.market.p_draw)} / {pct(f.market.p_away)}
        </p>
      )}
    </li>
  );
}

/** `rail`: on a phone each day scrolls sideways instead of making a long page */
export function FixtureBoard({ fixtures, teams, rail = false }: { fixtures: Fixture[]; teams: Map<number, TeamRow>; rail?: boolean }) {
  const byDay = new Map<string, Fixture[]>();
  for (const f of fixtures) {
    const k = dayLabel(f.kickoff);
    byDay.set(k, [...(byDay.get(k) ?? []), f]);
  }
  return (
    <div className="space-y-7">
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day}>
          <h3 className="mb-3 text-base font-semibold text-chalk-2">{day}</h3>
          <ul
            className={cn(
              "gap-3 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] lg:gap-4",
              rail ? "scroll-x -mx-5 flex px-5 *:w-68 *:shrink-0 sm:mx-0 sm:px-0 sm:*:w-auto" : "grid",
            )}
            tabIndex={rail ? 0 : undefined}
            aria-label={rail ? `Matches, ${day}` : undefined}
          >
            {list.map((f) => (
              <FixtureRow key={f.id} f={f} teams={teams} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
