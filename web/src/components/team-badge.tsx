import Image from "next/image";
import type { TeamMeta } from "@/lib/types";

/** Club crest (SVG from the Premier League CDN); a kit-coloured disc if the crest is missing. */
export function TeamBadge({ team, size = 24, className }: { team?: Pick<TeamMeta, "badge" | "short" | "colors" | "name">; size?: number; className?: string }) {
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
      className={`shrink-0 object-contain ${className ?? ""}`}
      style={{ width: size, height: size }}
    />
  );
}
