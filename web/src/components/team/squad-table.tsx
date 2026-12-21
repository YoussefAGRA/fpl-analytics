"use client";

import Link from "next/link";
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

  const rows = squad
    .map((p) => ({ p, flags: flags(p, gws, fixtures), total: sum(p.xp) }))
    .filter((r) => (pos === "all" || r.p.pos === pos) && (!warned || r.flags.some((f) => f.tone === "bad")))
    .sort((a, b) => POSITIONS.indexOf(a.p.pos) - POSITIONS.indexOf(b.p.pos) || b.total - a.total);
  const fresh = new Set(swaps.map((s) => s.in));

  const out = picking != null ? squad.find((p) => p.id === picking) : undefined;
  // a player bought in a what-if swap sells at his price; the others at FPL's selling price
  const sellPrice = (p: Lite) => (swaps.some((x) => x.in === p.id) ? p.price : (sell[String(p.id)] ?? p.price));
  const spend = out ? money + sellPrice(out) : 0;
  const candidates = out
    ? replacements(out, squad, pool, spend, clubLimit)
        .filter((p) => !query.trim() || plain(p.name).includes(plain(query.trim())))
        .sort((a, b) => sum(b.xp) - sum(a.xp))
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
      className="mt-10"
      id="squad"
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Position" className="flex rounded-md bg-stand-2 p-1">
          {(["all", ...POSITIONS] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={pos === v}
              onClick={() => setPos(v)}
              className={cn("min-h-11 min-w-11 rounded px-2.5 text-[0.82rem]", pos === v ? "bg-armband font-semibold text-night" : "text-chalk-2 hover:text-chalk")}
            >
              {v === "all" ? "All" : POS_SHORT[v]}
            </button>
          ))}
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.85rem] text-chalk-2">
          <input type="checkbox" checked={warned} onChange={(e) => setWarned(e.target.checked)} className="size-4 accent-armband" />
          Only players with a warning
        </label>
      </div>

      <div className="scroll-x relative rounded-lg bg-stand">
        <table className="w-full min-w-[42rem] text-[0.84rem]">
          <thead className="text-micro text-chalk-3">
            <tr className="border-b border-line">
              <th className="sticky left-0 z-10 bg-stand px-3 py-2 text-left font-normal">Player</th>
              {gws.map((g) => (
                <th key={g} className="px-1.5 py-2 text-right font-normal">
                  GW{g}
                </th>
              ))}
              <th className="px-2 py-2 text-right font-normal">Total</th>
              <th className="px-3 py-2 text-right font-normal">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, flags: fl, total }) => (
              <tr key={p.id} className={cn("border-b border-line align-top last:border-0", picking === p.id && "bg-armband/5")}>
                <th scope="row" className="sticky left-0 z-10 max-w-[13rem] bg-stand px-3 py-2 text-left font-normal">
                  <Link href={`/players/${p.id}`} className="group flex min-h-11 flex-col justify-center">
                    <span className="block truncate text-[0.9rem] text-chalk group-hover:underline">{p.name}</span>
                    <span className="block text-micro text-chalk-3">
                      {clubs[p.team]?.short} · {POS_SHORT[p.pos]} · £{p.price.toFixed(1)}m
                      {fresh.has(p.id) && <span className="ml-1.5 rounded-sm bg-signal px-1 text-[0.6rem] font-bold text-night">IN</span>}
                    </span>
                  </Link>
                  {fl.length > 0 && (
                    <ul className="mt-1 flex flex-wrap gap-1">
                      {fl.map((f) => (
                        <li
                          key={f.label}
                          title={f.detail}
                          className={cn(
                            "rounded-full border px-1.5 text-[0.68rem] leading-5 text-chalk",
                            f.tone === "good" ? "border-signal/40 bg-signal/10" : "border-flare/40 bg-flare/10",
                          )}
                        >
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
                    <td key={g} className="px-1.5 py-2 text-right">
                      <span className="tab block text-chalk">{(p.xp[w] ?? 0).toFixed(1)}</span>
                      {fx && (
                        <span className="mt-0.5 inline-block max-w-[5.5rem] truncate border-b-2 text-[0.68rem] text-chalk-3" style={{ borderColor: fx.rating ? FDR_BG[fx.rating] : "transparent" }} title={fx.title}>
                          {fx.text}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="tab px-2 py-2 text-right font-semibold text-chalk">{total.toFixed(1)}</td>
                <td className="px-2 py-1.5">
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => (picking === p.id ? setPicking(null) : openPicker(p.id))}
                      aria-expanded={picking === p.id}
                      aria-controls="swap-picker"
                      className="min-h-11 rounded-md border border-line px-2 text-[0.78rem] text-chalk-2 hover:border-armband hover:text-chalk"
                    >
                      Swap
                    </button>
                    <button
                      type="button"
                      onClick={() => onCompare(p.id)}
                      aria-pressed={compare.includes(p.id)}
                      className={cn(
                        "min-h-11 rounded-md border px-2 text-[0.78rem]",
                        compare.includes(p.id) ? "border-armband bg-armband/15 text-chalk" : "border-line text-chalk-2 hover:text-chalk",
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
        <div id="swap-picker" className="mt-3 rounded-lg border border-armband/40 bg-stand p-4 animate-in fade-in-0 slide-in-from-top-1 duration-200">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[0.95rem] text-chalk">Replace {out.name}</h3>
            <button type="button" onClick={() => setPicking(null)} className="min-h-11 px-2 text-[0.82rem] text-chalk-2 hover:text-chalk">
              Cancel
            </button>
          </div>
          <p className="mt-0.5 text-[0.8rem] text-chalk-2">
            Up to £{spend.toFixed(1)}m to spend: the bank plus his selling price. Same position, at most {clubLimit} players a club. Best projected over {gws.length}{" "}
            gameweeks first.
          </p>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a name"
            aria-label="Search a replacement by name"
            className="mt-3 min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none sm:max-w-xs"
          />
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {candidates.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSwap({ out: out.id, in: c.id });
                    setPicking(null);
                  }}
                  className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md border border-line px-3 py-1.5 text-left hover:border-armband"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[0.88rem] text-chalk">{c.name}</span>
                    <span className="block text-micro text-chalk-3">
                      {clubs[c.team]?.short} · £{c.price.toFixed(1)}m{c.status !== "a" ? ` · ${c.status === "d" ? `doubtful ${c.chance ?? 0}%` : "unavailable"}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="tab block text-[0.88rem] text-chalk">{sum(c.xp).toFixed(1)}</span>
                    <span className={cn("tab block text-micro", sum(c.xp) - sum(out.xp) > 0 ? "text-signal" : "text-chalk-3")}>{signed(sum(c.xp) - sum(out.xp))}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {candidates.length === 0 && <p className="mt-3 text-[0.85rem] text-chalk-3">No affordable player matches.</p>}
        </div>
      )}

      {swaps.length > 0 && (
        <div className="mt-3 rounded-lg bg-stand p-4 animate-in fade-in-0 slide-in-from-top-1 duration-200" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[0.95rem] text-chalk">What if</h3>
            <button type="button" onClick={onReset} className="min-h-11 px-2 text-[0.82rem] text-chalk-2 hover:text-chalk">
              Undo all
            </button>
          </div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {swaps.map((s, k) => (
              <li key={`${s.out}-${s.in}-${k}`}>
                <button
                  type="button"
                  onClick={() => onRemoveSwap(k)}
                  className="flex min-h-11 items-center gap-1.5 rounded-md border border-line px-2.5 text-[0.82rem] text-chalk-2 hover:text-chalk"
                >
                  <span className="sr-only">Undo: </span>
                  <span className="text-flare">{byId.get(s.out)?.name}</span>
                  <span aria-hidden>→</span>
                  <span className="sr-only"> out, </span>
                  <span className="text-signal">{byId.get(s.in)?.name}</span>
                  <span className="sr-only"> in</span>
                  <span aria-hidden className="text-chalk-3">×</span>
                </button>
              </li>
            ))}
          </ul>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[0.85rem] sm:grid-cols-4">
            <div>
              <dt className="text-micro text-chalk-3">Your squad, GW{gws[0]}–{gws.at(-1)}</dt>
              <dd className="tab text-chalk">{totals.base.toFixed(1)}</dd>
            </div>
            <div>
              <dt className="text-micro text-chalk-3">With these swaps</dt>
              <dd className="tab text-chalk">
                {totals.now.toFixed(1)} <span className={totals.now - totals.base > 0 ? "text-signal" : "text-chalk-3"}>({signed(totals.now - totals.base)})</span>
              </dd>
            </div>
            <div>
              <dt className="text-micro text-chalk-3">
                Hits ({swaps.length} transfer{swaps.length > 1 ? "s" : ""}, {totals.ft} free)
              </dt>
              <dd className="tab text-chalk">{totals.hits ? `−${totals.hits}` : "none"}</dd>
            </div>
            <div>
              <dt className="text-micro text-chalk-3">Net gain</dt>
              <dd className={cn("num text-[1.4rem]", totals.now - totals.base - totals.hits > 0 ? "text-signal" : "text-flare")}>{signed(totals.now - totals.base - totals.hits)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-micro text-chalk-3">
            Totals pick the best lineup and captain each week, without further transfers. Left in the bank: £{money.toFixed(1)}m.
          </p>
          {money < 0 && <p className="mt-1 text-[0.85rem] text-flare">Over budget by £{(-money).toFixed(1)}m: FPL would not allow these swaps together.</p>}
          {crowded.length > 0 && (
            <p className="mt-1 text-[0.85rem] text-flare">
              More than {clubLimit} players from {crowded.join(", ")}: FPL would not allow these swaps together.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
