import Image from "next/image";
import type { TeamMeta } from "@/lib/types";

/** Crests in a single dark or red ink, lost on black or in their own club's light without a thin white edge. */
const EDGED = new Set(["TOT", "LIV", "NFO"]);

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
      style={{ width: size, height: size, filter: EDGED.has(team.short) ? "drop-shadow(0 0 0.75px #ffffff) drop-shadow(0 0 0.75px #ffffff)" : undefined }}
    />
  );
}
