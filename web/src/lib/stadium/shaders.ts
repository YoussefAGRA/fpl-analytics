// What each part of the stadium looks like. Colours are written as they appear on the screen. The light of the scene
// is `u_tint` (the club's colour, lib/color.ts) around `u_focus` (what the camera is looking at).

const SCENE = `
uniform vec3 u_eye, u_tint, u_focus;
uniform float u_time;
// the night takes over with distance
vec3 haze(vec3 c, vec3 p) { return mix(u_tint * .05, c, exp(-distance(p, u_eye) * .0055)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

const BODY_VERTEX = `
in vec3 a_pos, a_nor; in vec2 a_uv;
uniform mat4 u_vp, u_model;
out vec3 v_p, v_n, v_l; out vec2 v_uv;
void main() {
  vec4 p = u_model * vec4(a_pos, 1);
  v_p = p.xyz; v_n = mat3(u_model) * a_nor; v_l = a_pos; v_uv = a_uv;
  gl_Position = u_vp * p;
}`;

export const GROUND = {
  vertex: BODY_VERTEX,
  fragment: `${SCENE}
in vec3 v_p, v_n, v_l; in vec2 v_uv; out vec4 o;
uniform float u_pool;
float line(float d, float w) { float a = fwidth(d) + 1e-4; return (1. - smoothstep(w - a, w + a, abs(d))) * min(1., w * 2.2 / a); }
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
void main() {
  vec2 p = v_p.xz; vec2 a = abs(p);
  float far = distance(v_p, u_eye);
  // mown bands one way, fainter ones across
  float w = fwidth(p.x) * .6 + .02;
  float band = smoothstep(-w, w, sin(p.x * 3.14159 / 5.25) * 1.67) * .8 + smoothstep(-w, w, sin(p.y * 3.14159 / 5.667) * 1.8) * .2;
  vec3 grass = mix(vec3(.028, .150, .088), vec3(.046, .215, .130), band);
  float fine = exp(-far * .055);
  grass *= 1. + fine * ((noise(p * 26.) - .5) * .75 + (noise(p * vec2(70., 9.)) - .5) * .6) + (noise(p * .35) - .5) * .22;
  // the markings
  float outside = box(p, vec2(52.5, 34.));
  vec2 g = vec2(52.5 - a.x, p.y); // from the nearest goal line
  float m = line(outside, .07);
  if (outside < .2) {
    m = max(m, line(p.x, .07));
    m = max(m, line(length(p) - 9.15, .07));
    m = max(m, 1. - smoothstep(.16, .22, length(p)));
    m = max(m, line(box(g - vec2(8.25, 0), vec2(8.25, 20.16)), .07));
    m = max(m, line(box(g - vec2(2.75, 0), vec2(2.75, 9.16)), .07));
    m = max(m, 1. - smoothstep(.13, .19, length(g - vec2(11., 0))));
    if (g.x > 16.5) m = max(m, line(length(g - vec2(11., 0)) - 9.15, .07));
    m = max(m, line(length(a - vec2(52.5, 34.)) - 1., .06));
  }
  vec3 c = mix(grass, vec3(.86, .92, .90) * (.8 + .2 * noise(p * 14.)), m * .85);
  // past the touchlines, the dark surround
  c = mix(c, vec3(.022, .036, .034), smoothstep(3.4, 3.7, outside));
  float d = distance(p, u_focus.xz);
  float pool = exp(-d * d / (u_pool * u_pool));
  c *= .34 + 1.15 * pool + .18 * exp(-d * d / 3600.);
  c += u_tint * (.05 + .16 * pool) * (.5 + grass.g * 2.);
  o = vec4(haze(c, v_p), 1);
}`,
};

/** the stands: a_uv is metres along the row and up the slope, a_a tells seats (0), walls (1), roof (2), light strip (3) */
export const STAND = {
  vertex: `
in vec3 a_pos; in vec2 a_uv; in float a_a; uniform mat4 u_vp; out vec3 v_p; out vec2 v_uv; out float v_k;
void main() { v_p = a_pos; v_uv = a_uv; v_k = a_a; gl_Position = u_vp * vec4(a_pos, 1); }`,
  fragment: `${SCENE}
in vec3 v_p; in vec2 v_uv; in float v_k; out vec4 o;
void main() {
  float far = distance(v_p, u_eye);
  vec3 c;
  if (v_k < .5) {
    float row = mix(.5 + .5 * cos(v_uv.y * 7.66), .5, smoothstep(50., 130., far));
    float s = abs(fract(v_uv.x / 11.) - .5);
    float stair = smoothstep(.452, .458, s);
    c = vec3(.030, .032, .040) + row * .030 + stair * .045;
    c += u_tint * (.05 + .06 * row);
    c *= .55 + .9 * smoothstep(40., 2., v_p.y);
  } else if (v_k < 1.5) {
    c = vec3(.026, .028, .034) + u_tint * .05;
  } else if (v_k < 2.5) {
    float beam = smoothstep(.44, .47, abs(fract(v_uv.x / 9.) - .5)) + smoothstep(.46, .48, abs(fract(v_uv.y / 6.) - .5)) * .6;
    c = vec3(.018, .019, .024) + beam * .035 + vec3(.10, .11, .13) * exp(-v_uv.y * .16);
  } else {
    c = vec3(.75, .82, .95);
  }
  o = vec4(haze(c, v_p), 1);
}`,
};

/** everyone in the stands is one point: a head and shoulders, jumping when the ball goes in, a phone lit here and there */
export const CROWD = {
  vertex: `${SCENE}
in vec3 a_pos; in float a_a; uniform mat4 u_vp; uniform float u_px, u_cheer; out vec3 v_c, v_k; out float v_flash;
void main() {
  vec3 p = a_pos;
  p.y += abs(sin(u_time * 5.5 + a_a * 47.)) * u_cheer * .55 + sin(u_time * .9 + a_a * 80.) * .03;
  gl_Position = u_vp * vec4(p, 1);
  float w = gl_Position.w;
  gl_PointSize = clamp(u_px * .74 / w, 1.4, 90.);
  if (w < 7.) gl_Position = vec4(2, 2, 2, 1); // nobody stands up in front of the camera
  float h = hash(vec2(a_a * 91.7, 3.1)), k = hash(vec2(a_a * 17.3, 9.2));
  vec3 cloth = h < .38 ? u_tint * (.55 + k * .7) : mix(vec3(.10, .11, .14), vec3(.46, .48, .54), k * k);
  v_c = haze(cloth * (.30 + .55 * smoothstep(38., 0., p.y)) * (1. + u_cheer * .6), p);
  v_k = vec3(h, k, u_cheer * step(.45, hash(vec2(a_a * 57.1, 2.2))));
  v_flash = step(1. - .0016 - u_cheer * .02, hash(vec2(a_a * 31.1, floor(u_time * 7. + a_a * 10.))));
}`,
  fragment: `
in vec3 v_c, v_k; in float v_flash; out vec4 o;
void main() {
  vec2 q = gl_PointCoord; float x = abs(q.x - .5);
  if (v_flash > .5) { if (length(q - vec2(.5, .4)) > .17) discard; o = vec4(1); return; }
  float head = length((q - vec2(.5, .34)) * vec2(1.12, .92)) - .125;
  float body = length(vec2(max(x - .13, 0.), max(.66 - q.y, 0.))) - .17;
  // arms in the air for a goal
  float arm = v_k.z > .3 ? max(abs(x - .25 - (.5 - q.y) * .12) - .045, max(.10 - q.y, q.y - .6)) : 1.;
  float d = min(min(head, body), arm), soft = max(fwidth(q.y), .01);
  if (d > soft) discard;
  vec3 skin = mix(vec3(.17, .11, .085), vec3(.44, .32, .26), v_k.y) * .75;
  vec3 c = head < 0. ? (q.y < .29 + .03 * sin(v_k.x * 50.) ? skin * .22 : skin) : v_c * (1.12 - .55 * smoothstep(.45, 1., q.y));
  o = vec4(c, clamp(.5 - d / soft, 0., 1.));
}`,
};

/** cards, posts, tokens, the screen: u_kind 0 plain, 1 card, 2 screen, 3 token, 4 the boards. a_uv.x tells the face: 0–1 front, 2–3 back, below 0 the edge */
export const SOLID = {
  vertex: BODY_VERTEX,
  fragment: `${SCENE}
in vec3 v_p, v_n, v_l; in vec2 v_uv; out vec4 o;
uniform sampler2D u_tex, u_back; uniform vec3 u_color; uniform float u_kind, u_dim, u_sheen; uniform vec2 u_scroll;
void main() {
  vec3 n = normalize(v_n), v = normalize(u_eye - v_p);
  if (dot(n, v) < 0.) n = -n;
  vec3 l = normalize(vec3(.35, .9, .3) + v * .6);
  float light = .5 + .6 * max(dot(n, l), 0.);
  float shine = pow(max(dot(n, normalize(l + v)), 0.), 50.);
  vec3 c = u_color * light + shine * .4;
  if (u_kind > 3.5) {
    // the advertising boards run past, like any perimeter screen
    c = texture(u_tex, vec2(-v_uv.x * u_scroll.y + u_scroll.x, v_uv.y)).rgb * .9 + u_tint * .10;
  } else if (u_kind > .5 && v_uv.x > -.5) {
    bool back = v_uv.x > 1.5;
    vec4 t = back ? texture(u_back, v_uv - vec2(2, 0)) : texture(u_tex, v_uv);
    if (u_kind < 1.5) {
      // light runs across the face as the camera moves round it
      float b = v_uv.x * .7 + v_uv.y - .85 - u_sheen + dot(normalize(cross(vec3(0, 1, 0), n)), v) * 1.3;
      c = t.rgb * (.94 + .12 * light) + (exp(-b * b * 26.) * .20 + exp(-(b + .3) * (b + .3) * 160.) * .10);
    } else if (u_kind < 2.5) {
      vec2 px = fract(v_uv * vec2(176., 96.)) - .5;
      float grid = mix(1. - dot(px, px) * .9, .85, clamp(fwidth(v_uv.x) * 176. * 1.6, 0., 1.));
      c = t.rgb * 1.35 * grid;
    } else {
      c = t.rgb * (.55 + .7 * light) + shine * .4;
    }
  } else if (u_kind > 2.5) {
    float tick = step(.5, fract(atan(v_l.x, v_l.y) / 6.28318 * 12.));
    c = mix(u_color * .5, vec3(.92), tick) * light;
  } else if (u_kind > .5) {
    c = mix(u_color, vec3(1), .32) * (.45 + .75 * light) + shine * .6;
  }
  o = vec4(haze(c * u_dim, v_p), 1);
}`,
};

/** a player's cut-out standing just in front of the card, lit from behind by the club's colour */
export const PHOTO = {
  vertex: `
in vec2 a_uv; uniform mat4 u_vp, u_model; uniform vec4 u_rect; uniform vec3 u_crop; out vec2 v_uv; out vec2 v_q;
void main() {
  v_q = a_uv; v_uv = vec2(mix(u_crop.x, u_crop.y, a_uv.x), a_uv.y);
  gl_Position = u_vp * u_model * vec4(mix(u_rect.x, u_rect.z, a_uv.x), mix(u_rect.y, u_rect.w, a_uv.y), u_crop.z, 1);
}`,
  fragment: `
in vec2 v_uv, v_q; out vec4 o; uniform sampler2D u_tex; uniform vec3 u_color; uniform float u_dim;
void main() {
  vec4 t = texture(u_tex, v_uv);
  float rim = t.a * (2. - texture(u_tex, v_uv + vec2(.014, .006)).a - texture(u_tex, v_uv - vec2(.014, -.006)).a);
  float a = smoothstep(.0, .24, v_q.y);
  o = vec4((t.rgb * u_dim * 1.04 + (u_color * .8 + .25) * rim * .55), t.a) * a;
}`,
};

/** the gameweek in letters as tall as a house: the same text drawn layer behind layer */
export const LETTERS = {
  vertex: `
in vec2 a_uv; uniform mat4 u_vp, u_model; uniform vec3 u_size; uniform float u_layers;
out vec2 v_uv; out vec3 v_p; out float v_k;
void main() {
  v_uv = a_uv; v_k = float(gl_InstanceID) / (u_layers - 1.);
  vec4 p = u_model * vec4((a_uv.x - .5) * u_size.x, a_uv.y * u_size.y, (.5 - v_k) * u_size.z, 1);
  v_p = p.xyz; gl_Position = u_vp * p;
}`,
  fragment: `${SCENE}
in vec2 v_uv; in vec3 v_p; in float v_k; out vec4 o; uniform sampler2D u_tex;
void main() {
  float a = texture(u_tex, v_uv).a; a = clamp((a - .5) / max(fwidth(a), .02) + .5, 0., 1.);
  if (a < .05) discard;
  vec3 c = v_k < .01 ? mix(vec3(.86, .88, .93), vec3(1.04), smoothstep(0., 7., v_p.y)) : mix(u_tint * 1.15 + .10, u_tint * .25, v_k) * (.45 + .06 * v_p.y);
  o = vec4(haze(c, v_p), a);
}`,
};

export const BALL = {
  vertex: BODY_VERTEX,
  fragment: `${SCENE}
in vec3 v_p, v_n, v_l; in vec2 v_uv; out vec4 o; uniform vec3 u_faces[32];
void main() {
  // the face of a football a direction falls on: 12 pentagons, 20 hexagons
  vec3 q = normalize(v_l); float a = 0., b = 0.; int face = 0;
  for (int i = 0; i < 32; i++) {
    float d = dot(q, u_faces[i]) * (i < 12 ? 1. : 1.0265);
    if (d > a) { b = a; a = d; face = i; } else if (d > b) b = d;
  }
  vec3 n = normalize(v_n), v = normalize(u_eye - v_p), l = normalize(vec3(.3, .9, .2) + v * .5);
  float seam = smoothstep(.002, .014, a - b);
  vec3 c = (face < 12 ? vec3(.035) : vec3(.96)) * mix(.45, 1., seam) * (.35 + .75 * max(dot(n, l), 0.));
  c += pow(max(dot(n, normalize(l + v)), 0.), 40.) * .45 + u_tint * pow(1. - max(dot(n, v), 0.), 3.) * .8;
  o = vec4(haze(c, v_p), 1);
}`,
};

/** the net: every cord bends around where the ball hit it (a_a: how free the cord is to move) */
export const NET = {
  vertex: `
in vec3 a_pos; in float a_a; uniform mat4 u_vp; uniform vec3 u_hit; uniform float u_bulge; out float v_a;
void main() {
  vec3 p = a_pos; vec2 d = p.yz - u_hit.yz;
  float k = u_bulge * a_a * exp(-dot(d, d) * .85);
  p.x += k; v_a = .30 + min(abs(k), .7) * .6;
  gl_Position = u_vp * vec4(p, 1);
}`,
  fragment: `in float v_a; out vec4 o; void main() { o = vec4(vec3(v_a), v_a); }`,
};

/** lines of light: shots flying to the goal, beams from the roof. a_nor is the direction, a_uv side and way along, a_a width, a_b colour and delay */
export const RIBBON = {
  vertex: `
in vec3 a_pos, a_nor; in vec2 a_uv; in float a_a; in vec4 a_b; uniform mat4 u_vp; uniform vec3 u_eye; out vec2 v_uv; out vec4 v_b;
void main() {
  v_uv = a_uv; v_b = a_b;
  vec3 side = normalize(cross(a_nor, u_eye - a_pos));
  gl_Position = u_vp * vec4(a_pos + side * a_uv.x * a_a, 1);
}`,
  fragment: `
in vec2 v_uv; in vec4 v_b; out vec4 o; uniform float u_draw, u_beam, u_alpha;
void main() {
  float across = 1. - abs(v_uv.x);
  if (u_beam > .5) { o = vec4(v_b.rgb * across * across * pow(1. - v_uv.y, 1.4) * u_alpha, 0); return; }
  float head = (u_draw - v_b.a) * 1.6; // how far along this shot has got
  if (v_uv.y > head) discard;
  float a = smoothstep(0., .5, across) * (.30 + .7 * exp(-(head - v_uv.y) * 4.)) * u_alpha;
  o = vec4(v_b.rgb * a, a * .6);
}`,
};

/** glows, lamps, pools of light and shadows on the grass. a_uv corner, a_nor size and kind, a_b colour (alpha 0 adds light, 1 covers) */
export const SPRITE = {
  vertex: `
in vec3 a_pos, a_nor; in vec2 a_uv; in vec4 a_b; uniform mat4 u_vp; uniform vec3 u_right, u_up; out vec2 v_uv; out vec4 v_b; out float v_k;
void main() {
  v_uv = a_uv; v_b = a_b; v_k = a_nor.z;
  vec2 s = a_uv * a_nor.xy;
  vec3 p = a_pos + (v_k > 2.5 ? vec3(s.x, 0, s.y) : u_right * s.x + u_up * s.y);
  gl_Position = u_vp * vec4(p, 1);
}`,
  fragment: `
in vec2 v_uv; in vec4 v_b; in float v_k; out vec4 o;
void main() {
  float r = length(v_uv), a;
  if (v_k < .5) a = exp(-r * r * 5.) - .0067;                       // a glow
  else if (v_k < 1.5) a = exp(-r * r * 60.) * 1.6 + exp(-r * 6.) * .5 * (1. - r); // a lamp
  else if (v_k < 2.5) a = exp(-v_uv.y * v_uv.y * 40.) * pow(max(0., 1. - abs(v_uv.x)), 3.); // a streak
  else if (v_k < 3.5) a = exp(-r * r * 4.5) - .011;                  // light or shadow on the grass
  else a = 1. - smoothstep(.84, .92, r) * 1.;                        // a disc on the grass
  a = max(a, 0.);
  o = vec4(v_b.rgb * a, a * v_b.a);
}`,
};

/** paper falling after a goal: a_a the seed of each piece */
export const PAPER = {
  vertex: `${SCENE}
in float a_a; uniform mat4 u_vp; uniform float u_since, u_px; uniform vec3 u_hit; out vec4 v_c; out float v_r;
void main() {
  float h = hash(vec2(a_a, 1.7)), k = hash(vec2(a_a, 5.3)), j = hash(vec2(a_a, 8.9));
  float t = u_since * (.8 + .4 * j), up = 5. + 7. * k, slow = 1. - exp(-1.6 * t);
  vec3 p = u_hit + vec3(cos(h * 6.283) * 5. * slow - 2. * slow, up * slow * .75 - 1.5 * t, sin(h * 6.283) * 7. * slow);
  p.xz += vec2(sin(t * 3. + h * 20.), cos(t * 2.6 + k * 20.)) * .22;
  gl_Position = u_vp * vec4(p, 1);
  gl_PointSize = clamp(u_px * (.07 + .07 * k) / gl_Position.w, 1., 26.);
  float side = abs(sin(t * 6. + h * 30.));
  v_r = side; v_c = vec4((j < .5 ? u_tint * 1.5 + .12 : vec3(.95)) * (.5 + .5 * side), 1) * smoothstep(4.2, 2.6, u_since) * step(.03, p.y) * step(0., u_since);
}`,
  fragment: `in vec4 v_c; in float v_r; out vec4 o; void main() { if (abs(gl_PointCoord.y - .5) > .12 + .38 * v_r) discard; o = v_c; }`,
};
