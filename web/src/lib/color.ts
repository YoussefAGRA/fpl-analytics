import type { TeamMeta } from "./types";

function luminance(hex: string) {
  const h = hex.replace("#", "");
  if (h.length !== 6) return 0.5;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Club colour that stays visible on the night stands: a near-black kit falls back to its second colour. */
export function kitColor(team?: Pick<TeamMeta, "colors">, fallback = "#94a1b3") {
  if (!team) return fallback;
  const { primary, secondary } = team.colors;
  if (luminance(primary) >= 0.035) return primary;
  return luminance(secondary) >= 0.035 ? secondary : fallback;
}
