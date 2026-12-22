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

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/**
 * The club's light on the black stage: its first colour, or its second when the first is white or black. Darkened until
 * white text on it reaches a contrast of 4.5.
 */
export function litColor(team?: Pick<TeamMeta, "colors">, fallback = "#3a3a42") {
  if (!team) return fallback;
  const { primary, secondary, glow } = team.colors;
  const plain = (c: string) => luminance(c) > 0.75 || luminance(c) < 0.018;
  const pick = [primary, secondary, glow].find((c) => c && !plain(c)) ?? fallback;
  let rgb = [1, 3, 5].map((i) => parseInt(pick.slice(i, i + 2), 16));
  while (1.05 / (luminance(toHex(rgb)) + 0.05) < 4.5) rgb = rgb.map((v) => v * 0.96);
  return toHex(rgb);
}
