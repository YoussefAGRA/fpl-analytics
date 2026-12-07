import { signed } from "@/lib/format";
import type { Components } from "@/lib/types";

const LABEL: Record<keyof Components, string> = {
  appearance: "Minutes played",
  goals: "Goals",
  assists: "Assists",
  clean_sheet: "Clean sheet",
  conceded: "Goals conceded",
  saves: "Saves",
  defcon: "Defensive contributions",
  bonus: "Bonus",
  cards: "Cards",
};

/** Where the expected points come from: one row per scoring source, positive in chalk, negative in flare. */
export function Breakdown({ comp, multiplier = 1 }: { comp: Components; multiplier?: number }) {
  const rows = (Object.keys(LABEL) as (keyof Components)[])
    .map((k) => ({ k, v: (comp[k] ?? 0) * multiplier }))
    .filter((r) => Math.abs(r.v) >= 0.01)
    .sort((a, b) => b.v - a.v);
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 0.5);
  return (
    <ul className="space-y-1.5">
      {rows.map(({ k, v }) => (
        <li key={k} className="grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-2 text-[0.82rem]">
          <span className="truncate text-chalk-2">{LABEL[k]}</span>
          <span className="relative h-2 rounded-full bg-stand-2">
            <span
              className={v >= 0 ? "absolute inset-y-0 left-0 rounded-full bg-chalk-2" : "absolute inset-y-0 left-0 rounded-full bg-flare"}
              style={{ width: `${(Math.abs(v) / max) * 100}%` }}
            />
          </span>
          <span className="tab text-right text-chalk">{signed(v, 2)}</span>
        </li>
      ))}
    </ul>
  );
}
