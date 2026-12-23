import { toolkit, type Mesh, type Program } from "./gl";
import { apply, clamp, cross, ease, lerp, lookAt, mix3, multiply, perspective, place, project, rad, rgb, smooth, turn, unit, type Mat4, type Vec3 } from "./math";
import * as look from "./shaders";
import * as shapes from "./shapes";

// The guide's stadium (lot 17): one night, one camera, six stops. Everything is drawn here with WebGL2 and no library;
// the page (components/guide/tour.tsx) says where the reader is and lays the text and the labels over it.

export type StadiumCard = { name: string; club: string; value: string; unit: string; lit: string; /** the first that loads is used */ photos: string[] };
export type StadiumScene = {
  gw: number;
  deadline: string;
  /** the starting eleven, from the goalkeeper to the forwards */
  eleven: StadiumCard[][];
  captains: StadiumCard[];
  out: StadiumCard;
  in: StadiumCard;
  /** the shots of the player coming in: x and y are shares of the pitch, as in ShotTuple */
  shots: { x: number; y: number; xg: number; goal: boolean }[];
  fixtures: { label: string; color: string }[];
};
/** the stops, in the order of the page */
export const STOPS = ["start", "team", "captain", "transfers", "deadline", "live"] as const;
const stop = (name: (typeof STOPS)[number]) => STOPS.indexOf(name);

/** the camera at a stop: what it looks at, from where (degrees), and the half width and height that must fit */
type Shot = { at: Vec3; yaw: number; pitch: number; w: number; h: number; pool: number };
const SHOTS: Shot[] = [
  { at: [0, 4.2, 0], yaw: 26, pitch: 15, w: 17.5, h: 8, pool: 26 },
  { at: [-0.5, 0.5, 1.1], yaw: 0, pitch: 31, w: 7.1, h: 6.3, pool: 13 },
  { at: [-18, 1.72, 6], yaw: -34, pitch: 5, w: 3.9, h: 1.95, pool: 8 },
  { at: [36, 1.45, 0], yaw: -90, pitch: 13, w: 3.9, h: 2.75, pool: 12 },
  { at: [0, 10.2, 0], yaw: -14, pitch: -5, w: 7.2, h: 7.3, pool: 18 },
  { at: [51.5, 1.7, 0], yaw: -64, pitch: 6, w: 5, h: 2.7, pool: 14 },
];

const CARD = { w: 1.75, h: 2.45 };
const BALL_R = 0.3;
const SPOT: Vec3 = [41.5, BALL_R, 0];
/** where the ball waits at each stop */
const BALL_AT: Vec3[] = [[9, BALL_R, 17], [5.6, BALL_R, 8.6], [-16.2, BALL_R, 9.1], [33.4, BALL_R, 4], [0, BALL_R, 2], SPOT];
const FLIGHT = 0.62;

type Card = StadiumCard & { stop: number; at: Vec3; yaw: number; scale: number; wait: number; up: number; face: WebGLTexture; photo: WebGLTexture | null; light: Vec3; dim: number };

export type Stadium = ReturnType<typeof createStadium>;

export function createStadium(canvas: HTMLCanvasElement, scene: StadiumScene, { still, onChange }: { still: boolean; onChange: () => void }) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!context) return null;
  const gl = context;
  const kit = toolkit(gl);
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const slow = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  const small = Math.min(screen.width, screen.height) < 700;

  const programs = Object.fromEntries(
    Object.entries({ ground: look.GROUND, stand: look.STAND, crowd: look.CROWD, solid: look.SOLID, photo: look.PHOTO, letters: look.LETTERS, ball: look.BALL, net: look.NET, ribbon: look.RIBBON, sprite: look.SPRITE, paper: look.PAPER }).map(([k, s]) => [k, kit.program(s.vertex, s.fragment)]),
  ) as Record<"ground" | "stand" | "crowd" | "solid" | "photo" | "letters" | "ball" | "net" | "ribbon" | "sprite" | "paper", Program>;

  // ---- solids
  const solid = (s: shapes.Shape, extra?: Float32Array) =>
    kit.mesh({ a_pos: new Float32Array(s.pos), a_nor: new Float32Array(s.nor), a_uv: new Float32Array(s.uv), ...(extra ? { a_a: extra } : {}) }, { a_pos: 3, a_nor: 3, a_uv: 2, ...(extra ? { a_a: 1 } : {}) }, { index: s.index });
  const ground = solid({ pos: [-125, 0, -110, 125, 0, -110, 125, 0, 110, -125, 0, 110], nor: Array(4).fill([0, 1, 0]).flat(), uv: Array(8).fill(0), index: [0, 1, 2, 0, 2, 3] });
  const ring = shapes.stands();
  const stands = solid(ring, new Float32Array(ring.kind));
  const people = shapes.crowd(slow ? 2500 : small ? 13000 : 27000);
  const crowd = kit.mesh({ a_pos: people.pos, a_a: people.seed }, { a_pos: 3, a_a: 1 }, { mode: gl.POINTS });
  const cardMesh = solid(shapes.slab(CARD.w, CARD.h, 0.14, 0.11));
  const tileMesh = solid(shapes.slab(0.92, 0.6, 0.1, 0.16));
  const screenMesh = solid(shapes.slab(11, 6, 0.18, 0.3, true));
  const tokenMesh = solid(shapes.token(0.95, 0.24));
  const ballMesh = solid(shapes.ball());
  const frames = [1, -1].map((side) => solid(shapes.goalFrame(side)));
  const nets = [1, -1].map((side) => {
    const n = shapes.net(side);
    return kit.mesh({ a_pos: n.pos, a_a: n.free }, { a_pos: 3, a_a: 1 }, { mode: gl.LINES });
  });
  const band = solid(shapes.boards());
  const quad = kit.mesh({ a_uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]) }, { a_uv: 2 });
  const paper = kit.mesh({ a_a: Float32Array.from({ length: slow ? 80 : 520 }, (_, i) => i / 520) }, { a_a: 1 }, { mode: gl.POINTS });
  const faces = shapes.footballFaces();

  // ---- painted surfaces, in the site's own typeface
  const family = getComputedStyle(document.body).fontFamily;
  const type = (c: CanvasRenderingContext2D, size: number, weight = 800, wide = true) => {
    c.font = `${weight} ${size}px ${family}`;
    if ("fontStretch" in c) c.fontStretch = wide ? "semi-expanded" : "normal";
    if ("letterSpacing" in c) c.letterSpacing = wide ? `${-size * 0.04}px` : "0px";
  };
  const fit = (c: CanvasRenderingContext2D, text: string, size: number, room: number) => {
    type(c, size);
    const w = c.measureText(text).width;
    if (w > room) type(c, (size * room) / w);
  };
  const cardFace = (p: StadiumCard) =>
    kit.paint(448, 627, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w * 0.35, h);
      g.addColorStop(0, p.lit);
      g.addColorStop(0.55, `color-mix(in oklab, ${p.lit} 62%, #000)`);
      g.addColorStop(1, "#08080a");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff";
      c.textBaseline = "alphabetic";
      fit(c, p.value, 104, 204);
      c.fillText(p.value, 24, 116);
      type(c, 27, 600, false);
      c.fillStyle = "rgb(255 255 255 / 0.9)";
      c.fillText(p.unit, 28, 156);
      type(c, 27, 800, false);
      c.fillText(p.club, 28, 194);
      c.fillStyle = "#fff";
      fit(c, p.name, 62, w - 56);
      c.fillText(p.name, 28, h - 44);
    }).t;
  const back = kit.paint(448, 627, (c, w, h) => {
    c.fillStyle = "#101014";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgb(255 255 255 / 0.09)";
    c.lineWidth = 7;
    for (let i = -h; i < w; i += 34) {
      c.beginPath();
      c.moveTo(i, h);
      c.lineTo(i + h, 0);
      c.stroke();
    }
    c.fillStyle = "#fff";
    c.textAlign = "center";
    type(c, 88);
    c.fillText("FPL", w / 2, h / 2 - 14);
    c.fillText("Edge", w / 2, h / 2 + 74);
  }).t;
  const blank = kit.paint(2, 2, () => {}).t;
  let lettersWide = 1;
  const letters = kit.paint(slow ? 512 : 1536, slow ? 160 : 480, (c, w, h) => {
    const text = `GW${scene.gw}`;
    if ("fontStretch" in c) c.fontStretch = "expanded";
    c.font = `850 ${h * 1.24}px ${family}`;
    if ("letterSpacing" in c) c.letterSpacing = `${-h * 0.05}px`;
    const m = c.measureText(text).width;
    const k = Math.min(1, (w - 8) / m);
    lettersWide = (m * k) / h;
    c.fillStyle = "#fff";
    c.setTransform(w / m, 0, 0, 1, 0, 0); // across the whole texture; the size of the letters gives the width back
    c.fillText(text, 0, h * 0.95);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }).t;
  const ads = kit.paint(2048, 64, (c, w, h) => {
    c.fillStyle = "#050507";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#fff";
    type(c, 44);
    ["FPL Edge", `Gameweek ${scene.gw}`, "FPL Edge", "Good luck"].forEach((t, i) => c.fillText(t, 60 + (i * w) / 4, 48));
  }, true).t;
  const goalAds = kit.paint(2048, 64, (c, w, h) => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#050507";
    type(c, 58);
    for (let i = 0; i < 8; i++) c.fillText("GOAL", 40 + (i * w) / 8, 53);
  }, true).t;
  const tiles = scene.fixtures.slice(0, 6).map((f) =>
    kit.paint(230, 150, (c, w, h) => {
      c.fillStyle = f.color;
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff";
      c.textAlign = "center";
      fit(c, f.label, 58, w - 24);
      c.fillText(f.label, w / 2, h / 2 + 20);
    }).t,
  );
  const tokens = ["WC", "FH", "BB", "TC"].map((t) =>
    kit.paint(256, 256, (c, w, h) => {
      c.fillStyle = "#f4f4f6";
      c.fillRect(0, 0, w, h);
      c.strokeStyle = "#0b0b0d";
      c.lineWidth = 6;
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.37, 0, 7);
      c.stroke();
      c.fillStyle = "#0b0b0d";
      c.textAlign = "center";
      type(c, 92);
      c.fillText(t, w / 2 - 3, h / 2 + 33);
    }).t,
  );
  let clock = "";
  const timeLeft = () => {
    const s = Math.max(0, Math.floor((Date.parse(scene.deadline) - Date.now()) / 1000));
    const two = (n: number) => String(n).padStart(2, "0");
    return s === 0 ? "Locked" : `${Math.floor(s / 86400)}d ${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  };
  const board = kit.paint(1056, 576, (c, w, h) => {
    c.fillStyle = "#08080b";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#cbcbd2";
    c.textAlign = "center";
    type(c, 58, 600, false);
    c.fillText(`Gameweek ${scene.gw} locks in`, w / 2, 178);
    c.fillStyle = "#fff";
    fit(c, clock || "0d 00:00:00", 156, w - 90);
    c.fillText(clock, w / 2, 372);
    c.fillStyle = "rgb(255 255 255 / 0.9)";
    type(c, 44);
    c.fillText("FPL Edge", w / 2, 500);
  });

  // ---- the cards and their players
  const pictures = new Map<string, WebGLTexture>();
  let gone = false;
  function picture(card: Card) {
    const key = card.photos[0];
    if (!key) return;
    const known = pictures.get(key);
    if (known) return void (card.photo = known);
    const load = (i: number) => {
      if (!card.photos[i]) return;
      const img = new Image();
      img.onload = () => {
        if (gone) return;
        let t = pictures.get(key);
        if (!t) {
          t = gl.createTexture();
          kit.fill(t, img);
          pictures.set(key, t);
        }
        card.photo = t;
        onChange();
      };
      img.onerror = () => load(i + 1);
      img.src = card.photos[i];
    };
    load(0);
  }
  const deal = (p: StadiumCard, at: Omit<Card, keyof StadiumCard | "up" | "face" | "photo" | "light" | "dim">): Card => ({ ...p, ...at, up: 0, face: cardFace(p), photo: null, light: rgb(p.lit), dim: 1 });
  const cards: Card[] = [];
  scene.eleven.forEach((row, r) =>
    row.forEach((p, i) => cards.push(deal(p, { stop: stop("team"), at: [(i - (row.length - 1) / 2) * 2.55, 0, -7.6 + r * 4.3], yaw: 0, scale: 1, wait: r * 0.12 + i * 0.05 }))),
  );
  const facing = rad(SHOTS[stop("captain")].yaw);
  scene.captains.slice(0, 3).forEach((p, i) => {
    const side = [0, -1, 1][i];
    const [x, , z] = SHOTS[stop("captain")].at;
    const [dx, dz] = [side * 2.35, i ? -0.9 : 0.5];
    cards.push(deal(p, { stop: stop("captain"), at: [x + dx * Math.cos(facing) + dz * Math.sin(facing), 0, z - dx * Math.sin(facing) + dz * Math.cos(facing)], yaw: facing - side * 0.3, scale: i ? 1.05 : 1.32, wait: i ? 0.25 + i * 0.08 : 0 }));
  });
  cards.push(deal(scene.out, { stop: stop("transfers"), at: [35, 0, -1.55], yaw: rad(-90) + 0.28, scale: 1, wait: 0 }), deal(scene.in, { stop: stop("transfers"), at: [34, 0, 1.2], yaw: rad(-90) - 0.14, scale: 1.18, wait: 0.35 }));
  cards.at(-2)!.dim = 0.5;
  /** the bench: four cards face down on the grass */
  const bench = [0, 1, 2, 3].map((i): Vec3 => [-2.9 + i * 1.95, 0.07, 8.9]);

  // ---- shots flying to the goal
  const goalAt = (s: { y: number; xg: number }, i: number): Vec3 => [52.6, 0.5 + ((i * 7) % 5) * 0.36, clamp((0.5 - s.y) * 9, -1, 1) * 1.6 + (((i * 5) % 7) - 3) * 0.42];
  const flights = scene.shots.slice(0, 40).map((s, i) => {
    const from: Vec3 = [-52.5 + s.x * 105, 0.08, (0.5 - s.y) * 68];
    const to = goalAt(s, i);
    const high = 0.5 + Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.11;
    const path = (t: number): Vec3 => [lerp(from[0], to[0], t), lerp(from[1], to[1], t) + Math.sin(t * Math.PI) * high, lerp(from[2], to[2], t)];
    return { ...s, from, path, wait: 0.4 + i * 0.05 };
  });
  const bestShot = flights.toSorted((a, b) => b.xg - a.xg)[0];
  const shotLines = (() => {
    const v = { a_pos: [] as number[], a_nor: [] as number[], a_uv: [] as number[], a_a: [] as number[], a_b: [] as number[] };
    const index: number[] = [];
    for (const f of flights)
      for (let k = 0; k <= 28; k++) {
        const [t, p, q] = [k / 28, f.path(k / 28), f.path(k / 28 + 0.02)];
        for (const side of [-1, 1]) {
          const at = v.a_a.push(0.035 + 0.13 * Math.sqrt(f.xg)) - 1;
          v.a_pos.push(...p);
          v.a_nor.push(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
          v.a_uv.push(side, t);
          v.a_b.push(...(f.goal ? [1, 1, 1] : [0.36, 0.42, 0.52]), f.wait);
          if (k < 28 && side < 0) index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
        }
      }
    return kit.mesh(Object.fromEntries(Object.entries(v).map(([k, a]) => [k, new Float32Array(a)])), { a_pos: 3, a_nor: 3, a_uv: 2, a_a: 1, a_b: 4 }, { index });
  })();

  // ---- lights, redrawn at every frame
  const sprites = kit.mesh({}, { a_pos: 3, a_nor: 3, a_uv: 2, a_b: 4 });
  const beams = kit.mesh({}, { a_pos: 3, a_nor: 3, a_uv: 2, a_a: 1, a_b: 4 });
  const roofLamps = shapes.lamps(slow ? 24 : 72, { out: 24.6, y: 37.6 });
  const beamLamps = shapes.lamps(8, { out: 24.6, y: 37.6 });
  type Sprite = { at: Vec3; w: number; h: number; kind: 0 | 1 | 2 | 3 | 4; color: Vec3; cover?: number };
  function drawSprites(list: Sprite[]) {
    const [pos, nor, uv, b]: number[][] = [[], [], [], []];
    for (const s of list)
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        pos.push(...s.at);
        nor.push(s.w, s.h, s.kind);
        uv.push(x, y);
        b.push(...s.color, s.cover ?? 0);
      }
    sprites.update({ a_pos: new Float32Array(pos), a_nor: new Float32Array(nor), a_uv: new Float32Array(uv), a_b: new Float32Array(b) }, pos.length / 3);
    sprites.draw();
  }

  // ---- what moves
  const tints = [scene.captains[0], scene.captains[1] ?? scene.captains[0], scene.captains[0], scene.in, scene.captains[2] ?? scene.captains[0], scene.captains[0]].map((c) => rgb(c.lit));
  let size = { w: 1, h: 1 };
  let free: { l: number; r: number; t: number; b: number }[] = [];
  let quality = slow ? 0.45 : 1;
  let time = 0;
  let cur = 0;
  let active = 0;
  let sinceActive = 0;
  let hold = 0;
  let drag = { yaw: 0, pitch: 0, held: false };
  let point = { x: 0, y: 0 };
  let drift = { x: 0, y: 0 };
  let zoom = 0;
  let zoomOn: Vec3 | null = null;
  let screenDown = 0;
  let kick: { t: number; to: Vec3 } | null = null;
  let kicks = 0;
  let ballAt: Vec3 = [...BALL_AT[0]];
  let roll: Mat4 = turn([1, 0, 0], 0.4);
  let vp: Mat4 = new Float32Array(16);
  let eye: Vec3 = [0, 0, 1];
  let focus: Vec3 = [0, 0, 0];
  let tint: Vec3 = tints[0];
  let axes: [Vec3, Vec3] = [[1, 0, 0], [0, 1, 0]];

  const fov = () => rad(size.w > size.h * 1.05 ? 36 : 50);
  /** the letters of the opening are cut to the screen: a narrow one would push the camera out of the stadium */
  const lettersScale = () => clamp(size.w / size.h / 1.6, 0.6, 1);
  /** the part of the screen the text leaves free at a stop: its middle, and its half width and height, from -1 to 1 */
  const room = (i: number) => {
    const f = free[i] ?? { l: 0, r: size.w, t: 0, b: size.h };
    return { x: (f.l + f.r) / size.w - 1, y: 1 - (f.t + f.b) / size.h, w: Math.max(0.2, (f.r - f.l) / size.w), h: Math.max(0.14, (f.b - f.t) / size.h) };
  };
  /** how far back the camera stands for its subject to fill that room */
  const distance = (i: number) => {
    const [r, s] = [room(i), SHOTS[i]];
    const t = Math.tan(fov() / 2);
    const k = i ? 1 : lettersScale();
    return Math.max((s.h * k) / (t * r.h), (s.w * k) / (t * (size.w / size.h) * r.w));
  };

  function moveCamera(dt: number) {
    const i = Math.min(Math.floor(cur), SHOTS.length - 2);
    const t = smooth(clamp(cur - i));
    const [a, b] = [SHOTS[i], SHOTS[i + 1]];
    const [ra, rb] = [room(i), room(i + 1)];
    if (!drag.held) {
      const back = still ? 1 : ease(2.2, dt);
      drag.yaw *= 1 - back;
      drag.pitch *= 1 - back;
    }
    drift = { x: lerp(drift.x, point.x, ease(3, dt)), y: lerp(drift.y, point.y, ease(3, dt)) };
    zoom = lerp(zoom, zoomOn ? 1 : 0, still ? 1 : ease(4, dt));
    focus = mix3(a.at, b.at, t);
    let at = focus;
    if (zoomOn) at = mix3(at, zoomOn, zoom * 0.45);
    const sway = still ? 0 : 1;
    // between two stops the camera rises a little, as it would on a crane
    const lift = Math.sin(clamp(cur - i) * Math.PI) * 7;
    const yaw = rad(lerp(a.yaw, b.yaw, t) + sway * (Math.sin(time * 0.22) * 2.2 + (hold - 0.5) * 9) + drift.x * 5) + drag.yaw;
    const pitch = clamp(rad(lerp(a.pitch, b.pitch, t) + lift + sway * Math.sin(time * 0.17) * 0.7 - drift.y * 2.5) + drag.pitch, rad(-14), rad(62));
    const dist = Math.exp(lerp(Math.log(distance(i)), Math.log(distance(i + 1)), t)) * (1 - 0.16 * zoom);
    eye = [at[0] + Math.sin(yaw) * Math.cos(pitch) * dist, Math.max(0.55, at[1] + Math.sin(pitch) * dist), at[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
    const view = lookAt(eye, at);
    axes = [[view[0], view[4], view[8]], [view[1], view[5], view[9]]];
    vp = multiply(perspective(fov(), size.w / size.h, 0.3, 330, lerp(ra.x, rb.x, t), lerp(ra.y, rb.y, t)), view);
    const n = Math.min(Math.round(cur), tints.length - 1);
    tint = still ? tints[n] : mix3(tint, tints[n], ease(3, dt));
  }

  function moveBall(dt: number) {
    const i = Math.min(Math.floor(cur), BALL_AT.length - 2);
    const next: Vec3 = mix3(BALL_AT[i], BALL_AT[i + 1], smooth(clamp(cur - i)));
    if (active === stop("live")) {
      if (still) kick = { t: 9, to: [54.2, 1.25, 1.6] };
      else if (!kick && cur > 4.9 && sinceActive > 0.5) kick = shot();
    } else kick = null;
    let to = next;
    if (kick) {
      kick.t += dt;
      const { t } = kick;
      const f = clamp(t / FLIGHT);
      const fall = clamp((t - FLIGHT - 0.12) / 0.45);
      const bounce = t > FLIGHT + 0.57 ? Math.abs(Math.cos((t - FLIGHT - 0.57) * 6 + Math.PI / 2)) * 0.35 * Math.exp(-(t - FLIGHT - 0.57) * 2.4) : 0;
      to = [lerp(SPOT[0], kick.to[0], f), lerp(SPOT[1], kick.to[1], f) + Math.sin(f * Math.PI) * 0.35, lerp(0, kick.to[2], f)];
      if (t > FLIGHT) to = [kick.to[0] + 0.35 * Math.sin(clamp((t - FLIGHT) * 5) * Math.PI) - 0.3 * fall, lerp(kick.to[1], BALL_R, fall * fall) + bounce, kick.to[2]];
    }
    const d: Vec3 = [to[0] - ballAt[0], 0, to[2] - ballAt[2]];
    const far = Math.hypot(d[0], d[2]);
    if (far > 1e-4) roll = multiply(turn(unit(cross([0, 1, 0], d)), Math.min(far / BALL_R, 1.2)), roll);
    ballAt = to;
  }
  const shot = () => {
    const side = kicks++ % 2 ? -1 : 1;
    return { t: 0, to: [54.2, kicks % 3 ? 1.75 : 0.9, side * (kicks % 3 ? 2.5 : 2.9)] as Vec3 };
  };
  const sinceGoal = () => (kick ? kick.t - FLIGHT : -1);
  const bulge = () => {
    const t = sinceGoal();
    if (t < 0) return 0;
    return still ? 0.35 : Math.exp(-2.1 * t) * Math.cos(t * 8.5) * 1.05 + 0.12 * (1 - Math.exp(-3 * t));
  };

  function lit(p: Program) {
    p.use();
    p.m("u_vp", vp);
    p.f("u_eye", ...eye);
    p.f("u_tint", ...tint);
    p.f("u_focus", ...focus);
    p.f("u_time", time);
    return p;
  }

  function render() {
    const W = Math.round(size.w * quality * ratio());
    const H = Math.round(size.h * quality * ratio());
    if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
    gl.viewport(0, 0, W, H);
    gl.clearColor(tint[0] * 0.05, tint[1] * 0.05, tint[2] * 0.05, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const px = H / (2 * Math.tan(fov() / 2));
    const cheer = still ? 0 : clamp(Math.min(sinceGoal() * 4, (5.5 - sinceGoal()) / 2));

    const g = lit(programs.ground);
    g.m("u_model", place([0, 0, 0]));
    g.f("u_pool", lerp(SHOTS[Math.floor(cur)].pool, SHOTS[Math.min(Math.floor(cur) + 1, 5)].pool, cur % 1));
    ground.draw();
    lit(programs.stand);
    stands.draw();
    // soft edges for what is cut out of a point or a texture
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    const people = lit(programs.crowd);
    people.f("u_px", px);
    people.f("u_cheer", cheer);
    crowd.draw();
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    const s = lit(programs.solid);
    const paint = (mesh: Mesh, model: Mat4, kind: number, tex: WebGLTexture = blank, color: Vec3 = [0.95, 0.96, 1], dim = 1, sheen = 0) => {
      s.m("u_model", model);
      s.f("u_kind", kind);
      s.f("u_color", ...color);
      s.f("u_dim", dim);
      s.f("u_sheen", sheen);
      s.tex("u_tex", 0, tex);
      s.tex("u_back", 1, kind > 2.5 ? tex : back);
      mesh.draw();
    };
    drawBoards(s, paint, cheer > 0.2);
    for (const f of frames) paint(f, place([0, 0, 0]), 0);

    // the big screen comes down from the roof, the chips turn under it
    const down = smooth(clamp(screenDown));
    if (down > 0) {
      const y = lerp(46, 12.6, down);
      for (let k = 0; k < 4; k++) {
        const a = rad(-14) + (k * Math.PI) / 2;
        paint(screenMesh, place([Math.sin(a) * 5.4, y, Math.cos(a) * 5.4], a), 2, board.t, [0.05, 0.05, 0.06]);
      }
      tokens.forEach((t, k) => {
        const a = rad(-14);
        const x = (k - 1.5) * 2.7;
        const up = smooth(clamp(down * 1.6 - 0.45 - k * 0.05));
        const spin = still ? 0.3 : Math.sin(time * 0.9 + k * 0.8) * 0.75 + (1 - up) * 9;
        paint(tokenMesh, place([x * Math.cos(a) + 5.5 * Math.sin(a), lerp(-1.4, 6.4 + (still ? 0 : Math.sin(time * 1.3 + k) * 0.14), up), -x * Math.sin(a) + 5.5 * Math.cos(a)], a + spin), 3, t, [0.1, 0.1, 0.12]);
      });
    }

    // the gameweek, sinking into the grass as the camera comes down
    const sink = still ? (cur < 0.5 ? 0 : 1) : smooth(clamp(cur * 1.7));
    if (sink < 1) {
      const l = lit(programs.letters);
      const layers = slow ? 8 : 34;
      l.m("u_model", place([0, -sink * 11, 0], rad(6), lettersScale()));
      l.f("u_size", 9.4 * lettersWide, 9.4, 3);
      l.f("u_layers", layers);
      l.tex("u_tex", 0, letters);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      quad.draw(layers);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }

    if (cur > 0.4) {
      const b = lit(programs.ball);
      b.m("u_model", multiply(place(ballAt, 0, BALL_R), roll));
      b.v3s("u_faces", faces);
      ballMesh.draw();
    }

    // light and shadow on the grass
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const onGrass: Sprite[] = [];
    if (cur > 0.4) onGrass.push({ at: [ballAt[0], 0.03, ballAt[2]], w: 0.62, h: 0.62, kind: 3, color: [0, 0, 0], cover: 0.75 * clamp(1.4 - ballAt[1]) });
    if (sink < 1) onGrass.push({ at: [0, 0.03, 5], w: 24, h: 9, kind: 3, color: tint.map((v) => v * 0.75 * (1 - sink)) as Vec3 });
    for (const c of cards) {
      if (c.up < 0.05) continue;
      const k = c.up * c.scale;
      onGrass.push({ at: [c.at[0], 0.025, c.at[2]], w: 2.3 * k, h: 2.0 * k, kind: 3, color: c.light.map((v) => (v * 0.62 + 0.03) * c.up * c.dim) as Vec3 });
      onGrass.push({ at: [c.at[0], 0.03, c.at[2]], w: 1.1 * k, h: 0.8 * k, kind: 3, color: [0, 0, 0], cover: 0.85 * c.up });
    }
    const shotsOn = active === stop("transfers") ? (still ? 1 : clamp(sinceActive * 2)) : clamp(1 - sinceActive * 3) * (cur > 2.4 && cur < 3.6 ? 1 : 0);
    if (shotsOn > 0) for (const f of flights) onGrass.push({ at: [f.from[0], 0.035, f.from[2]], w: 0.12 + Math.sqrt(f.xg) * 0.72, h: 0.12 + Math.sqrt(f.xg) * 0.72, kind: 4, color: (f.goal ? [0.95, 0.95, 0.95] : [0.32, 0.38, 0.47]).map((v) => v * shotsOn) as Vec3, cover: shotsOn * 0.9 });
    const sp = lit(programs.sprite);
    sp.f("u_right", ...axes[0]);
    sp.f("u_up", ...axes[1]);
    drawSprites(onGrass);

    // the cards, from the furthest to the nearest: the cut-outs are see-through at their edges
    const order = cards.filter((c) => c.up > 0.01).toSorted((a, b) => Math.hypot(b.at[0] - eye[0], b.at[2] - eye[2]) - Math.hypot(a.at[0] - eye[0], a.at[2] - eye[2]));
    const laid = still ? (active === stop("team") ? 1 : 0) : smooth(clamp(benchUp));
    if (laid > 0) {
      s.use();
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      for (const [i, b] of bench.entries()) paint(cardMesh, multiply(place([b[0], b[1] + (1 - laid) * -0.4, b[2]], rad(4 * (i - 1.5)), 0.86), place([0, 0, 0], Math.PI, 1, rad(90))), 1, back, [0.2, 0.2, 0.24], 0.95);
    }
    for (const c of order) {
      const k = smooth(clamp(c.up));
      const over = Math.sin(clamp(c.up) * Math.PI) * 0.35;
      const float = still ? 0 : Math.sin(time * 1.1 + c.wait * 23) * 0.025;
      const model = place([c.at[0], lerp(-2.9 * c.scale, 0.08, k) + over + float, c.at[2]], c.yaw + (1 - k) * Math.PI * 1.15, c.scale);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      s.use();
      paint(cardMesh, model, 1, c.face, c.light, c.dim, still ? 0 : ((time * 0.16 + c.wait * 2) % 3.4) - 1.7);
      if (!c.photo) continue;
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      const p = lit(programs.photo);
      p.m("u_model", model);
      p.f("u_rect", -0.815, 0.5, 0.815, 2.64);
      p.f("u_crop", 0.015, 0.777, 0.17);
      p.f("u_color", ...c.light);
      p.f("u_dim", c.dim);
      p.tex("u_tex", 0, c.photo);
      quad.draw();
    }
    // the next fixtures of the player coming in, in front of the two cards
    const row = smooth(clamp(tilesUp));
    if (row > 0) {
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      s.use();
      tiles.forEach((t, i) => paint(tileMesh, place([32.3, lerp(-0.8, 0.05, smooth(clamp(tilesUp * 1.7 - i * 0.12))), (i - (tiles.length - 1) / 2) * 0.99], rad(-90), 1, rad(-14)), 1, t, rgb(scene.fixtures[i].color), 1, 9));
    }

    // see-through things last
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const n = lit(programs.net);
    n.f("u_hit", ...(kick?.to ?? SPOT));
    n.f("u_bulge", bulge());
    for (const m of nets) m.draw();
    const r = lit(programs.ribbon);
    if (shotsOn > 0) {
      r.f("u_beam", 0);
      r.f("u_draw", still ? 99 : sinceActive * 0.9);
      r.f("u_alpha", shotsOn);
      shotLines.draw();
    }
    drawBeams(r, cheer);
    const p = lit(programs.paper);
    p.f("u_px", px);
    p.f("u_since", still ? -1 : sinceGoal());
    p.f("u_hit", 53, 1.2, 0);
    if (sinceGoal() > 0 && sinceGoal() < 5 && !still) paper.draw();

    const air: Sprite[] = [];
    roofLamps.forEach((at) => air.push({ at, w: 1.9, h: 1.9, kind: 1, color: [0.86, 0.92, 1] }));
    beamLamps.forEach((at) => {
      air.push({ at, w: 9, h: 9, kind: 0, color: [tint[0] * 0.35 + 0.1, tint[1] * 0.35 + 0.11, tint[2] * 0.35 + 0.14] }, { at, w: 26, h: 0.9, kind: 2, color: [0.42, 0.5, 0.62] });
    });
    if (cheer > 0) air.push({ at: [53, 1.4, 0], w: 9 * cheer, h: 6 * cheer, kind: 0, color: tint.map((v) => v * 0.5 * Math.exp(-sinceGoal() * 1.4)) as Vec3 });
    const f = lit(programs.sprite);
    f.f("u_right", ...axes[0]);
    f.f("u_up", ...axes[1]);
    drawSprites(air);
    gl.depthMask(true);
  }

  function drawBoards(s: Program, paint: (mesh: Mesh, model: Mat4, kind: number, tex?: WebGLTexture) => void, goal: boolean) {
    s.f("u_scroll", still ? 0 : time * (goal ? 0.09 : 0.012), 1 / 34);
    paint(band, place([0, 0, 0]), 4, goal ? goalAds : ads);
    s.f("u_scroll", 0, 0);
  }

  function drawBeams(r: Program, cheer: number) {
    const v = { a_pos: [] as number[], a_nor: [] as number[], a_uv: [] as number[], a_a: [] as number[], a_b: [] as number[] };
    beamLamps.forEach((from, i) => {
      const a = still ? i : time * (0.25 + cheer * 0.9) + i * 2.4;
      const wide = lerp(14, 3.2, clamp(cur));
      const to: Vec3 = [focus[0] + Math.cos(a) * wide, 0, focus[2] + Math.sin(a * 1.3) * wide * 0.7];
      const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
      const color = mix3([0.7, 0.78, 0.9], [tint[0] * 1.6, tint[1] * 1.6, tint[2] * 1.6], i % 2 ? 0.75 : 0.2);
      for (const [side, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        v.a_pos.push(from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t);
        v.a_nor.push(...d);
        v.a_uv.push(side, t);
        v.a_a.push(t ? 6.5 : 0.7);
        v.a_b.push(...color, 0);
      }
    });
    beams.update(Object.fromEntries(Object.entries(v).map(([k, a]) => [k, new Float32Array(a)])), v.a_a.length);
    r.f("u_beam", 1);
    r.f("u_alpha", lerp(0.2, 0.11, clamp(cur)) + cheer * 0.1);
    beams.draw();
  }

  let benchUp = 0;
  let tilesUp = 0;
  let costs: number[] = [];
  let sharper: { quality: number; took: number } | null = null;
  let tuned = false;
  const ratio = () => Math.min(window.devicePixelRatio || 1, small ? 2 : 1.75);

  return {
    canvas,
    stops: SHOTS.length,
    resize(w: number, h: number) {
      size = { w, h };
    },
    /** what the text leaves free of the screen at each stop, in pixels */
    leave(rooms: { l: number; r: number; t: number; b: number }[]) {
      free = rooms;
    },
    /** `to`: where the reader is, 2.4 being on the way from the third stop to the fourth; `held`: how far through that stop, 0 to 1 */
    frame(dt: number, to: number, held: number) {
      const step = Math.min(dt, 0.2);
      time += step;
      cur = still ? Math.round(to) : cur + (to - cur) * ease(4.2, step);
      if (Math.abs(cur - to) < 0.0005) cur = to;
      hold = still ? 0.5 : lerp(hold, held, ease(4, step));
      const now = Math.round(cur);
      sinceActive = now === active ? sinceActive + step : 0;
      active = now;
      const near = Math.abs(cur - active) < 0.42;
      const go = (v: number, on: boolean, rate: number) => (still ? (on ? 1 : 0) : clamp(v + (on ? step * rate : -step * rate * 1.6)));
      for (const c of cards) c.up = go(c.up, near && c.stop === active && (still || sinceActive > c.wait), 1.35);
      benchUp = go(benchUp, near && active === stop("team") && (still || sinceActive > 0.5), 1.6);
      tilesUp = go(tilesUp, near && active === stop("transfers") && (still || sinceActive > 0.5), 0.9);
      screenDown = go(screenDown, near && active === stop("deadline"), 0.75);
      if (screenDown > 0 && clock !== timeLeft()) {
        clock = timeLeft();
        board.again();
      }
      moveBall(step);
      moveCamera(step);
      render();
      // a slow machine gets fewer pixels, never a slow page
      if (!slow && !tuned) costs.push(dt);
      if (costs.length === 45) {
        const typical = costs.toSorted((a, b) => a - b)[22];
        costs = [];
        if (sharper && typical > sharper.took * 0.9) {
          // fewer pixels changed nothing: the screen itself is held back, by a battery saver for one
          quality = sharper.quality;
          tuned = true;
        } else if (typical > 0.026 && quality > 0.4) {
          sharper = { quality, took: typical };
          quality = Math.max(0.4, quality * 0.75);
        } else sharper = null;
      }
    },
    /** where each label points, on the screen; empty while the camera is on its way */
    labels(): { stop: number; at: Record<string, { x: number; y: number }> } {
      const arrived = still || (Math.abs(cur - active) < 0.2 && sinceActive > 0.55);
      const spots = arrived ? anchors()[active] : {};
      return { stop: arrived ? active : -1, at: Object.fromEntries(Object.entries(spots).flatMap(([id, p]) => (project(vp, p, size.w, size.h) ? [[id, project(vp, p, size.w, size.h)!]] : []))) };
    },
    /** look closer at what an open word is about; null to step back */
    focusOn(word: string | null) {
      zoomOn = word ? (anchors()[active][word] ?? null) : null;
    },
    shoot() {
      if (active === stop("live")) kick = shot();
    },
    look(dx: number, dy: number, held: boolean) {
      drag = { yaw: clamp(drag.yaw - dx * 0.0055, -0.9, 0.9), pitch: clamp(drag.pitch + dy * 0.003, -0.2, 0.35), held };
    },
    pointer(x: number, y: number) {
      if (!still) point = { x, y };
    },
    dispose() {
      gone = true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
    load: () => cards.forEach(picture),
    /** without a graphics card, a scene where only the light still moves is drawn a few times a second */
    get resting() {
      return slow && !drag.held && sinceActive > 2.5 && (!kick || sinceGoal() > 3);
    },
    get debug() {
      return { cur, active, quality, slow, eye };
    },
  };

  /** the points of the stadium the labels hang from, stop by stop */
  function anchors(): Record<string, Vec3>[] {
    const top = (c: Card | undefined, x = 0): Vec3 => (c ? apply(place(c.at, c.yaw, c.scale), [x, CARD.h + 0.2, 0]) : [0, 2, 0]);
    const of = (k: number) => cards.filter((c) => c.stop === k);
    const eleven = of(1);
    const best = eleven.reduce((a, b) => (Number(b.value) > Number(a.value) ? b : a), eleven[0]);
    const [first, left, right] = of(2);
    const a = rad(-14);
    return [
      {},
      { "fpl-id": top(eleven[0]), projected: top(best), bench: [bench[1][0] + 1, 0.3, bench[1][2] + 0.9] },
      { doubled: top(first), template: top(left), haul: top(right) },
      { xg: bestShot ? bestShot.path(0.55) : [50, 3, 0], "free-transfer": [35, 1.35, -0.12], fixtures: [32.2, 0.75, 2] },
      { deadline: [Math.sin(a) * 5.7 - 3 * Math.cos(a), 15.7, Math.cos(a) * 5.7 + 3 * Math.sin(a)], fresh: [Math.sin(a) * 5.7 + 3.4 * Math.cos(a), 15.7, Math.cos(a) * 5.7 - 3.4 * Math.sin(a)], chips: [-4 * Math.cos(a) + 5.5 * Math.sin(a), 7.4, 4 * Math.sin(a) + 5.5 * Math.cos(a)] },
      { points: [52.5, 2.5, 0], bonus: [52.5, 2.5, -3.66], "mini-league": [52.5, 2.5, 3.66] },
    ];
  }
}
