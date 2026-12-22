import Link from "next/link";
import { PlayerPhoto } from "@/components/player-photo";
import { cn } from "@/lib/utils";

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

function Card({ p, captain, vice, isNew }: { p: PitchPlayer; captain?: boolean; vice?: boolean; isNew?: boolean }) {
  return (
    <Link href={`/players/${p.id}`} className="group flex max-w-20 min-w-0 flex-1 flex-col items-center @lg:w-24 @lg:max-w-none @lg:flex-none" title={`${p.name}, ${p.team}, £${p.price.toFixed(1)}m`}>
      <span className="relative">
        <PlayerPhoto src={p.photo} name={p.name} glow={p.glow} size={46} className="@lg:hidden" />
        <PlayerPhoto src={p.photo} name={p.name} glow={p.glow} size={58} className="@max-lg:hidden" />
        {(captain || vice) && (
          <span
            className={cn(
              "absolute -top-1 -right-1 grid size-5 place-items-center rounded-full text-xs font-bold",
              captain ? "bg-armband text-night" : "bg-chalk text-night",
            )}
            aria-label={captain ? "Captain" : "Vice-captain"}
          >
            {captain ? "C" : "V"}
          </span>
        )}
        {isNew && <span className="absolute -top-1 -left-1 rounded-sm bg-signal px-1 text-xs font-bold text-night">In</span>}
      </span>
      <span className="kit slim w-full truncate rounded-t-sm bg-night/90 px-1 pl-2 text-center text-xs font-semibold text-chalk group-hover:bg-night" style={{ "--kit": p.kit } as React.CSSProperties}>
        {p.name}
      </span>
      <span className="w-full rounded-b-sm bg-stand-2/90 text-center text-xs text-chalk-2 tab">{(p.xp * (captain ? 2 : 1)).toFixed(1)}</span>
    </Link>
  );
}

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
  return (
    <div className="@container overflow-hidden rounded-lg">
      <div className="turf relative space-y-3 px-1 py-4 @lg:space-y-5 @lg:py-6">
        <div aria-hidden className="absolute inset-x-[12%] top-0 h-[16%] border-x-2 border-b-2 border-white/15" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-white/15" />
        {ORDER.map((pos) => (
          <div key={pos} className="relative flex justify-center gap-0.5 @sm:gap-1 @lg:gap-4 @3xl:justify-evenly @3xl:px-8">
            {xi
              .filter((p) => p.pos === pos)
              .map((p) => (
                <Card key={p.id} p={p} captain={p.id === captain} vice={p.id === vice} isNew={fresh.includes(p.id)} />
              ))}
          </div>
        ))}
      </div>
      {bench.length > 0 && (
        <div className="flex items-start justify-center gap-1 bg-stand-2 px-1 py-3 @lg:gap-4">
          <span className="self-center pr-1 text-xs text-chalk-3">Bench</span>
          {bench.map((p) => (
            <Card key={p.id} p={p} isNew={fresh.includes(p.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
