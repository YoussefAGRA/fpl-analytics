import type { BpsRow, FplFixture, LiveMatch } from "./live";

// The gameweek's scores for everyone (lot 11): who scored, who assisted and who takes the bonus, match by match.

export type MatchEvent = { name: string; n: number };
/** own goals sit with the side they counted for, marked as such in the name */
export type MatchSide = { goals: MatchEvent[]; assists: MatchEvent[]; reds: MatchEvent[]; bonus: MatchEvent[] };
export type GameweekMatch = LiveMatch & { sides: [MatchSide, MatchSide]; /** false while FPL has not added the bonus */ bonusFinal: boolean };
export type GameweekView = { gw: number; matches: GameweekMatch[]; anyLive: boolean; nextKickoff: string | null; finished: boolean; updated: string };

/** `provisional`: this match's bonus worked out from the BPS, when FPL has not added its own yet. */
export function matchSides(
  f: Pick<FplFixture, "stats" | "team_h" | "team_a">,
  name: (element: number) => string,
  team: (element: number) => number | undefined,
  provisional: Map<number, number> | undefined,
): [MatchSide, MatchSide] {
  const rows = (stat: string, side: "h" | "a"): BpsRow[] => f.stats.find((s) => s.identifier === stat)?.[side] ?? [];
  const list = (rs: BpsRow[], mark = ""): MatchEvent[] =>
    rs.filter((r) => r.value > 0).toSorted((x, y) => y.value - x.value).map((r) => ({ name: `${name(r.element)}${mark}`, n: r.value }));
  const guess = [...(provisional ?? [])].map(([element, value]) => ({ element, value }));
  const side = (own: "h" | "a", other: "h" | "a", club: number): MatchSide => ({
    goals: [...list(rows("goals_scored", own)), ...list(rows("own_goals", other), " (own goal)")],
    assists: list(rows("assists", own)),
    reds: list(rows("red_cards", own)),
    bonus: provisional ? list(guess.filter((r) => team(r.element) === club)) : list(rows("bonus", own)),
  });
  return [side("h", "a", f.team_h), side("a", "h", f.team_a)];
}

/**
 * The gameweek a page opens on, before the reader chooses: the one being played, otherwise the next one.
 * `current` and `over` come from the last snapshot; `live` from FPL a moment ago, which knows if a new week has begun.
 */
export function openingWeek(current: number | null, over: boolean, weeks: number[], live: Pick<GameweekView, "gw" | "finished"> | null): number {
  if (live && live.gw !== current && !live.finished) return live.gw;
  if (current != null && !over) return current;
  return weeks[0] ?? current ?? 1;
}
