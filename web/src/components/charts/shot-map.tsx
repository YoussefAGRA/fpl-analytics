"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { ShotTuple } from "@/lib/types";

// Pitch in metres; attacking upwards. Shot x = share of pitch length (1 = goal line), y across (y < 0.5 = attacker's right).
const W = 68;
const HALF = 52.5;
const sx = (y: number) => (1 - y) * W;
const sy = (x: number) => (1 - x) * 105;

const OUTCOMES = [
  { key: 0, label: "Goal", fill: "#ffb81c", hollow: false },
  { key: 1, label: "Saved", fill: "#338ced", hollow: false },
  { key: 3, label: "Woodwork", fill: "#9887ef", hollow: false },
  { key: 2, label: "Blocked", fill: "#b4bfcc", hollow: true },
  { key: 4, label: "Missed", fill: "#94a1b3", hollow: true },
];
const STYLE = Object.fromEntries(OUTCOMES.map((o) => [o.key, o]));
const BODY = ["Right foot", "Left foot", "Header", "Other"];
const SIT = ["Open play", "Fast break", "Corner", "Set piece", "Direct free kick", "Penalty"];

function Pitch() {
  const line = { stroke: "rgb(241 243 234 / 0.35)", strokeWidth: 0.3, fill: "none" };
  const boxW = 40.32;
  const sixW = 18.32;
  return (
    <g>
      <rect x={0} y={0} width={W} height={HALF} fill="#0e3b2b" />
      {Array.from({ length: 5 }, (_, i) => (
        <rect key={i} x={0} y={i * 10.5 * 2} width={W} height={10.5} fill="#124633" />
      ))}
      <rect x={0} y={0} width={W} height={HALF} {...line} />
      <rect x={(W - boxW) / 2} y={0} width={boxW} height={16.5} {...line} />
      <rect x={(W - sixW) / 2} y={0} width={sixW} height={5.5} {...line} />
      <rect x={(W - 7.32) / 2} y={-1.6} width={7.32} height={1.6} {...line} />
      <circle cx={W / 2} cy={11} r={0.35} fill="rgb(241 243 234 / 0.5)" />
      {/* the D: arc of radius 9.15 around the spot, outside the box */}
      <path d={`M ${W / 2 - 7.31} 16.5 A 9.15 9.15 0 0 0 ${W / 2 + 7.31} 16.5`} {...line} />
      <path d={`M ${W / 2 - 9.15} ${HALF} A 9.15 9.15 0 0 1 ${W / 2 + 9.15} ${HALF}`} {...line} />
    </g>
  );
}

type Filter = "all" | "current" | "previous";

export function ShotMap({
  shots,
  seasons,
  showFilters = true,
  label,
  emptyText = "No shots recorded yet.",
}: {
  shots: ShotTuple[];
  seasons: { current: string; previous: string | null };
  showFilters?: boolean;
  label: string;
  emptyText?: string;
}) {
  const [season, setSeason] = useState<Filter>("current");
  const [noPens, setNoPens] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const hasPrev = shots.some((s) => s[6] === 1);
  const list = useMemo(
    () =>
      shots
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => (season === "all" ? true : season === "current" ? s[6] === 0 : s[6] === 1))
        .filter(({ s }) => !(noPens && s[5] === 5))
        // small chances first so big ones stay on top
        .sort((a, b) => a.s[2] - b.s[2]),
    [shots, season, noPens],
  );
  const goals = list.filter(({ s }) => s[3] === 0).length;
  const xg = list.reduce((a, { s }) => a + s[2], 0);
  const h = hover !== null ? shots[hover] : null;

  return (
    <figure className="min-w-0">
      {showFilters && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Shot filters">
          {(["current", "previous", "all"] as Filter[])
            .filter((f) => f !== "previous" || hasPrev)
            .filter((f) => f !== "all" || hasPrev)
            .map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSeason(f)}
                aria-pressed={season === f}
                className={cn(
                  "min-h-11 rounded-full border border-line px-3 text-[0.8rem] text-chalk-2",
                  season === f && "border-armband bg-armband/15 text-chalk",
                )}
              >
                {f === "current" ? seasons.current : f === "previous" ? seasons.previous : "Both seasons"}
              </button>
            ))}
          <label className="ml-auto inline-flex min-h-11 items-center gap-2 text-[0.8rem] text-chalk-2">
            <input type="checkbox" checked={noPens} onChange={(e) => setNoPens(e.target.checked)} className="size-4 accent-armband" />
            Hide penalties
          </label>
        </div>
      )}
      <div className="relative overflow-hidden rounded-md">
        <svg viewBox={`-1 -2.5 ${W + 2} ${HALF + 3.5}`} className="block w-full" role="img" aria-label={`${label}: ${list.length} shots, ${goals} goals, ${xg.toFixed(1)} xG`}>
          <Pitch />
          {list.map(({ s, i }, k) => {
            const st = STYLE[s[3]] ?? STYLE[4];
            const r = 0.55 + Math.sqrt(s[2]) * 2.2;
            return (
              <motion.circle
                key={i}
                cx={sx(s[1])}
                cy={sy(s[0])}
                r={r}
                initial={{ opacity: 0, cy: sy(s[0]) - 6 }}
                animate={{ opacity: 1, cy: sy(s[0]) }}
                transition={{ delay: Math.min(1.2, k * 0.008), duration: 0.35, ease: "easeOut" }}
                fill={st.hollow ? "transparent" : st.fill}
                stroke={st.hollow ? st.fill : "#0e3b2b"}
                strokeWidth={st.hollow ? 0.45 : 0.35}
                fillOpacity={st.hollow ? 0 : 0.92}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onClick={() => setHover(i)}
                className="cursor-pointer"
              />
            );
          })}
          {/* invisible larger hit target not needed: shots >= 0.7m radius, tap opens the detail line */}
        </svg>
        {list.length === 0 && (
          <p className="absolute inset-0 grid place-items-center text-[0.9rem] text-chalk-2">{emptyText}</p>
        )}
      </div>
      <figcaption className="mt-2 flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 text-micro text-chalk-2">
        {h ? (
          <span className="text-chalk" aria-live="polite">
            GW{h[7]} {SIT[h[5]]}, {BODY[h[4]].toLowerCase()}: {h[2].toFixed(2)} xG
            {h[8] != null && h[3] <= 1 ? `, ${h[8].toFixed(2)} xGOT` : ""}, {(STYLE[h[3]] ?? STYLE[4]).label.toLowerCase()}
          </span>
        ) : (
          <>
            {OUTCOMES.map((o) => (
              <span key={o.key} className="inline-flex items-center gap-1">
                <svg width="10" height="10" aria-hidden>
                  <circle cx="5" cy="5" r="4" fill={o.hollow ? "none" : o.fill} stroke={o.fill} strokeWidth={o.hollow ? 1.4 : 0} />
                </svg>
                {o.label}
              </span>
            ))}
            <span className="text-chalk-3">Size = xG</span>
          </>
        )}
      </figcaption>
    </figure>
  );
}
