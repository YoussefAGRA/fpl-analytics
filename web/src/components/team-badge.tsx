import Image from "next/image";
import type { TeamMeta } from "@/lib/types";

/** Crests drawn in navy alone, lost on our night blue without a thin light edge. */
const NAVY = new Set(["TOT"]);

/** Club crest (SVG from the Premier League CDN); a kit-coloured disc if the crest is missing. */
export function TeamBadge({ team, size = 24, eager = false, className }: { team?: Pick<TeamMeta, "badge" | "short" | "colors" | "name">; size?: number; eager?: boolean; className?: string }) {
  if (!team) return <span style={{ width: size, height: size }} className="inline-block shrink-0" />;
  if (!team.badge)
    return (
      <span
        className={`inline-grid shrink-0 narrow place-items-center rounded-full text-xs font-bold text-night ${className ?? ""}`}
        style={{ width: size, height: size, background: team.colors.primary }}
        aria-label={team.name}
      >
        {size < 28 ? team.short[0] : team.short}
      </span>
    );
  return (
    <Image
      src={team.badge}
      alt={team.name}
      width={size}
      height={size}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      className={`shrink-0 object-contain ${className ?? ""}`}
      style={{ width: size, height: size, filter: NAVY.has(team.short) ? "drop-shadow(0 0 0.5px #f1f3ea) drop-shadow(0 0 0.5px #f1f3ea)" : undefined }}
    />
  );
}
