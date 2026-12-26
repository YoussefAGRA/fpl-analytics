"use client";

import { useState } from "react";

/**
 * Simulated points distribution for one gameweek. Columns 0..20 (0 includes negative scores, 20 = 20 or more).
 * Hauls (>= threshold) are white, the rest dim; hover or tap a column for its share.
 */
export function Histogram({
  hist,
  threshold = 8,
  height = 96,
  multiplier = 1,
  label,
}: {
  hist: number[];
  threshold?: number;
  height?: number;
  multiplier?: number;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = hist.length;
  const max = Math.max(...hist, 0.01);
  const colW = 100 / n;
  const barW = Math.min(colW - 0.8, 6);
  const pHaul = hist.slice(threshold).reduce((a, b) => a + b, 0);
  const tip = hover !== null ? hist[hover] : null;
  return (
    <figure className="min-w-0">
      <div className="relative" style={{ height }}>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={`${label}: ${Math.round(pHaul * 100)}% chance of ${threshold * multiplier}+ points`}>
          <line x1={0} x2={100} y1={height - 0.5} y2={height - 0.5} stroke="rgb(255 255 255 / 0.15)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {hist.map((v, i) => {
            const h = (v / max) * (height - 4);
            const x = i * colW + (colW - barW) / 2;
            return (
              <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onClick={() => setHover(i)}>
                <rect x={i * colW} y={0} width={colW} height={height} fill="transparent" />
                <rect
                  x={x}
                  y={height - 1 - h}
                  width={barW}
                  height={Math.max(h, v > 0 ? 1 : 0)}
                  rx={0.6}
                  fill={i >= threshold ? "#ffffff" : "#70707c"}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              </g>
            );
          })}
        </svg>
        {tip !== null && hover !== null && (
          <div
            className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full rounded bg-night px-2 py-1 text-xs whitespace-nowrap text-chalk shadow"
            style={{ left: `${(hover + 0.5) * colW}%` }}
          >
            {hover === 0 ? "≤0" : hover === n - 1 ? `${hover * multiplier}+` : hover * multiplier} pts: {(tip * 100).toFixed(1)}%
          </div>
        )}
      </div>
      <div className="relative mt-1 h-4 text-xs text-chalk-3 tab">
        {[0, threshold].map((i) => (
          <span key={i} className="absolute -translate-x-1/2" style={{ left: `${(i + 0.5) * colW}%` }}>
            {i * multiplier}
          </span>
        ))}
        <span className="absolute right-0">{(n - 1) * multiplier}+</span>
      </div>
    </figure>
  );
}
