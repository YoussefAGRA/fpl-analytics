import { useEffect, useId, useRef } from "react";
import { Clock, Football, Hand, ShieldCheck, X } from "lucide-react";
import { kickoffLabel } from "@/lib/format";
import type { LiveMatch, LivePlayer } from "@/lib/live";
import type { Club } from "./parts";
import styles from "./returns.module.css";
import panel from "./score.module.css";

export const STAT: Record<string, string> = {
  minutes: "Minutes",
  goals_scored: "Goal",
  assists: "Assist",
  clean_sheets: "Clean sheet",
  goals_conceded: "Goals conceded",
  own_goals: "Own goal",
  penalties_saved: "Penalty saved",
  penalties_missed: "Penalty missed",
  yellow_cards: "Yellow card",
  red_cards: "Red card",
  saves: "Saves",
  bonus: "Bonus",
  defensive_contribution: "Defensive contribution",
};

/** statistics whose points come by the handful: the count is a figure ("Saves 6 +2"), not a repetition ("Goal ×2 +10") */
const COUNTED = new Set(["minutes", "saves", "goals_conceded", "defensive_contribution"]);

function statLabel({ stat, value }: { stat: string; value: number }) {
  const count = stat === "bonus" ? "" : COUNTED.has(stat) ? ` ${value}` : value > 1 ? ` ×${value}` : "";
  return (STAT[stat] ?? stat) + count;
}

/** how a player scored, one item per statistic; the bonus FPL has not added yet is marked provisional */
export function scoring(events: { stat: string; value: number; points: number }[], provisional: number): string[] {
  return [
    ...events.map((b) => `${statLabel(b)} ${b.points < 0 ? "−" : "+"}${Math.abs(b.points)}`),
    ...(provisional > 0 ? [`Bonus (provisional) +${provisional}`] : []),
  ];
}

export function remaining(p: LivePlayer, matches: Map<number, LiveMatch>, clubs: Record<number, Club>) {
  return p.matches.map((id) => matches.get(id))
    .filter((m): m is LiveMatch => m?.state === "upcoming" && (m.home === p.team || m.away === p.team))
    .sort((a, b) => (a.kickoff ?? "~").localeCompare(b.kickoff ?? "~"))
    .map((m) => {
      const home = m.home === p.team;
      const opp = clubs[home ? m.away : m.home];
      const rating = home ? m.homeDifficulty : m.awayDifficulty;
      const difficulty = rating && Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;
      const label = `${opp?.short ?? "?"} (${home ? "H" : "A"})`;
      const time = kickoffLabel(m.kickoff);
      const description = `${opp?.name ?? label} ${home ? "home" : "away"}, ${time}, difficulty ${difficulty ? `${difficulty}/5` : "unavailable"}`;
      return { id: m.id, label, difficulty, time, description };
    });
}

type Upcoming = ReturnType<typeof remaining>[number];

export function Fixture({ match }: { match: Upcoming }) {
  return <span className={styles.fixture} title={match.description} data-difficulty={match.difficulty ?? "unknown"}>{match.label}</span>;
}

// Display priority when the player has more events than fit across a card.
const symbols = {
  goals_scored: <Football />, assists: "A", clean_sheets: <ShieldCheck />, defensive_contribution: "DC",
  red_cards: "", penalties_saved: <Hand />, own_goals: "OG", penalties_missed: "PM",
  yellow_cards: "", saves: <Hand />, goals_conceded: "GC", minutes: <Clock />,
};

function SymbolBadge({ stat, value, provisional = false }: { stat: string; value: number; provisional?: boolean }) {
  const repeat = (stat === "goals_scored" || stat === "assists") && value > 1;
  const title = `${STAT[stat] ?? stat}${repeat || stat === "bonus" ? ` ×${value}` : ""}${provisional ? " (provisional)" : ""}`;
  return (
    <span className={styles.symbol} data-event={stat} data-provisional={provisional || undefined} title={title} aria-hidden>
      {stat === "bonus" ? value : symbols[stat as keyof typeof symbols] ?? "·"}
      {repeat && <small>{value}</small>}
    </span>
  );
}

export function Returns({ player }: { player: LivePlayer }) {
  // FPL includes settled bonus in the breakdown. The live estimate covers unawarded matches only.
  const bonus = (player.breakdown.find((b) => b.stat === "bonus")?.points ?? 0) + player.bonus;
  const events = Object.keys(symbols).filter((stat) => stat !== "minutes")
    .map((stat) => player.breakdown.find((b) => b.stat === stat && b.points !== 0))
    .filter((b) => b != null);
  if (!events.length && !bonus) return null;
  const captain = player.captain || player.vice;
  const bothCorners = Boolean(player.sub && captain);
  const slots = bothCorners ? 4 : 5;
  const limit = slots - Number(bonus > 0);
  return (
    <span className={styles.strip} data-sub={player.sub || undefined}
      data-crowded={events.length + Number(bonus > 0) > 3 || bothCorners || undefined} data-both={bothCorners || undefined} aria-hidden>
      {events.slice(0, limit).map((b) => <SymbolBadge key={b.stat} {...b} />)}
      {bonus > 0 && <SymbolBadge stat="bonus" value={bonus} provisional={player.bonus > 0} />}
    </span>
  );
}

function Defcon({ player, points }: { player: LivePlayer; points: number }) {
  if (!player.defcon) return null;
  const { count, target, reward } = player.defcon;
  const left = target - count;
  const single = player.matches.length === 1;
  return (
    <div className="mt-4 text-sm tabular-nums" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">DEFCON{!single && " · Live match"}</span>
        <span><strong className="text-signal">{count}</strong> / {target}</span>
      </div>
      <div className="my-1.5 h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="DEFCON"
        aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(count, target)}>
        <div className="h-full rounded-full bg-signal" style={{ width: `${Math.min(100, 100 * count / target)}%` }} />
      </div>
      <div className="flex justify-between text-xs text-chalk-2">
        <span>{left > 0 ? `${left} more for +${reward} pts` : "Target reached"}</span>
        {points ? <b className="text-signal">+{points}</b> : null}
      </div>
    </div>
  );
}

export function PlayerDialog({ player, fixtures, opponents, time, close }: {
  player: LivePlayer; fixtures: Upcoming[]; opponents: string; time: string; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  // The breakdown combines fixtures. Show each award once alongside its own count.
  const finals = player.finalDefcon ?? [];
  const awarded = player.breakdown.find(b => b.stat === "defensive_contribution")?.points ?? 0;
  const remainingPoints = awarded - finals.reduce((sum, f) => sum + f.points, 0);
  const rows = player.breakdown.filter(b => b.points !== 0 &&
    !(b.stat === "defensive_contribution" && (player.defcon || remainingPoints === 0)))
    .map(b => ({ ...b, provisional: false }));
  if (player.bonus) rows.push({ stat: "bonus", points: player.bonus, value: player.bonus, provisional: true });
  const played = fixtures.length && player.state !== "live" ? "" : time;
  const multiplier = player.counting ? Math.max(1, player.mult) : 1;
  return (
    <dialog ref={ref} aria-labelledby={title} className={panel.dialog} onCancel={close}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <header>
          <h2 id={title} className="heading text-xl">{player.name}</h2>
          <button type="button" aria-label="Close player details" onClick={close}><X size={21} /></button>
        </header>
        <div className={panel.content}>
          {(opponents || played) && <p className="text-sm text-chalk-2">{[opponents, played].filter(Boolean).join(" · ")}</p>}
          <Defcon player={player} points={remainingPoints} />
          {finals.map(({ fixture, opponent, count, target, points }) => (
            <div key={fixture} className={styles.line}>
              <span className="font-semibold">DEFCON{opponent && ` · ${opponent}`}</span>
              <span><strong>{count}</strong><span className="text-chalk-2"> / {target}</span></span>
              <span className="ml-auto text-chalk-2">
                {points > 0 ? <b className="text-signal">+{points}</b> : count < target ? `${target - count} short` : "Target met"}
              </span>
            </div>
          ))}
          {rows.map((b) => (
            <div key={b.stat + b.provisional} className={styles.line}>
              <SymbolBadge {...b} />
              <span>{statLabel(b)}{b.provisional && " (provisional)"}</span>
              <b className="ml-auto">{b.points > 0 ? "+" : "−"}{Math.abs(b.points)}</b>
            </div>
          ))}
          {(rows.length > 0 || !fixtures.length || player.points !== 0) && (
            <div className="mt-3 flex justify-between border-t border-line pt-3 font-bold">
              <span>{player.counting ? "Points" : "Bench points"}{multiplier > 1 && ` (${player.points} × ${multiplier})`}</span>
              <span className="text-signal">{player.points * multiplier}</span>
            </div>
          )}
          {fixtures.map((m) => (
            <div key={m.id} className={styles.line}>
              <Fixture match={m} /> {m.time}
              <span className="ml-auto text-chalk-2">FPL difficulty {m.difficulty ? `${m.difficulty}/5` : "–"}</span>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
