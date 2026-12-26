import { PitchBoard, PitchCard } from "@/components/pitch-card";

export type PitchPlayer = {
  id: number;
  name: string;
  team: string;
  kit: string;
  glow: string;
  photo: string | null;
  pos: "GKP" | "DEF" | "MID" | "FWD";
  price: number;
  xp: number;
};

const ORDER = ["GKP", "DEF", "MID", "FWD"] as const;

/** Starting XI by line on the turf, the bench in a strip beneath. */
export function Pitch({
  xi,
  bench,
  captain,
  vice,
  fresh = [],
}: {
  xi: PitchPlayer[];
  bench: PitchPlayer[];
  captain?: number;
  vice?: number;
  fresh?: number[];
}) {
  const card = (p: PitchPlayer) => (
    <PitchCard
      key={p.id}
      name={p.name}
      photo={p.photo}
      kit={p.kit}
      value={(p.xp * (p.id === captain ? 2 : 1)).toFixed(1)}
      armband={p.id === captain ? "C" : p.id === vice ? "V" : undefined}
      change={fresh.includes(p.id) ? "In" : undefined}
      profile={{ href: `/players/${p.id}`, title: `${p.name}, ${p.team}, £${p.price.toFixed(1)}m` }}
    />
  );
  return <PitchBoard rows={ORDER.map((pos) => xi.filter((p) => p.pos === pos).map(card))} bench={bench.map(card)} />;
}
