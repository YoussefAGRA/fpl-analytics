import { dice, unit, type Vec3 } from "./math";

// The solids of the stadium, in metres: x along the pitch, z across it, y up; the centre spot is the origin.

export type Shape = { pos: number[]; nor: number[]; uv: number[]; index: number[] };
const empty = (): Shape => ({ pos: [], nor: [], uv: [], index: [] });
const corner = (s: Shape, p: Vec3, n: Vec3, u: number, v: number) => {
  s.pos.push(...p);
  s.nor.push(...n);
  s.uv.push(u, v);
  return s.pos.length / 3 - 1;
};

/** A thick card with round corners, standing on its foot (or centred when `middle`). Edge corners carry u = -1. */
export function slab(w: number, h: number, r: number, depth: number, middle = false): Shape {
  const s = empty();
  const y0 = middle ? -h / 2 : 0;
  const outline: [number, number][] = [];
  for (const [cx, cy, from] of [[w / 2 - r, h - r, 0], [r - w / 2, h - r, 1], [r - w / 2, r, 2], [w / 2 - r, r, 3]])
    for (let i = 0; i <= 6; i++) {
      const a = ((from + i / 6) * Math.PI) / 2;
      outline.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  for (const side of [1, -1]) {
    const z = (side * depth) / 2;
    const at = (x: number, y: number) => corner(s, [x, y + y0, z], [0, 0, side], side > 0 ? x / w + 0.5 : 2.5 - x / w, y / h);
    const mid = at(0, h / 2);
    const ring = outline.map(([x, y]) => at(x, y));
    ring.forEach((a, i) => s.index.push(mid, a, ring[(i + 1) % ring.length]));
  }
  outline.forEach(([x, y], i) => {
    const [x2, y2] = outline[(i + 1) % outline.length];
    const n = unit([y2 - y, x - x2, 0]);
    const [a, b, c, d] = [[x, y, 1], [x2, y2, 1], [x2, y2, -1], [x, y, -1]].map(([px, py, k]) => corner(s, [px, py + y0, (k * depth) / 2], n, -1, 0));
    s.index.push(a, b, c, a, c, d);
  });
  return s;
}

/** A round token facing +z: its two faces, then its edge */
export function token(r: number, depth: number, sides = 48): Shape {
  const s = empty();
  const rim = Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * 2 * Math.PI), Math.sin((i / sides) * 2 * Math.PI)]);
  for (const side of [1, -1]) {
    const at = (x: number, y: number) => corner(s, [x * r, y * r, (side * depth) / 2], [0, 0, side], side > 0 ? x / 2 + 0.5 : 2.5 - x / 2, y / 2 + 0.5);
    const mid = at(0, 0);
    const ring = rim.map(([x, y]) => at(x, y));
    ring.forEach((a, i) => s.index.push(mid, a, ring[(i + 1) % sides]));
  }
  rim.forEach(([x, y], i) => {
    const [x2, y2] = rim[(i + 1) % sides];
    const [a, b, c, d] = [[x, y, 1], [x2, y2, 1], [x2, y2, -1], [x, y, -1]].map(([px, py, k]) => corner(s, [px * r, py * r, (k * depth) / 2], [px, py, 0], -1, 0));
    s.index.push(a, b, c, a, c, d);
  });
  return s;
}

export function ball(): Shape {
  const s = empty();
  const [rows, cols] = [18, 28];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const [a, b] = [(i / rows) * Math.PI, (j / cols) * 2 * Math.PI];
      const p: Vec3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      const k = corner(s, p, p, 0, 0);
      if (i < rows && j < cols) s.index.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1);
    }
  return s;
}

/** the directions of the 32 faces of a football: 12 pentagons (an icosahedron's corners), then 20 hexagons */
export function footballFaces() {
  const g = (1 + Math.sqrt(5)) / 2;
  const pent: Vec3[] = [];
  const hex: Vec3[] = [];
  for (const a of [1, -1]) for (const b of [1, -1]) pent.push([0, a, b * g], [a, b * g, 0], [b * g, 0, a]);
  for (const a of [1, -1]) for (const b of [1, -1]) {
    hex.push([0, a / g, b * g], [a / g, b * g, 0], [b * g, 0, a / g]);
    for (const c of [1, -1]) hex.push([a, b, c]);
  }
  return new Float32Array([...pent, ...hex].flatMap((v) => unit(v)));
}

const GOAL = { x: 52.5, half: 3.66, high: 2.44, top: 1.1, foot: 2.2 };

/** posts, bar and the frame behind them, at one end (`side` 1 or -1) */
export function goalFrame(side: number): Shape {
  const s = empty();
  const bar = (a: Vec3, b: Vec3, r: number) => {
    const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const u = unit(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [d[2], 0, -d[0]]);
    const v: Vec3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const start = s.pos.length / 3;
    for (let i = 0; i <= 10; i++) {
      const t = (i / 10) * 2 * Math.PI;
      const n = [0, 1, 2].map((k) => Math.cos(t) * u[k] + Math.sin(t) * v[k]) as Vec3;
      for (const e of [a, b]) corner(s, [e[0] + n[0] * r, e[1] + n[1] * r, e[2] + n[2] * r], n, -1, 0);
      if (i < 10) s.index.push(start + 2 * i, start + 2 * i + 1, start + 2 * i + 2, start + 2 * i + 1, start + 2 * i + 3, start + 2 * i + 2);
    }
  };
  const at = (out: number, y: number, z: number): Vec3 => [side * (GOAL.x + out), y, z];
  const { half, high, top, foot } = GOAL;
  bar(at(0, high, -half), at(0, high, half), 0.06);
  for (const z of [-half, half]) {
    bar(at(0, 0, z), at(0, high, z), 0.06);
    bar(at(0, high, z), at(top, high, z), 0.03);
    bar(at(top, high, z), at(foot, 0, z), 0.03);
    bar(at(foot, 0, z), at(0, 0, z), 0.03);
  }
  bar(at(top, high, -half), at(top, high, half), 0.03);
  bar(at(foot, 0, -half), at(foot, 0, half), 0.03);
  return s;
}

/** the cords of the net as pairs of points; `free` is how far a point may move, 0 where the cord is tied */
export function net(side: number) {
  const pos: number[] = [];
  const free: number[] = [];
  const { x, half, high, top, foot } = GOAL;
  const cords = (na: number, nb: number, at: (a: number, b: number) => Vec3, loose: (a: number, b: number) => number) => {
    const put = (a: number, b: number) => {
      const p = at(a / na, b / nb);
      pos.push(side * (x + p[0]), p[1], p[2]);
      free.push(side * loose(a / na, b / nb));
    };
    for (let a = 0; a <= na; a++)
      for (let b = 0; b <= nb; b++) {
        if (a < na) for (const e of [a, a + 1]) put(e, b);
        if (b < nb) for (const e of [b, b + 1]) put(a, e);
      }
  };
  const sag = (a: number, b: number) => Math.sqrt(Math.sin(a * Math.PI)) * Math.min(1, 4 * (1 - b));
  cords(44, 15, (a, b) => [foot + (top - foot) * b, high * b, (a * 2 - 1) * half], sag); // behind
  cords(44, 6, (a, b) => [top * b, high, (a * 2 - 1) * half], () => 0); // above
  for (const z of [-half, half]) cords(9, 15, (a, b) => [a * (foot + (top - foot) * b), high * b, z], () => 0); // at the sides
  return { pos: new Float32Array(pos), free: new Float32Array(free) };
}

// ---- the ring of stands: a rounded rectangle around the pitch, `out` metres further from it at each row
const [SX, SZ, R0] = [49.5, 31, 8];
type Station = { cx: number; cz: number; nx: number; nz: number };

/** the point `s` metres round a ring of corner radius `r`: the centre it is drawn from, and the direction outwards */
function station(s: number, r: number): Station {
  const quarter = (Math.PI / 2) * r;
  const side: [number, number, number][] = [[1, 1, 0], [1, -1, 1], [-1, -1, 0], [-1, 1, 1]];
  for (let k = 0; ; k = (k + 1) % 4) {
    const [x, z, along] = side[k];
    const long = 2 * (along ? SZ : SX);
    const a0 = (k * Math.PI) / 2; // 0 faces +z, then +x, -z, -x
    if (s < long) return along ? { cx: x * SX, cz: -z * SZ + z * s, nx: x, nz: 0 } : { cx: -x * SX + x * s, cz: z * SZ, nx: 0, nz: z };
    s -= long;
    if (s < quarter) return { cx: (k < 2 ? 1 : -1) * SX, cz: (k === 0 || k === 3 ? 1 : -1) * SZ, nx: Math.sin(a0 + s / r), nz: Math.cos(a0 + s / r) };
    s -= quarter;
  }
}
const around = (r: number) => 4 * SX + 4 * SZ + 2 * Math.PI * r;

export type Row = { out: number; y: number };
const LOWER: [Row, Row] = [{ out: 5, y: 1.6 }, { out: 25, y: 13.4 }];
const UPPER: [Row, Row] = [{ out: 27, y: 18 }, { out: 49, y: 36 }];
export const ROOF: [Row, Row] = [{ out: 25, y: 38 }, { out: 54, y: 43 }];

/** seats, walls, roof and the strip of light under it (`kind`, see STAND) */
export function stands() {
  const s = empty();
  const kind: number[] = [];
  const parts: [Row, Row, number][] = [
    [{ out: 5, y: 0 }, LOWER[0], 1],
    [...LOWER, 0],
    [LOWER[1], { out: 25, y: 14.4 }, 1],
    [{ out: 25, y: 14.4 }, { out: 30, y: 15 }, 1],
    [{ out: 30, y: 15 }, { out: 27, y: 16.6 }, 1],
    [{ out: 27, y: 16.6 }, { out: 27, y: 17 }, 3],
    [{ out: 27, y: 17 }, UPPER[0], 1],
    [...UPPER, 0],
    [UPPER[1], ROOF[1], 1],
    [...ROOF, 2],
    [{ out: 25, y: 38 }, { out: 25, y: 38.35 }, 3],
    [{ out: 25, y: 38.35 }, { out: 25, y: 40 }, 1],
  ];
  const n = 160;
  for (const [a, b, k] of parts) {
    const slope = Math.hypot(b.out - a.out, b.y - a.y);
    for (let i = 0; i <= n; i++) {
      // the same place round the ring for every row, whatever its length
      const c = station(((i % n) / n) * around(R0 + 20), R0 + 20);
      for (const [e, v] of [[a, 0], [b, slope]] as const) {
        const d = R0 + e.out;
        const at = corner(s, [c.cx + c.nx * d, e.y, c.cz + c.nz * d], [0, 1, 0], (i / n) * around(R0 + 20), v);
        kind.push(k);
        if (i < n && v === 0) s.index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
      }
    }
  }
  return { ...s, kind };
}

/** where people sit: `count` places picked over both tiers, more of them where the tier is longer */
export function crowd(count: number) {
  const roll = dice(17);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [a, b] = roll() < 0.46 ? LOWER : UPPER;
    const rows = Math.round(Math.hypot(b.out - a.out, b.y - a.y) / 0.82);
    const t = Math.floor(Math.pow(roll(), 0.9) * rows) / rows;
    const d = R0 + a.out + (b.out - a.out) * t;
    let c: Station;
    let s: number;
    do {
      s = roll() * around(R0 + 20);
      c = station(s, R0 + 20);
    } while (Math.abs(((s / 11) % 1) - 0.5) > 0.45); // the stairs stay clear
    pos.set([c.cx + c.nx * d, a.y + (b.y - a.y) * t + 0.75, c.cz + c.nz * d], i * 3);
    seed[i] = roll();
  }
  return { pos, seed };
}

/** evenly spaced points on a ring, for the lamps under the roof */
export const lamps = (count: number, { out, y }: Row) =>
  Array.from({ length: count }, (_, i): Vec3 => {
    const c = station(((i + 0.5) / count) * around(R0 + out), R0 + out);
    return [c.cx + c.nx * (R0 + out), y, c.cz + c.nz * (R0 + out)];
  });

/** the advertising boards: one band round the pitch, u in metres */
export function boards(): Shape {
  const s = empty();
  const n = 120;
  const r = R0 + 1.4;
  for (let i = 0; i <= n; i++) {
    const c = station(((i % n) / n) * around(r), r);
    for (const y of [0, 1]) {
      const at = corner(s, [c.cx + c.nx * r, y * 1.05 + 0.05, c.cz + c.nz * r], [-c.nx, 0, -c.nz], (i / n) * around(r), y);
      if (i < n && !y) s.index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    }
  }
  return s;
}
