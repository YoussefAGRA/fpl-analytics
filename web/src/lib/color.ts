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

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/**
 * The club's light on the black stage: its first colour, or its second when the first is white or black. Darkened until
 * white text on it reaches a contrast of 4.5, and a navy raised until it still reads as a light.
 */
export function litColor(team?: Pick<TeamMeta, "colors">, fallback = "#4a4a54") {
  if (!team) return fallback;
  const { primary, secondary, glow } = team.colors;
  const plain = (c: string) => luminance(c) > 0.75 || luminance(c) < 0.018;
  const pick = [primary, secondary, glow].find((c) => c && !plain(c)) ?? fallback;
  let rgb = [1, 3, 5].map((i) => parseInt(pick.slice(i, i + 2), 16));
  while (1.05 / (luminance(toHex(rgb)) + 0.05) < 4.5) rgb = rgb.map((v) => v * 0.96);
  while (luminance(toHex(rgb)) < 0.045) rgb = rgb.map((v) => Math.min(255, v * 1.06 + 1));
  return toHex(rgb);
}
