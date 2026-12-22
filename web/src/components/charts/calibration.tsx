"use client";

import { useSize } from "@/components/charts/use-size";
import { pct } from "@/lib/format";

/**
 * Reliability chart: predicted probability (x) against how often it happened (y), one dot per bucket, area by sample size.
 * On the diagonal = well calibrated; above it = the event happened more often than predicted.
 */
export function Calibration({ rows, label, max = 0.6 }: { rows: { p: number; hit: number; n: number }[]; label: string; max?: number }) {
  const [box, { w: W, h: H }] = useSize({ w: 416, h: 338 });
  const M = { l: 40, r: 10, t: 10, b: 34 };
  const top = Math.max(max, ...rows.map((r) => Math.max(r.p, r.hit))) * 1.05;
  const sx = (v: number) => M.l + (v / top) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - (v / top) * (H - M.t - M.b);
  const nMax = Math.max(...rows.map((r) => r.n), 1);
  const ticks = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].filter((t) => t <= top);
  return (
    <div ref={box} className="aspect-[16/13] w-full max-w-[26rem]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block size-full" role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} stroke="rgb(255 255 255 / 0.07)" />
            <text x={M.l - 6} y={sy(t)} textAnchor="end" dominantBaseline="middle" fill="#a3a3ad" fontSize={12}>
              {Math.round(t * 100)}%
            </text>
            <text x={sx(t)} y={H - M.b + 15} textAnchor="middle" fill="#a3a3ad" fontSize={12}>
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        <line x1={sx(0)} y1={sy(0)} x2={sx(top)} y2={sy(top)} stroke="rgb(255 255 255 / 0.35)" strokeDasharray="4 4" />
        <text x={W - M.r} y={H - 3} textAnchor="end" fill="#a3a3ad" fontSize={12}>
          Predicted
        </text>
        <text x={M.l + 4} y={M.t} dominantBaseline="hanging" fill="#a3a3ad" fontSize={12}>
          Happened
        </text>
        <polyline points={rows.map((r) => `${sx(r.p)},${sy(r.hit)}`).join(" ")} fill="none" stroke="#ffffff" strokeWidth={2} strokeLinejoin="round" />
        {rows.map((r) => (
          <circle key={r.p} cx={sx(r.p)} cy={sy(r.hit)} r={4 + 6 * Math.sqrt(r.n / nMax)} fill="#ffffff" stroke="#141418" strokeWidth={2}>
            <title>{`Predicted ${pct(r.p, 1)}, happened ${pct(r.hit, 1)} (${r.n.toLocaleString("en-GB")} cases)`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}
