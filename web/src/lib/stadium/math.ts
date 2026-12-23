// The little algebra the stadium needs. Matrices are column-major, as WebGL wants them; +y is up.

export type Vec3 = [number, number, number];
export type Mat4 = Float32Array;

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const rad = (deg: number) => (deg * Math.PI) / 180;
/** how much of the way to go in `dt` seconds, whatever the frame rate */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** `shiftX`, `shiftY`: where the point looked at lands on the screen, from -1 to 1, to leave room for the text */
export function perspective(fov: number, aspect: number, near: number, far: number, shiftX: number, shiftY: number): Mat4 {
  const f = 1 / Math.tan(fov / 2);
  const n = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, -shiftX, -shiftY, (far + near) * n, -1, 0, 0, 2 * far * near * n, 0]);
}

export function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = unit(sub(eye, target));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  const d = (a: Vec3) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

/** scale, then tip back by `pitch`, then turn by `yaw`, then move to `at` */
export function place(at: Vec3, yaw = 0, scale = 1, pitch = 0): Mat4 {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const s = scale;
  return new Float32Array([cy * s, 0, -sy * s, 0, sy * sp * s, cp * s, cy * sp * s, 0, sy * cp * s, -sp * s, cy * cp * s, 0, at[0], at[1], at[2], 1]);
}

/** a turn of `angle` around `axis`, for the ball */
export function turn(axis: Vec3, angle: number): Mat4 {
  const [x, y, z] = axis;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const t = 1 - c;
  return new Float32Array([t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]);
}

export const apply = (m: Mat4, p: Vec3): Vec3 => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) as Vec3;

/** a point of the stadium on a screen of `w` by `h` pixels; null when it is behind the camera */
export function project(vp: Mat4, p: Vec3, w: number, h: number): { x: number; y: number } | null {
  const [x, y, , q] = [0, 1, 2, 3].map((r) => vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]);
  return q > 0.1 ? { x: (x / q / 2 + 0.5) * w, y: (0.5 - y / q / 2) * h } : null;
}

/** "#rrggbb" as three numbers from 0 to 1 */
export const rgb = (hex: string): Vec3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Vec3;

/** the same "random" numbers on every visit */
export function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
