import { TeamBadge } from "@/components/team-badge";
import { kitColor } from "@/lib/color";
import { dayLabel, kickoffLabel, pct } from "@/lib/format";
import type { Fixture, TeamRow } from "@/lib/types";

/** Predicted fixture: expected goals each side, home / draw / away bar, the predicted score (the likeliest score of the
 * likeliest result), the likeliest exact scores, clean-sheet odds. */
export function FixtureRow({ f, teams }: { f: Fixture; teams: Map<number, TeamRow> }) {
  const h = teams.get(f.home);
  const a = teams.get(f.away);
  const label = `${h?.name} v ${a?.name}: home win ${pct(f.p_home)}, draw ${pct(f.p_draw)}, away win ${pct(f.p_away)}`;
  // the picked result reads brighter; older snapshots have no pick, and nothing is emphasised
  const picked = (side: "home" | "draw" | "away") => (f.pick === side ? "font-semibold text-chalk" : undefined);
  return (
    <li data-pick={f.pick} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 rounded-md bg-stand px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <TeamBadge team={h} size={28} />
        <div className="min-w-0">
          <div className="truncate text-[0.9rem] font-semibold">{h?.short}</div>
          <div className="text-[0.7rem] text-chalk-3 tab">{f.xg_home.toFixed(2)} xG</div>
        </div>
      </div>
      <div className="text-center">
        <div className="num text-[1.6rem] tab">
          <span className="sr-only">Predicted score </span>
          {f.score[0]}
          <span className="px-1 text-chalk-3">–</span>
          {f.score[1]}
        </div>
        <div className="text-[0.65rem] text-chalk-3">{kickoffLabel(f.kickoff)}</div>
      </div>
      <div className="flex min-w-0 items-center justify-end gap-2 text-right">
        <div className="min-w-0">
          <div className="truncate text-[0.9rem] font-semibold">{a?.short}</div>
          <div className="text-[0.7rem] text-chalk-3 tab">{f.xg_away.toFixed(2)} xG</div>
        </div>
        <TeamBadge team={a} size={28} />
      </div>
      <div className="col-span-3">
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={label}>
          <span style={{ width: `${f.p_home * 100}%`, background: kitColor(h) }} />
          <span className="bg-chalk-3/60" style={{ width: `${f.p_draw * 100}%` }} />
          <span style={{ width: `${f.p_away * 100}%`, background: kitColor(a) }} />
        </div>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-2 text-[0.68rem] leading-snug text-chalk-2 tab">
          <div>
            <div className={picked("home")}>{pct(f.p_home)} win</div>
            <div className="text-chalk-3">{pct(f.cs_home)} clean sheet</div>
          </div>
          <div className={`text-center ${picked("draw") ?? "text-chalk-3"}`}>{pct(f.p_draw)} draw</div>
          <div className="text-right">
            <div className={picked("away")}>{pct(f.p_away)} win</div>
            <div className="text-chalk-3">{pct(f.cs_away)} clean sheet</div>
          </div>
        </div>
        {f.top && (
          <div className="mt-1 text-[0.68rem] text-chalk-3 tab">
            Likeliest scores:{" "}
            {f.top.map(([hg, ag, p], i) => (
              <span key={`${hg}-${ag}`}>
                {i > 0 && " · "}
                <span className="text-chalk-2">
                  {hg}–{ag}
                </span>{" "}
                {pct(p)}
              </span>
            ))}
          </div>
        )}
        {f.market && (
          <div className="mt-0.5 text-[0.68rem] text-chalk-3 tab">
            Bookmakers: {pct(f.market.p_home)} / {pct(f.market.p_draw)} / {pct(f.market.p_away)}
          </div>
        )}
      </div>
    </li>
  );
}

export function FixtureBoard({ fixtures, teams }: { fixtures: Fixture[]; teams: Map<number, TeamRow> }) {
  const byDay = new Map<string, Fixture[]>();
  for (const f of fixtures) {
    const k = dayLabel(f.kickoff);
    byDay.set(k, [...(byDay.get(k) ?? []), f]);
  }
  return (
    <div className="space-y-4">
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day}>
          <h3 className="mb-1.5 text-[0.8rem] text-chalk-3">{day}</h3>
          <ul className="grid gap-1.5">
            {list.map((f) => (
              <FixtureRow key={f.id} f={f} teams={teams} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
