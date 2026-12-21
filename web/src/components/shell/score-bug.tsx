import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { TeamBadge } from "@/components/team-badge";
import { getFixtures, getMeta, teamMap } from "@/lib/data";
import { dayLabel, kickoffLabel } from "@/lib/format";

/** Broadcast score-bug on every page: gameweek, deadline countdown, and the next gameweek's fixtures. */
export function ScoreBug() {
  const meta = getMeta();
  const teams = teamMap();
  const gw = meta.state.next;
  const fixtures = getFixtures().filter((f) => f.gw === gw);
  const deadline = meta.deadlines[String(gw)] ?? meta.state.next_deadline;
  return (
    <header className="border-b border-line bg-night/95 pt-[env(safe-area-inset-top)]">
      <div className="flex items-stretch">
        <Link
          href="/"
          className="slab flex shrink-0 items-center gap-2 bg-armband py-2 pr-7 pl-4 text-night [--cut:14px] md:pl-8"
        >
          {/* the spoken name starts with the visible "GW 17", so voice control finds it (WCAG 2.5.3) */}
          <span className="heading text-[1.05rem] leading-none">GW</span>
          <span className="num text-[2.6rem]">{gw}</span>
          <span className="sr-only">, home</span>
        </Link>
        <div className="flex min-w-0 flex-col sm:shrink-0 justify-center pr-3 pl-3">
          <span className="text-micro whitespace-nowrap text-chalk-3">Deadline {kickoffLabel(deadline, { day: "numeric", month: "short" })}</span>
          <Countdown to={deadline} className="num text-[1.6rem] text-chalk" />
        </div>
        {/* focusable, so the strip can be scrolled from the keyboard when it overflows */}
        <ol tabIndex={0} className="scroll-x ml-auto hidden min-w-0 items-center gap-1 pr-4 sm:flex md:pr-8" aria-label={`Gameweek ${gw} fixtures`}>
          {fixtures.map((f) => {
            const h = teams.get(f.home);
            const a = teams.get(f.away);
            return (
              <li key={f.id} className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1" title={`${h?.name} v ${a?.name}, ${dayLabel(f.kickoff)}`}>
                <TeamBadge team={h} size={22} />
                <span className="text-micro text-chalk-3">v</span>
                <TeamBadge team={a} size={22} />
              </li>
            );
          })}
        </ol>
      </div>
      {/* mobile: fixtures on their own row */}
      <ol tabIndex={0} className="scroll-x flex items-center gap-3 border-t border-line px-4 py-2 sm:hidden" aria-label={`Gameweek ${gw} fixtures`}>
        {fixtures.map((f) => {
          const h = teams.get(f.home);
          const a = teams.get(f.away);
          return (
            <li key={f.id} className="flex shrink-0 items-center gap-1 text-micro text-chalk-2">
              <TeamBadge team={h} size={18} />
              <span>{h?.short}</span>
              <span className="text-chalk-3">v</span>
              <span>{a?.short}</span>
              <TeamBadge team={a} size={18} />
            </li>
          );
        })}
      </ol>
    </header>
  );
}
