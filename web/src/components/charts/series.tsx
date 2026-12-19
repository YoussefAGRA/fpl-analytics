"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type SeriesDef = { key: string; label: string; color: string; dashed?: boolean };

type Fmt = "raw" | "gw" | "first-word";
const fmt = (f: Fmt) => (v: string | number) => (f === "gw" ? `GW${v}` : f === "first-word" ? String(v).split(" ")[0] : String(v));

const AXIS = { stroke: "rgb(241 243 234 / 0.15)", tick: { fill: "#94a1b3", fontSize: 11 }, tickLine: false };

function Tip({
  active,
  payload,
  label,
  series,
  xLabel,
  digits,
  format,
}: {
  active?: boolean;
  payload?: { dataKey: string; value: number }[];
  label?: string | number;
  series: SeriesDef[];
  xLabel: (x: string | number) => string;
  digits: number;
  format?: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  const byKey = new Map(payload.map((p) => [p.dataKey, p.value]));
  return (
    <div className="rounded-md border border-line bg-night px-3 py-2 text-[0.8rem] shadow-lg">
      <div className="mb-1 text-chalk-2">{label !== undefined ? xLabel(label) : ""}</div>
      {series.map((s) =>
        byKey.has(s.key) ? (
          <div key={s.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-chalk-2">
              <span className="inline-block h-0.5 w-3" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="tab text-chalk">{format ? format(Number(byKey.get(s.key))) : Number(byKey.get(s.key)).toFixed(digits)}</span>
          </div>
        ) : null,
      )}
    </div>
  );
}

/** Line chart for one measure over time. A legend sits above the plot whenever there are two or more series. */
export function SeriesChart({
  data,
  x,
  series,
  height = 240,
  xLabel = "raw",
  xTick = "raw",
  digits = 2,
  zero = false,
  yDomain,
  ticks,
  label,
  reversed = false,
  log = false,
  format,
  tickFormat,
  yTicks,
  yPad = 0,
}: {
  data: Record<string, number | string | null>[];
  x: string;
  series: SeriesDef[];
  height?: number;
  xLabel?: Fmt;
  xTick?: Fmt;
  digits?: number;
  zero?: boolean;
  yDomain?: [number | "auto", number | "auto"];
  ticks?: (string | number)[];
  label: string;
  /** larger values lower down (a rank: 1 is the top) */
  reversed?: boolean;
  /** logarithmic value axis, for values spanning several orders of magnitude */
  log?: boolean;
  /** value in the tooltip */
  format?: (v: number) => string;
  /** value-axis labels (defaults to `format`) */
  tickFormat?: (v: number) => string;
  /** the value-axis ticks, when the automatic ones are not round */
  yTicks?: number[];
  /** extra room on the left for long value labels, in pixels */
  yPad?: number;
}) {
  return (
    <figure aria-label={label} className="min-w-0">
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.78rem] text-chalk-2">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <svg width="16" height="8" aria-hidden>
                <line x1="0" x2="16" y1="4" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "4 3" : undefined} />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 + yPad }}>
            <CartesianGrid vertical={false} stroke="rgb(241 243 234 / 0.07)" />
            <XAxis dataKey={x} {...AXIS} tickFormatter={fmt(xTick)} minTickGap={24} ticks={ticks} interval={ticks ? 0 : "preserveEnd"} />
            <YAxis
              {...AXIS}
              axisLine={false}
              width={48}
              reversed={reversed}
              scale={log ? "log" : "auto"}
              domain={yDomain ?? (yTicks?.length ? [yTicks[0], yTicks[yTicks.length - 1]] : log ? ["dataMin", "dataMax"] : ["auto", "auto"])}
              ticks={yTicks}
              interval={yTicks ? 0 : undefined}
              tickFormatter={tickFormat ?? format ?? ((v: number) => v.toFixed(digits > 1 ? 1 : 0))}
            />
            {zero && <ReferenceLine y={0} stroke="rgb(241 243 234 / 0.35)" />}
            <Tooltip
              cursor={{ stroke: "rgb(241 243 234 / 0.3)" }}
              content={(p) => <Tip {...(p as object)} series={series} xLabel={fmt(xLabel)} digits={digits} format={format} />}
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                dot={false}
                activeDot={{ r: 4, stroke: "#13233a", strokeWidth: 2 }}
                isAnimationActive={false}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
