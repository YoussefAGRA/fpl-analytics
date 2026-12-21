"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyNote, Section } from "@/components/bits";
import type { Clubs } from "@/components/team/dashboard";
import type { Fixtures, Lite } from "@/components/team/squad";
import { pct } from "@/lib/format";
import { cn } from "@/lib/utils";

const POS: Record<string, string> = { GKP: "Goalkeeper", DEF: "Defender", MID: "Midfielder", FWD: "Forward" };
const STATUS: Record<string, string> = { a: "Available", i: "Injured", d: "Doubtful", s: "Suspended", u: "Unavailable", n: "Not available" };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

type Row = { label: string; values: (number | null)[]; show: (v: number | null) => string; best?: boolean };

export function Compare({
  ids,
  pool,
  byId,
  gws,
  fixtures,
  clubs,
  onToggle,
  onClear,
}: {
  ids: number[];
  pool: Lite[];
  byId: Map<number, Lite>;
  gws: number[];
  fixtures: Fixtures;
  clubs: Clubs;
  onToggle: (id: number) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const chosen = ids.map((i) => byId.get(i)).filter((p): p is Lite => p != null);
  const q = plain(query.trim());
  const matches = q.length >= 2 ? pool.filter((p) => !ids.includes(p.id) && plain(p.name).includes(q)).sort((a, b) => sum(b.xp) - sum(a.xp)).slice(0, 8) : [];

  const opp = (p: Lite, g: number) => {
    const list = fixtures[p.team]?.[g];
    if (!list) return "";
    return list.length ? list.map((f) => `${clubs[f.opp]?.short ?? "?"} ${f.home ? "H" : "A"}`).join(", ") : "no match";
  };
  const one = (v: number | null) => (v == null ? "–" : v.toFixed(1));
  const rows: Row[] = [
    { label: "Price", values: chosen.map((p) => p.price), show: (v) => (v == null ? "–" : `£${v.toFixed(1)}m`) },
    { label: "Selected by", values: chosen.map((p) => p.own), show: (v) => (v == null ? "–" : `${v.toFixed(1)}%`) },
    ...gws.map((g, w) => ({ label: `GW${g}`, values: chosen.map((p) => p.xp[w] ?? 0), show: one, best: true })),
    { label: `Total, GW${gws[0]}–${gws.at(-1)}`, values: chosen.map((p) => sum(p.xp)), show: one, best: true },
    { label: "Chance of starting", values: chosen.map((p) => p.start), show: (v) => (v == null ? "–" : pct(v)), best: true },
    { label: "Plays 60+ minutes", values: chosen.map((p) => p.p60), show: (v) => (v == null ? "–" : pct(v)), best: true },
    { label: "FPL form", values: chosen.map((p) => p.form), show: one },
    { label: "Points this season", values: chosen.map((p) => p.pts), show: (v) => (v == null ? "–" : String(v)) },
  ];

  return (
    <Section
      title="Compare players"
      sub="Up to three players side by side: tap Compare on a squad player above, or search for anyone. Amber marks the best figure of each projected row."
      className="mt-10"
      id="compare"
      action={
        chosen.length > 0 ? (
          <button type="button" onClick={onClear} className="min-h-11 px-2 text-[0.82rem] text-chalk-2 hover:text-chalk">
            Clear
          </button>
        ) : undefined
      }
    >
      <div className="relative sm:max-w-sm">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a player to add"
          aria-label="Search a player to compare"
          className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none"
        />
      </div>
      {matches.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  onToggle(p.id);
                  setQuery("");
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-md border border-line px-2.5 text-[0.82rem] text-chalk-2 hover:border-armband hover:text-chalk"
              >
                <span className="text-chalk">{p.name}</span>
                <span className="text-micro text-chalk-3">
                  {clubs[p.team]?.short} · £{p.price.toFixed(1)}m
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {ids.length >= 3 && matches.length > 0 && <p className="mt-1 text-micro text-chalk-3">Adding a fourth player replaces the first.</p>}

      {chosen.length === 0 ? (
        <div className="mt-3">
          <EmptyNote>No player chosen yet.</EmptyNote>
        </div>
      ) : (
        <div className="scroll-x relative mt-3 rounded-lg bg-stand animate-in fade-in-0 slide-in-from-top-1 duration-200">
          <table className="w-full min-w-[26rem] text-[0.84rem]">
            <thead>
              <tr className="border-b border-line">
                <th className="px-3 py-2 text-left text-micro font-normal text-chalk-3">
                  <span className="sr-only">Measure</span>
                </th>
                {chosen.map((p) => (
                  <th key={p.id} className="px-3 py-2 text-right align-bottom font-normal">
                    <Link href={`/players/${p.id}`} className="group flex min-h-11 flex-col justify-center">
                      <span className="block truncate text-[0.92rem] text-chalk group-hover:underline">{p.name}</span>
                      <span className="block text-micro text-chalk-3">
                        {clubs[p.team]?.short} · {POS[p.pos]}
                      </span>
                    </Link>
                    <button type="button" onClick={() => onToggle(p.id)} className="min-h-11 min-w-11 text-micro text-chalk-3 hover:text-chalk" aria-label={`Remove ${p.name}`}>
                      Remove
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const nums = r.values.filter((v): v is number => v != null);
                const top = r.best && chosen.length > 1 && nums.length ? Math.max(...nums) : null;
                const gw = gws.find((g) => r.label === `GW${g}`);
                return (
                  <tr key={r.label} className="border-b border-line last:border-0">
                    <th scope="row" className="px-3 py-1.5 text-left text-[0.8rem] font-normal text-chalk-2">
                      {r.label}
                    </th>
                    {r.values.map((v, i) => {
                      const best = top != null && v != null && Math.abs(v - top) < 1e-9;
                      return (
                        <td key={chosen[i].id} className={cn("tab px-3 py-1.5 text-right", best ? "font-semibold text-armband" : "text-chalk")}>
                          {r.show(v)}
                          {best && <span className="sr-only"> (best)</span>}
                          {gw != null && <span className="block text-[0.68rem] font-normal text-chalk-3">{opp(chosen[i], gw)}</span>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr>
                <th scope="row" className="px-3 py-1.5 text-left text-[0.8rem] font-normal text-chalk-2">
                  Status
                </th>
                {chosen.map((p) => (
                  <td key={p.id} className={cn("px-3 py-1.5 text-right text-[0.8rem]", p.status === "a" ? "text-chalk-2" : "text-flare")} title={p.news || undefined}>
                    {STATUS[p.status] ?? p.status}
                    {p.status === "d" && p.chance != null ? `, ${p.chance}%` : ""}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
