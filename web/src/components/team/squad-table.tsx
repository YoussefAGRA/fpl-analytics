"use client";

import { useSort } from "@/components/sort";

import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { useState } from "react";
import { FDR_BG, Section } from "@/components/bits";
import type { Clubs } from "@/components/team/dashboard";
import { flags, POSITIONS, replacements, type Fixtures, type Lite, type Pos, type Swap } from "@/components/team/squad";
import { cn } from "@/lib/utils";

const POS_SHORT: Record<Pos, string> = { GKP: "GK", DEF: "DEF", MID: "MID", FWD: "FWD" };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`;
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function SquadTable({
  squad,
  pool,
  gws,
  fixtures,
  clubs,
  clubLimit,
  money,
  sell,
  swaps,
  byId,
  compare,
  onCompare,
  onSwap,
  onRemoveSwap,
  onReset,
  totals,
}: {
  squad: Lite[];
  pool: Lite[];
  gws: number[];
  fixtures: Fixtures;
  clubs: Clubs;
  clubLimit: number;
  money: number;
  sell: Record<string, number>;
  swaps: Swap[];
  byId: Map<number, Lite>;
  compare: number[];
  onCompare: (id: number) => void;
  onSwap: (s: Swap) => void;
  onRemoveSwap: (k: number) => void;
  onReset: () => void;
  totals: { base: number; now: number; hits: number; ft: number };
}) {
  const [pos, setPos] = useState<Pos | "all">("all");
  const [warned, setWarned] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  const sort = useSort<"name" | "total" | number>();
  const filtered = squad
    .map((p) => ({ p, flags: flags(p, gws, fixtures), total: sum(p.xp) }))
    .filter((r) => (pos === "all" || r.p.pos === pos) && (!warned || r.flags.some((f) => f.tone === "bad")))
    .sort((a, b) => POSITIONS.indexOf(a.p.pos) - POSITIONS.indexOf(b.p.pos) || b.total - a.total);
  const rows = sort.order(filtered, (row,key) => key === "name" ? row.p.name : key === "total" ? row.total : row.p.xp[key] ?? 0);
  const fresh = new Set(swaps.map((s) => s.in));

  const out = picking != null ? squad.find((p) => p.id === picking) : undefined;
  // a player bought in a what-if swap sells at his price; the others at FPL's selling price
  const sellPrice = (p: Lite) => (swaps.some((x) => x.in === p.id) ? p.price : (sell[String(p.id)] ?? p.price));
  const spend = out ? money + sellPrice(out) : 0;
  const market = useSort<"name" | "price" | "total">("total");
  const candidates = out
    ? market.order(replacements(out, squad, pool, spend, clubLimit)
        .filter((p) => !query.trim() || plain(p.name).includes(plain(query.trim()))),
        (p,key) => key === "total" ? sum(p.xp) : p[key])
        .slice(0, 10)
    : [];

  const clubCount = new Map<number, number>();
  for (const p of squad) clubCount.set(p.team, (clubCount.get(p.team) ?? 0) + 1);
  const crowded = [...clubCount].filter(([, n]) => n > clubLimit).map(([c]) => clubs[c]?.short ?? c);

  function openPicker(id: number) {
    setPicking(id);
    setQuery("");
    requestAnimationFrame(() => document.getElementById("swap-picker")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  const fxLabel = (p: Lite, g: number) => {
    const list = fixtures[p.team]?.[g];
    if (!list) return null;
    if (!list.length) return { text: "no match", rating: 0, title: "No match this gameweek" };
    const rating = Math.round(sum(list.map((f) => (p.pos === "MID" || p.pos === "FWD" ? f.att : f.def))) / list.length);
    return {
      text: list.map((f) => `${clubs[f.opp]?.short ?? "?"} ${f.home ? "H" : "A"}`).join(", "),
      rating,
      title: `${list.map((f) => `${clubs[f.opp]?.name ?? "?"} (${f.home ? "home" : "away"})`).join(" and ")}: difficulty ${rating} of 5`,
    };
  };

  return (
    <Section
      title={`Your squad over ${gws.length} gameweeks`}
      sub="Projected points each gameweek, with the opponent underneath (the bar's colour is the difficulty, green easy to red hard) and anything to watch. Swap a player to see what a transfer would change; nothing is sent to FPL."
      className="mt-12 lg:mt-16"
      id="squad"
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Position" className="seg">
          {(["all", ...POSITIONS] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={pos === v}
              onClick={() => setPos(v)}
              className="text-sm"
            >
              {v === "all" ? "All" : POS_SHORT[v]}
            </button>
          ))}
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base text-chalk-2">
          <input type="checkbox" checked={warned} onChange={(e) => setWarned(e.target.checked)} className="size-4 accent-chalk" />
          Only players with a warning
        </label>
      </div>

      <div className="scroll-x relative rounded-lg bg-stand">
        <table className="w-full min-w-[42rem] text-sm">
          <thead className="text-xs text-chalk-3">
            <tr className="border-b border-line">
              {sort.header("name","Player",{ ascending: true, className: "sticky left-0 z-10 bg-stand px-3 text-left font-normal" })}
              {gws.map((g,i) => sort.header(i,"GW"+g,{ className: "px-2 text-right font-normal" }))}
              {sort.header("total","Total",{ className: "px-2 text-right font-normal" })}
              <th className="px-3 py-2 text-right font-normal">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, flags: fl, total }) => (
              <tr key={p.id} className={cn("border-b border-line align-top last:border-0", picking === p.id && "bg-stand-2")}>
                <th scope="row" className="sticky left-0 z-10 max-w-[13rem] bg-stand px-3 py-2 text-left font-normal">
                  <Link href={`/players/${p.id}`} className="group flex min-h-11 flex-col justify-center">
                    <span className="block truncate text-base text-chalk group-hover:underline">{p.name}</span>
                    <span className="block text-xs text-chalk-3">
                      {clubs[p.team]?.short} · {POS_SHORT[p.pos]} · £{p.price.toFixed(1)}m
                      {fresh.has(p.id) && <span className="ml-2 rounded-sm bg-signal px-1 text-xs font-bold text-night">In</span>}
                    </span>
                  </Link>
                  {fl.length > 0 && (
                    <ul className="mt-1 space-y-1">
                      {fl.map((f) => (
                        <li
                          key={f.label}
                          title={f.detail}
                          className="flex items-center gap-2 text-xs text-chalk-2"
                        >
                          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", f.tone === "good" ? "bg-signal" : "bg-flare")} />
                          <span className="sr-only">{f.tone === "good" ? "Good: " : "Warning: "}</span>
                          {f.label}
                        </li>
                      ))}
                    </ul>
                  )}
                </th>
                {gws.map((g, w) => {
                  const fx = fxLabel(p, g);
                  return (
                    <td key={g} className="px-2 py-2 text-right">
                      <span className="tab block text-chalk">{(p.xp[w] ?? 0).toFixed(1)}</span>
                      {fx && (
                        <span className="mt-1 inline-block max-w-[5.5rem] truncate border-b-2 text-xs text-chalk-3" style={{ borderColor: fx.rating ? FDR_BG[fx.rating] : "transparent" }} title={fx.title}>
                          {fx.text}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="tab px-2 py-2 text-right font-semibold text-chalk">{total.toFixed(1)}</td>
                <td className="px-2 py-2">
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => (picking === p.id ? setPicking(null) : openPicker(p.id))}
                      aria-expanded={picking === p.id}
                      aria-controls="swap-picker"
                      className="btn-2 px-3.5 text-sm"
                    >
                      Swap
                    </button>
                    <button
                      type="button"
                      onClick={() => onCompare(p.id)}
                      aria-pressed={compare.includes(p.id)}
                      className={cn(
                        "btn-2 px-3.5 text-sm",
                        compare.includes(p.id) && "bg-chalk text-night hover:bg-chalk",
                      )}
                    >
                      Compare
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={gws.length + 3} className="px-3 py-6 text-center text-chalk-3">
                  No player here has a warning.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {out && (
        <div id="swap-picker" className="mt-3 rounded-lg bg-stand p-4 ring-1 ring-chalk-3/50 lg:p-6 animate-in fade-in-0 slide-in-from-top-1 duration-200 ease-swift">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold text-chalk">Replace {out.name}</h3>
            <button type="button" onClick={() => setPicking(null)} className="min-h-11 px-2 text-sm text-chalk-2 hover:text-chalk">
              Cancel
            </button>
          </div>
          <p className="mt-1 text-sm text-chalk-2">
            Up to £{spend.toFixed(1)}m to spend: the bank plus his selling price. Same position, at most {clubLimit} players a club. Projections cover {gws.length} gameweeks.
          </p>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a name"
            aria-label="Search a replacement by name"
            className="mt-3 min-h-11 w-full rounded-md bg-stand-2 px-4 text-chalk placeholder:text-chalk-3 sm:max-w-xs"
          />
          <div role="group" aria-label="Sort replacements" className="flex max-w-xs text-sm text-chalk-2">
            {market.button("name","Player",{ ascending: true })}
            {market.button("price","Price",{ ascending: true })}
            {market.button("total","Total xPts")}
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {candidates.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSwap({ out: out.id, in: c.id });
                    setPicking(null);
                  }}
                  className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md bg-stand-2 px-4 py-2 text-left hover:bg-white/20"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-base text-chalk">{c.name}</span>
                    <span className="block text-xs text-chalk-3">
                      {clubs[c.team]?.short} · £{c.price.toFixed(1)}m{c.status !== "a" ? ` · ${c.status === "d" ? `doubtful ${c.chance ?? 0}%` : "unavailable"}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="tab block text-base text-chalk">{sum(c.xp).toFixed(1)}</span>
                    <span className={cn("tab block text-xs", sum(c.xp) - sum(out.xp) > 0 ? "text-signal" : "text-chalk-3")}>{signed(sum(c.xp) - sum(out.xp))}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {candidates.length === 0 && <p className="mt-3 text-base text-chalk-3">No affordable player matches.</p>}
        </div>
      )}

      {swaps.length > 0 && (
        <div className="mt-3 rounded-lg bg-stand p-4 animate-in fade-in-0 slide-in-from-top-1 duration-200 ease-swift" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold text-chalk">What if</h3>
            <button type="button" onClick={onReset} className="min-h-11 px-2 text-sm text-chalk-2 hover:text-chalk">
              Undo all
            </button>
          </div>
          <ul className="mt-2 flex flex-wrap gap-2">
            {swaps.map((s, k) => (
              <li key={`${s.out}-${s.in}-${k}`}>
                <button
                  type="button"
                  onClick={() => onRemoveSwap(k)}
                  className="btn-2"
                >
                  <span className="sr-only">Undo: </span>
                  <span className="line-through decoration-flare decoration-2">{byId.get(s.out)?.name}</span>
                  <ArrowRight className="size-4 text-chalk-3" aria-hidden />
                  <span className="sr-only"> out, </span>
                  <span className="text-signal">{byId.get(s.in)?.name}</span>
                  <span className="sr-only"> in</span>
                  <X className="size-4 text-chalk-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-base sm:grid-cols-4">
            <div>
              <dt className="text-xs text-chalk-3">Your squad, GW{gws[0]}–{gws.at(-1)}</dt>
              <dd className="tab text-chalk">{totals.base.toFixed(1)}</dd>
            </div>
            <div>
              <dt className="text-xs text-chalk-3">With these swaps</dt>
              <dd className="tab text-chalk">
                {totals.now.toFixed(1)} <span className={totals.now - totals.base > 0 ? "text-signal" : "text-chalk-3"}>({signed(totals.now - totals.base)})</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-chalk-3">
                Hits ({swaps.length} transfer{swaps.length > 1 ? "s" : ""}, {totals.ft} free)
              </dt>
              <dd className="tab text-chalk">{totals.hits ? `−${totals.hits}` : "none"}</dd>
            </div>
            <div>
              <dt className="text-xs text-chalk-3">Net gain</dt>
              <dd className={cn("num text-xl", totals.now - totals.base - totals.hits > 0 ? "text-signal" : "text-flare")}>{signed(totals.now - totals.base - totals.hits)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-chalk-3">
            Totals pick the best lineup and captain each week, without further transfers. Left in the bank: £{money.toFixed(1)}m.
          </p>
          {money < 0 && <p className="mt-1 text-base text-flare">Over budget by £{(-money).toFixed(1)}m: FPL would not allow these swaps together.</p>}
          {crowded.length > 0 && (
            <p className="mt-1 text-base text-flare">
              More than {clubLimit} players from {crowded.join(", ")}: FPL would not allow these swaps together.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
