"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useSize } from "@/components/charts/use-size";

export type ScatterPoint = { id: number; name: string; team: string; x: number; y: number; flag: string | null };

const M = { l: 40, r: 12, t: 28, b: 40 };
const COLOR: Record<string, string> = { undervalued: "#27e0be", overvalued: "#ff4f5e" };

/**
 * Expected against actual goal involvements per 90 over the last 10 matches.
 * Below the diagonal: getting the chances, not the returns (yet). Above: returns beyond the chances.
 */
export function ValueScatter({ points }: { points: ScatterPoint[] }) {
  const router = useRouter();
  const [box, { w: W, h: H }] = useSize({ w: 560, h: 360 });
  const [hover, setHover] = useState<ScatterPoint | null>(null);
  const max = Math.min(2, Math.max(0.6, ...points.map((p) => Math.max(p.x, p.y))) * 1.05);
  const sx = (v: number) => M.l + (Math.min(v, max) / max) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - (Math.min(v, max) / max) * (H - M.t - M.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].filter((t) => t <= max);
  // the diagonal's label sits below the line all along its 128 px
  const under = max * (1 - 128 / (W - M.l - M.r));
  // flagged players drawn last so they sit on top
  const order = points.toSorted((a, b) => Number(!!a.flag) - Number(!!b.flag));
  return (
    <figure className="min-w-0">
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-chalk-2">
        <li className="flex items-center gap-2">
          <TrendingUp className="size-4 shrink-0 text-signal" aria-hidden />
          Due a turn
        </li>
        <li className="flex items-center gap-2">
          <TrendingDown className="size-4 shrink-0 text-flare" aria-hidden />
          Running hot
        </li>
        <li className="flex items-center gap-2">
          <span className="inline-block size-2 rounded-full bg-chalk-3/60" aria-hidden />
          Other regulars
        </li>
      </ul>
      <div ref={box} className="relative h-[300px] sm:h-[360px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="block size-full" role="img" aria-label="Expected against actual goal involvements per 90, last 10 matches">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} stroke="rgb(241 243 234 / 0.07)" />
              <text x={M.l - 6} y={sy(t)} textAnchor="end" dominantBaseline="middle" fill="#94a1b3" fontSize={12}>
                {t.toFixed(2)}
              </text>
              <text x={sx(t)} y={H - M.b + 16} textAnchor="middle" fill="#94a1b3" fontSize={12}>
                {t.toFixed(2)}
              </text>
            </g>
          ))}
          <line x1={sx(0)} y1={sy(0)} x2={sx(max)} y2={sy(max)} stroke="rgb(241 243 234 / 0.35)" strokeDasharray="4 4" />
          <text x={W - M.r} y={sy(under) + 14} textAnchor="end" fill="#b4bfcc" fontSize={12}>
            returns match chances
          </text>
          <text x={W - M.r} y={H - 4} textAnchor="end" fill="#94a1b3" fontSize={12}>
            Expected goals + assists per 90
          </text>
          <text x={0} y={12} fill="#94a1b3" fontSize={12}>
            Actual goals + assists per 90
          </text>
          {order.map((p) => {
            const c = p.flag ? COLOR[p.flag] : "#94a1b3";
            return (
              <circle
                key={p.id}
                cx={sx(p.x)}
                cy={sy(p.y)}
                r={p.flag ? 5 : 3.5}
                fill={c}
                fillOpacity={p.flag ? 1 : 0.45}
                stroke="#13233a"
                strokeWidth={p.flag ? 2 : 1}
                className="cursor-pointer"
                onPointerEnter={() => setHover(p)}
                onPointerLeave={() => setHover(null)}
                onClick={() => router.push(`/players/${p.id}`)}
              >
                <title>{`${p.name} (${p.team}): ${p.x.toFixed(2)} expected, ${p.y.toFixed(2)} actual per 90`}</title>
              </circle>
            );
          })}
        </svg>
        {hover && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-md border border-line bg-night px-3 py-2 text-xs whitespace-nowrap text-chalk shadow-lg"
            style={{ left: `clamp(5.5rem, ${sx(hover.x)}px, calc(100% - 5.5rem))`, top: sy(hover.y) }}
          >
            <div className="font-semibold">
              {hover.name} <span className="font-normal text-chalk-3">{hover.team}</span>
            </div>
            <div className="tab text-chalk-2">
              {hover.x.toFixed(2)} expected, {hover.y.toFixed(2)} actual
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}
