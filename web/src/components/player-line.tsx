import { KitRow, Opp } from "@/components/bits";
import { PlayerPhoto } from "@/components/player-photo";
import type { Fx, PlayerRow, TeamRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { kitColor } from "@/lib/color";

/** One player as a list row: kit stripe, cut-out, name, club and fixture, and a right-hand figure. */
export function PlayerLine({
  p,
  team,
  fixtures,
  teams,
  value,
  valueLabel,
  sub,
  className,
}: {
  p: Pick<PlayerRow, "id" | "name" | "photo" | "pos" | "price"> & Partial<Pick<PlayerRow, "status" | "chance">>;
  team?: TeamRow;
  fixtures?: Fx[];
  teams?: Map<number, TeamRow>;
  value?: React.ReactNode;
  valueLabel?: string;
  sub?: React.ReactNode;
  className?: string;
}) {
  return (
    <KitRow color={kitColor(team)} href={`/players/${p.id}`} className={cn("overflow-hidden", className)}>
      <PlayerPhoto src={p.photo} name={p.name} glow={team?.colors.glow} size={40} className="-mb-2 self-end" />
      <div className="min-w-0 flex-1 py-2">
        <div className="truncate text-[0.95rem] font-semibold text-chalk">{p.name}</div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-micro text-chalk-3">
          <span>
            {team?.short} {p.pos}
          </span>
          <span className="tab">£{p.price.toFixed(1)}m</span>
          {p.status && p.status !== "a" && <span className="font-semibold text-chalk">{p.chance ? `${p.chance}% to play` : "Out"}</span>}
          {fixtures?.map((f, i) => <Opp key={i} fx={f} team={teams?.get(f.opp)} compact />)}
        </div>
        {sub}
      </div>
      {value !== undefined && (
        <div className="shrink-0 text-right">
          <div className="num text-[1.7rem] text-chalk">{value}</div>
          {valueLabel && <div className="text-[0.68rem] text-chalk-3">{valueLabel}</div>}
        </div>
      )}
    </KitRow>
  );
}
