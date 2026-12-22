import { AXIS_LABEL, num, pct } from "@/lib/format";

/** Trend line for a short series (no axes): each value in the middle of its own column, an end dot on the last. */
export function Sparkline({
  values,
  width = 120,
  height = 32,
  color = "#cbcbd2",
  label,
}: {
  values: (number | null)[];
  width?: number;
  height?: number;
  color?: string;
  label: string;
}) {
  const v = values.map((x) => x ?? 0);
  if (v.length < 2) return null;
  const max = Math.max(...v, 1);
  const min = Math.min(...v, 0);
  const x = (i: number) => ((i + 0.5) / v.length) * width;
  const y = (val: number) => height - 3 - ((val - min) / (max - min || 1)) * (height - 6);
  const d = v.map((val, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(val).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block h-auto w-full overflow-visible">
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(v.length - 1)} cy={y(v[v.length - 1])} r={4} fill={color} stroke="#141418" strokeWidth={2} />
    </svg>
  );
}

/** Projected points per gameweek of the horizon, as short columns with the value on the cap; the next one is white. */
export function XpColumns({ items, height = 72 }: { items: { gw: number; xp: number; label: string }[]; height?: number }) {
  const max = Math.max(...items.map((i) => i.xp), 1);
  return (
    <ol className="grid gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <li key={it.gw} className="flex flex-col items-center gap-1" title={`GW${it.gw}: ${it.xp.toFixed(2)} projected points`}>
          <span className="tab text-sm text-chalk">{it.xp.toFixed(1)}</span>
          <span className="flex w-full items-end justify-center" style={{ height }}>
            <span className={`w-full max-w-7 rounded-t-[4px] ${i === 0 ? "bg-chalk" : "bg-dim"}`} style={{ height: `${(it.xp / max) * 100}%` }} />
          </span>
          <span className="text-xs text-chalk-3">GW{it.gw}</span>
          <span className="narrow max-w-full truncate text-xs text-chalk-2">{it.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Leading of the radar's 12 px text, and the space kept between a corner and its label. */
const LINE = 14;
const CLEAR = 10;

/**
 * Where a corner's label goes: above the corner in the upper half, below it in the lower half, never on the shape.
 * A name too wide for the side of the drawing (e.g. "Goals prevented") goes on two lines, moved in just enough to fit.
 * Width is estimated at 6 units a character (12 px text).
 */
function radarLabel(text: string, x: number, y: number, size: number) {
  const width = (s: string) => s.length * 6;
  const cut = text.lastIndexOf(" ");
  const lines = width(text) > 2 * Math.min(x, size - x) + 32 && cut > 0 ? [text.slice(0, cut), text.slice(cut + 1)] : [text];
  const half = Math.max(...lines.map(width)) / 2;
  const above = y <= size / 2 + 1;
  return { lines, x: Math.min(Math.max(x, half), size - half), y: (above ? y - CLEAR - (lines.length + 1) * LINE : y + CLEAR) + LINE / 2 };
}

/** Percentile radar against same-position players; the dashed ring is not used, the median sits at 50%. */
export function Radar({
  axes,
  size = 300,
  color = "#ffffff",
  label,
}: {
  axes: { axis: string; value: number | null; pct: number | null }[];
  size?: number;
  color?: string;
  label: string;
}) {
  const n = axes.length;
  const c = size / 2;
  const R = size / 2 - 42;
  const pt = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [c + Math.cos(a) * r, c + Math.sin(a) * r];
  };
  const ring = (f: number) => axes.map((_, i) => pt(i, R * f).join(",")).join(" ");
  const shape = axes.map((a, i) => pt(i, R * Math.max(0.03, a.pct ?? 0)).join(",")).join(" ");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="block w-full max-w-[20rem]" role="img" aria-label={label}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke={f === 0.5 ? "rgb(255 255 255 / 0.3)" : "rgb(255 255 255 / 0.1)"} strokeWidth={1} />
      ))}
      {axes.map((_, i) => {
        const [x, y] = pt(i, R);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="rgb(255 255 255 / 0.1)" />;
      })}
      <polygon points={shape} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {axes.map((a, i) => {
        const [x, y] = pt(i, R * Math.max(0.03, a.pct ?? 0));
        const [cx, cy] = pt(i, R);
        const lab = radarLabel(AXIS_LABEL[a.axis] ?? a.axis, cx + (cx - c) * 0.15, cy, size);
        return (
          <g key={a.axis}>
            <circle cx={x} cy={y} r={4} fill={color} stroke="#141418" strokeWidth={2}>
              <title>{`${AXIS_LABEL[a.axis] ?? a.axis}: ${num(a.value, 2)} per 90, ${pct(a.pct)} percentile`}</title>
            </circle>
            {lab.lines.map((line, k) => (
              <text key={k} x={lab.x} y={lab.y + k * LINE} textAnchor="middle" dominantBaseline="middle" fill="#cbcbd2" fontSize={12}>
                {line}
              </text>
            ))}
            <text x={lab.x} y={lab.y + lab.lines.length * LINE} textAnchor="middle" dominantBaseline="middle" fill="#ffffff" fontSize={12} className="tab">
              {a.pct == null ? "–" : Math.round(a.pct * 100)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Minutes in each of the last matches (oldest first), a column per match with 90 as the ceiling. */
export function MinutesStrip({ minutes }: { minutes: number[] }) {
  return (
    <ol className="flex h-12 items-end gap-1" aria-label={`Minutes in the last ${minutes.length} matches: ${minutes.join(", ")}`}>
      {minutes.map((m, i) => (
        <li key={i} className="flex h-full flex-1 items-end rounded-sm bg-stand-2" title={`${m} minutes`}>
          <span
            className={m >= 60 ? "w-full rounded-sm bg-signal" : m > 0 ? "w-full rounded-sm bg-chalk-2" : "w-full"}
            style={{ height: `${Math.min(1, m / 90) * 100}%` }}
          />
        </li>
      ))}
    </ol>
  );
}
