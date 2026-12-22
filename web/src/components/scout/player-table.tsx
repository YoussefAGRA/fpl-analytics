"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { ArrowDown, Search, TrendingDown, TrendingUp } from "lucide-react";
import { Choice, FitToggle, PriceSelect } from "@/components/scout/filters";
import { cn } from "@/lib/utils";

export type ScoutRow = {
  id: number;
  name: string;
  team: string;
  kit: string;
  pos: "GKP" | "DEF" | "MID" | "FWD";
  price: number;
  own: number;
  next: number;
  six: number;
  form: number;
  pts: number;
  ppm: number;
  avail: boolean;
  doubt: string | null;
  flag: "undervalued" | "overvalued" | null;
};

type Key = "next" | "six" | "ppm" | "form" | "pts" | "own" | "price";
const COLS: { key: Key; label: string; short: string; digits: number }[] = [
  { key: "next", label: "Projected next GW", short: "Next", digits: 1 },
  { key: "six", label: "Projected next 6 GWs", short: "Next 6", digits: 1 },
  { key: "ppm", label: "Next 6 per £1m", short: "Per £m", digits: 2 },
  { key: "form", label: "FPL form", short: "Form", digits: 1 },
  { key: "pts", label: "Season points", short: "Pts", digits: 0 },
  { key: "own", label: "Selected by", short: "Owned", digits: 1 },
  { key: "price", label: "Price", short: "Price", digits: 1 },
];
type PosFilter = "All" | ScoutRow["pos"];
const POS = (["All", "GKP", "DEF", "MID", "FWD"] as PosFilter[]).map((p) => ({ value: p, label: p }));

export function PlayerTable({ rows, horizon }: { rows: ScoutRow[]; horizon: number[] }) {
  const [pos, setPos] = useState<PosFilter>("All");
  const [max, setMax] = useState(Infinity);
  const [q, setQ] = useState("");
  const [onlyFit, setOnlyFit] = useState(true);
  const [sort, setSort] = useState<Key>("six");
  const [limit, setLimit] = useState(40);
  const query = useDeferredValue(q.trim().toLowerCase());

  const list = useMemo(() => {
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const nq = norm(query);
    return rows
      .filter((r) => (pos === "All" || r.pos === pos) && r.price <= max && (!onlyFit || r.avail) && (!nq || norm(r.name).includes(nq) || r.team.toLowerCase() === nq))
      .toSorted((a, b) => (sort === "price" ? b.price - a.price : b[sort] - a[sort]));
  }, [rows, pos, max, onlyFit, sort, query]);

  const shown = list.slice(0, limit);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Choice label="Position" options={POS} value={pos} onChange={setPos} />
        <PriceSelect value={max} onChange={setMax} />
        <label className="flex min-h-11 flex-1 items-center gap-2 rounded-md bg-stand px-3 text-[0.85rem] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-armband sm:max-w-64">
          <Search className="size-4 shrink-0 text-chalk-3" aria-hidden />
          <span className="sr-only">Search players</span>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(40);
            }}
            placeholder="Player or club (ARS)"
            className="min-h-11 w-full bg-transparent text-chalk placeholder:text-chalk-3 focus:outline-none"
          />
        </label>
        <FitToggle checked={onlyFit} onChange={setOnlyFit} />
      </div>

      <div className="scroll-x rounded-lg bg-stand">
        <table className="w-full min-w-[46rem] text-[0.85rem]">
          <caption className="sr-only">
            Players sorted by {COLS.find((c) => c.key === sort)?.label}, gameweeks {horizon[0]} to {horizon.at(-1)}
          </caption>
          <thead>
            <tr className="border-b border-line text-micro text-chalk-3">
              <th className="sticky left-0 z-10 bg-stand py-2 pl-4 text-left font-normal">Player</th>
              {COLS.map((c) => (
                <th key={c.key} className="px-1 text-right font-normal" aria-sort={sort === c.key ? "descending" : "none"}>
                  <button
                    onClick={() => setSort(c.key)}
                    title={c.label}
                    className={cn("inline-flex min-h-11 min-w-11 items-center justify-end gap-1 px-1", sort === c.key ? "font-semibold text-chalk" : "hover:text-chalk")}
                  >
                    {c.short}
                    {sort === c.key && <ArrowDown className="size-4" aria-hidden />}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tab">
            {shown.map((r) => (
              <tr key={r.id} className="group border-b border-line last:border-0">
                <td className="sticky left-0 z-10 bg-stand py-0 group-hover:bg-stand-2">
                  <Link href={`/players/${r.id}`} className="kit flex min-h-12 flex-col justify-center pr-3 pl-4" style={{ "--kit": r.kit } as React.CSSProperties}>
                    <span className="flex items-center gap-2 font-medium text-chalk">
                      {r.name}
                      {r.flag === "undervalued" && <TrendingUp className="size-4 shrink-0 text-signal" aria-label="Due a turn" />}
                      {r.flag === "overvalued" && <TrendingDown className="size-4 shrink-0 text-flare" aria-label="Running hot" />}
                    </span>
                    <span className="text-micro text-chalk-3">
                      {r.team} {r.pos}
                      {r.doubt && <span className="ml-1 font-semibold text-chalk">{r.doubt}</span>}
                    </span>
                  </Link>
                </td>
                {COLS.map((c) => (
                  <td key={c.key} className={cn("px-2 text-right group-hover:bg-stand-2", sort === c.key ? "text-chalk" : "text-chalk-2")}>
                    {c.key === "price" ? `£${r.price.toFixed(1)}m` : c.key === "own" ? `${r.own.toFixed(1)}%` : r[c.key].toFixed(c.digits)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="px-4 py-8 text-center text-chalk-3">No player matches these filters.</p>}
      </div>
      <div className="mt-2 flex items-center justify-between text-[0.8rem] text-chalk-3">
        <span>
          Showing {shown.length} of {list.length}
        </span>
        {list.length > limit && (
          <button onClick={() => setLimit((l) => l + 40)} className="min-h-11 rounded-md border border-line px-4 text-chalk hover:bg-stand-2">
            Show more
          </button>
        )}
      </div>
    </div>
  );
}
