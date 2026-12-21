import "server-only";
import type { Club } from "@/components/live/parts";
import { kitColor } from "./color";
import { getMeta } from "./data";

/** the clubs by code, with what the live pages draw: names, badge and kit colours */
export const liveClubs = (): Record<number, Club> =>
  Object.fromEntries(getMeta().teams.map((t) => [t.code, { code: t.code, short: t.short, name: t.name, badge: t.badge, colors: t.colors, kit: kitColor(t) }]));
