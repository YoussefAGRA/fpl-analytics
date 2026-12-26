export const pct = (x: number | null | undefined, digits = 0) =>
  x == null || Number.isNaN(x) ? "–" : `${(x * 100).toFixed(digits)}%`;

export const num = (x: number | null | undefined, digits = 1) =>
  x == null || Number.isNaN(x) ? "–" : x.toFixed(digits);

export const signed = (x: number | null | undefined, digits = 1) =>
  x == null || Number.isNaN(x) ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(digits)}`;

export const price = (x: number) => `£${x.toFixed(1)}m`;

// pblank counts player scores <= 2. Doubling changes the cutoff, not the probability.
export const CAPTAIN_BLANK_LABEL = "4 pts or fewer";

export const POS_LABEL: Record<string, string> = { GKP: "Goalkeeper", DEF: "Defender", MID: "Midfielder", FWD: "Forward" };

export const prevSeason = (s: string) =>
  s.replace(/^(\d{4})-(\d{2})$/, (_, a, b) => `${Number(a) - 1}-${String(Number(b) - 1).padStart(2, "0")}`);

export const SEASON_SHORT = (s: string) => s.replace(/^20(\d\d)-(\d\d)$/, "$1/$2");

export function kickoffLabel(iso: string | null, opts: Intl.DateTimeFormatOptions = {}) {
  if (!iso) return "TBC";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
    ...opts,
  }).format(new Date(iso));
}

export function dayLabel(iso: string | null) {
  if (!iso) return "TBC";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" }).format(
    new Date(iso),
  );
}

export const AXIS_LABEL: Record<string, string> = {
  npxg: "npxG",
  xa: "xA",
  np_shots: "Shots",
  box_touches: "Box touches",
  chances_created: "Key passes",
  defcon: "Def. actions",
  saves: "Saves",
  goals_prevented: "Goals prevented",
  cs: "Clean sheets",
  points: "Points",
};
