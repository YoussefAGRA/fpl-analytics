import type { ImpactPlayer } from "./impact";

export type WorldPlayer = Pick<ImpactPlayer, "id" | "team" | "name" | "remaining" | "mine" | "rivals"> & {
  bench: boolean; points: number; goal: number; assist: number;
};
export type World = { rank: number; gw: number; sample: number; field: number; density: number; players: WorldPlayer[] };

// Use actual page positions rather than the shared rank of tied scores.
// A flat or reversed score curve cannot support a local places-per-point estimate.
export function density(bands: { position: number; total: number }[]) {
  const first = bands.at(0), last = bands.at(-1);
  if (!first || !last || first.total - last.total < 3 || first.position >= last.position ||
      bands.some((b, i) => i && b.total > bands[i - 1].total)) return null;
  return (last.position - first.position) / (first.total - last.total);
}

// Local approximation at the official rank. Multipliers include captains and projected substitutions.
// Positive means places gained. For retrospective attribution remove the return, then reverse the comparison.
export function worldSwing(world: Pick<World, "rank" | "field" | "density">, player: Pick<WorldPlayer, "mine" | "rivals">, points: number, past: boolean) {
  const direction = past ? -1 : 1;
  const gain = points * (player.mine - player.rivals) * world.density;
  const alternative = Math.max(1, Math.min(world.field, Math.round(world.rank - direction * gain)));
  return direction * (world.rank - alternative);
}
