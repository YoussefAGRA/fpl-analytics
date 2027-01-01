import type { EntryPicks } from "./fpl";
import { FplError } from "./fpl-request";
import { unlimitedTransfers } from "./live";

// Reject stale or partial responses before caching them for Live and the league.
export function validatePicks(team: EntryPicks, gw: number): EntryPicks {
  const players = team.picks?.map(p => p.element);
  if (team.entry_history?.event !== gw || players?.length !== 15 ||
      players.some(id => !Number.isInteger(id) || id <= 0) || new Set(players).size !== 15) {
    throw new FplError(502, "picks", "invalid deadline squad");
  }
  return team;
}

type Move = { element_out: number; element_in: number };

export async function gameweekTransfers(
  gw: number,
  picks: (week: number) => Promise<EntryPicks | null>,
  log: () => Promise<(Move & { event: number })[]>,
  position: (id: number) => number,
): Promise<Move[]> {
  if (gw === 1) return [];
  const current = await picks(gw);
  if (!current) throw new FplError(502, "picks", "missing squad");
  if (!unlimitedTransfers(current.active_chip)) {
    // Each ordinary transfer counts, including multiple moves in the same slot.
    return (await log()).filter(t => t.event === gw);
  }

  // A Wildcard immediately after a Free Hit starts from the restored squad.
  let previous = await picks(gw - 1);
  if (current.active_chip === "wildcard" && previous?.active_chip === "freehit") {
    previous = gw > 2 ? await picks(gw - 2) : null;
  }
  if (!previous) throw new FplError(502, "picks", "missing previous squad");

  // Include the bench. Changes to captaincy and lineup order don't change membership.
  const before = new Set(previous.picks.map(p => p.element));
  const after = new Set(current.picks.map(p => p.element));
  const only = (a: Set<number>, b: Set<number>) =>
    [...a].filter(id => !b.has(id)).sort((x, y) => position(x) - position(y) || x - y);
  const outgoing = only(before, after);
  const incoming = only(after, before);
  // Rows align two independent columns by position, not the order of transactions.
  return outgoing.map((element_out, i) => ({ element_out, element_in: incoming[i] }));
}
