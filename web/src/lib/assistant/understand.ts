// How the assistant reads a question (lot 20), entirely in the browser: first who and what it is about (players,
// clubs, prices, gameweeks), then what is being asked, with the small model trained in engine/fpl_edge/assistant.
// No runtime imports: the training script and the tests run this very file.

export type Named = { id: number; name: string; first: string; last: string; own: number };
export type NamedClub = { code: number; name: string; short: string };
export type PosName = "GKP" | "DEF" | "MID" | "FWD";
export type ChipKey = "wildcard" | "freehit" | "bboost" | "3xc";
export type Lang = "en" | "fr";

/** the trained model, as engine/fpl_edge/assistant/train.py writes it */
export type Model = {
  labels: string[];
  /** hashed features -> hidden units -> labels; every matrix is int8, base64, with one scale per matrix */
  buckets: number;
  hidden: number;
  w1: string;
  s1: number;
  b1: number[];
  w2: string;
  s2: number;
  b2: number[];
  /** words seen in training: never taken for a misspelt name */
  words: string[];
};

export type Reading = {
  /** the question with its names and numbers hidden, as the model reads it */
  masked: string;
  players: number[];
  /** other players who answer to the same name */
  namesakes: Record<number, number[]>;
  clubs: number[];
  pos: PosName | null;
  money: number | null;
  gw: number | null;
  nextWeek: boolean;
  chip: ChipKey | null;
  hit: number | null;
};

const LETTERS: Record<string, string> = { ø: "o", Ø: "O", ß: "ss", æ: "ae", Æ: "AE", đ: "d", Đ: "D", ł: "l", Ł: "L", ı: "i", ð: "d", þ: "th", œ: "oe" };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[øØßæÆđĐłŁıðþœ]/g, (c) => LETTERS[c]);
const words = (s: string): string[] => plain(s).toLowerCase().match(/[a-z0-9]+/g) ?? [];

/* ---------- names ---------- */

type Hit = { id: number; score: number };
export type Index = { alias: Map<string, Hit[]>; clubs: Map<string, number>; shorts: Map<string, number>; fuzzy: [string, Hit[]][]; common: Set<string> };

/** what people call them, when it is not in the name */
const NICK: Record<string, string> = { vvd: "van dijk", mgw: "gibbs white", dcl: "calvert lewin", szobo: "szoboszlai", taa: "alexander arnold", kdb: "de bruyne", kdh: "dewsbury hall", jp: "joao pedro", gyok: "gyokeres" };
const CLUB: Record<string, string[]> = {
  ARS: ["gunners"], AVL: ["villa", "aston villa"], BHA: ["brighton"], BOU: ["bournemouth"], BRE: ["brentford"], BUR: ["burnley"], CHE: ["chelsea"], COV: ["coventry"],
  CRY: ["palace", "crystal palace"], EVE: ["everton"], FUL: ["fulham"], HUL: ["hull"], IPS: ["ipswich"], LEE: ["leeds"], LEI: ["leicester"], LIV: ["liverpool"],
  MCI: ["man city", "manchester city", "city"], MUN: ["man united", "manchester united", "man utd", "man u", "united"], NEW: ["newcastle"],
  NFO: ["forest", "nottingham forest", "nottingham", "nott m forest"], SOU: ["southampton"], SUN: ["sunderland"], TOT: ["spurs", "tottenham"], WHU: ["west ham"], WOL: ["wolves", "wolverhampton"],
};
/** surnames that are also everyday words: taken for a player only with a capital letter */
const EVERYDAY = ["white", "young", "long", "wood", "gray", "burn", "king", "cook", "best", "will", "may", "son", "tel", "cho", "cash", "pope", "bard", "john", "rose", "love", "day", "ben", "max", "but", "sa", "bah", "pau", "obi", "wright", "price", "moore", "bell", "field", "potter", "justin"];

export function buildIndex(players: Named[], clubs: NamedClub[], model: Pick<Model, "words">): Index {
  const alias = new Map<string, Hit[]>();
  const add = (parts: string[], p: Named, weight: number) => {
    const key = parts.join(" ");
    if (key.replace(/ /g, "").length < 3) return;
    const list = alias.get(key) ?? [];
    const score = (p.own + 1) * weight;
    const old = list.find((h) => h.id === p.id);
    if (old) old.score = Math.max(old.score, score);
    else list.push({ id: p.id, score });
    alias.set(key, list);
  };
  for (const p of players) {
    const [name, first, last] = [words(p.name), words(p.first), words(p.last)];
    // "B.Fernandes": an initial, then the surname
    const surname = name.length > 1 && name[0].length === 1 && /^\p{Lu}\./u.test(p.name) ? name.slice(1) : name;
    add(name, p, 1);
    if (name.length > 1) add([name.join("")], p, 1);
    add(surname, p, 0.8);
    add(last, p, 0.8);
    if (first.length) {
      for (const tail of [last, surname, last.slice(-1), last.slice(0, 1)]) if (tail.length) add([first[0], ...tail], p, 1);
      add([first[0]], p, 0.1);
    }
    if (last.length) add(last.slice(-1), p, 0.4);
    for (const w of surname.length > 1 ? surname : []) if (w.length >= 5) add([w], p, 0.4);
  }
  for (const [nick, full] of Object.entries(NICK)) if (alias.has(full)) alias.set(nick, alias.get(full)!);
  for (const list of alias.values()) list.sort((a, b) => b.score - a.score || a.id - b.id);

  const names = new Map<string, number>();
  const shorts = new Map<string, number>();
  for (const c of clubs) {
    shorts.set(c.short, c.code);
    for (const a of [words(c.name).join(" "), ...(CLUB[c.short] ?? [])]) names.set(a, c.code);
  }
  const common = new Set([...model.words, ...EVERYDAY]);
  const fuzzy = [...alias].filter(([k, list]) => k.replace(/ /g, "").length >= 5 && list[0].score >= 0.4);
  return { alias, clubs: names, shorts, fuzzy, common };
}

/** letters to change, add, drop or swap to turn one word into the other, given up after `max` */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let [before, prev] = [[] as number[], Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
    }
    if (Math.min(...row) > max) return max + 1;
    [before, prev] = [prev, row];
  }
  return prev[b.length];
}

/* ---------- the rest of the question ---------- */

const POS: [PosName, RegExp][] = [
  ["GKP", /\b(gk|gkp|gks|goal ?keepers?|keepers?|gardiens?|goal)\b/],
  ["DEF", /\b(def|defs|defender?s?|defenders?|defence|defense|defenseurs?|full ?backs?)\b/],
  ["MID", /\b(mid|mids|midfielders?|midfield|milieux?|milieu de terrain)\b/],
  ["FWD", /\b(fwds?|forwards?|strikers?|attackers?|attaquants?|avant centres?|buteurs?|up front|pointe)\b/],
];
const CHIP: [ChipKey, RegExp][] = [
  ["wildcard", /\b(wild ?cards?|wildcard(er|ing)|wc|jokers?)\b/],
  ["freehit", /\b(free ?hits?|fh)\b/],
  ["bboost", /\b(bench ?boost(ing)?|bb)\b/],
  ["3xc", /\b(triple capt?ain|triple capitaine|triple cap|tc|3xc)\b/],
];
const NUM = "(\\d+(?:[.,]\\d+)?)";
const value = (s: string) => Number(s.replace(",", "."));

/** The question without its names and numbers, and what they were. */
export function read(text: string, index: Index): Reading {
  const out: Reading = { masked: "", players: [], namesakes: {}, clubs: [], pos: null, money: null, gw: null, nextWeek: false, chip: null, hit: null };
  const budget = (v: string) => {
    out.money = value(v);
    return " xmoney ";
  };
  const s = plain(text)
    .replace(/[’`´]/g, "'")
    .replace(/(^|[^\p{L}\p{N}])[-–−]\s?(4|8|12|16)(?![\d.,])/gu, (_, before, n) => {
      out.hit = Number(n);
      return `${before} xhit `;
    })
    .replace(new RegExp(`[£€]\\s?${NUM}\\s?(?:m|millions?)?(?![a-z0-9])`, "gi"), (_, v) => budget(v))
    .replace(new RegExp(`(?<![\\d.,])${NUM}\\s?(?:m|mil|mill|millions?|mio|£|€)(?![a-z0-9])`, "gi"), (_, v) => budget(v))
    .replace(new RegExp(`\\b(under|below|less than|up to|max|budget(?: de)?|moins de|en dessous de|en-dessous de|jusqu'a)\\s${NUM}(?!\\s?(?:%|percent|pour|points|pts|\\d))`, "gi"), (all, word, v) =>
      value(v) >= 3.5 && value(v) <= 17 ? `${word}${budget(v)}` : all,
    )
    .replace(/\b(gw|gameweek|game week|journee|week|j)\s?(\d{1,2})\b/gi, (_, word, n) => {
      out.gw = Number(n);
      return ` ${/^j/i.test(word) ? "journee" : "gw"} xnum `;
    })
    .replace(new RegExp(`(?<![\\p{L}\\d])${NUM}(?![\\p{L}\\d])`, "gu"), " xnum ");

  // names: the longest match first, exactly as written, then with a slip of the finger
  const raw = s.match(/[\p{L}\p{N}]+/gu) ?? [];
  const low = raw.map((w) => w.toLowerCase());
  const mask: (string | null)[] = low.map(() => null);
  const joins = /^(or|ou|vs|v|et|and|to|for|contre|in|out|is|est)$/;
  const looksLikeAName = (i: number) => /^\p{Lu}/u.test(raw[i]) && (i > 0 || raw.length === 1 || joins.test(low[1] ?? ""));
  const take = (i: number, n: number, list: Hit[]) => {
    if (!out.players.includes(list[0].id)) out.players.push(list[0].id);
    const others = list.slice(1).filter((h) => h.score > 0.5).map((h) => h.id);
    if (others.length) out.namesakes[list[0].id] = others.slice(0, 3);
    mask[i] = "xplayer";
    for (let k = 1; k < n; k++) mask[i + k] = "";
  };
  const free = (i: number, n: number) => mask.slice(i, i + n).every((m) => m === null) && i + n <= low.length;
  for (let n = 4; n >= 1; n--) {
    for (let i = 0; i + n <= low.length; i++) {
      if (!free(i, n)) continue;
      const key = low.slice(i, i + n).join(" ");
      const club = index.clubs.get(key) ?? (n === 1 ? index.shorts.get(raw[i]) : undefined);
      const found = index.alias.get(key);
      if (club != null) {
        if (!out.clubs.includes(club)) out.clubs.push(club);
        mask[i] = "xclub";
        for (let k = 1; k < n; k++) mask[i + k] = "";
      } else if (found && (n > 1 || !index.common.has(key) || looksLikeAName(i))) take(i, n, found);
    }
  }
  for (let n = 2; n >= 1; n--) {
    for (let i = 0; i + n <= low.length; i++) {
      if (!free(i, n) || low.slice(i, i + n).some((w) => index.common.has(w) || /^x(num|money|hit)$/.test(w))) continue;
      const key = low.slice(i, i + n).join(" ");
      const size = key.length;
      if (size < 5) continue;
      const max = size >= 8 ? 2 : 1;
      let best: { d: number; list: Hit[] } | null = null;
      for (const [k, list] of index.fuzzy) {
        if (k[0] !== key[0]) continue;
        const d = distance(key, k, max);
        if (d <= max && (!best || d < best.d || (d === best.d && list[0].score > best.list[0].score))) best = { d, list };
      }
      // a slip in an everyday word is likelier than a slip in a name
      if (best && !(n === 1 && [...index.common].some((w) => w.length >= 5 && w[0] === key[0] && distance(key, w, 1) <= Math.min(1, best.d)))) take(i, n, best.list);
    }
  }
  const masked = low.map((w, i) => mask[i] ?? w).filter(Boolean).join(" ").replace(/\b(xplayer|xclub) s\b/g, "$1");
  out.masked = masked;
  // players in the order they were named
  out.pos = POS.find(([, re]) => re.test(masked))?.[0] ?? null;
  out.chip = CHIP.find(([, re]) => re.test(masked))?.[0] ?? null;
  out.nextWeek = /\b(next week|semaine prochaine|semaine d apres|week after)\b/.test(masked);
  return out;
}

/* ---------- the model ---------- */

/** FNV-1a, 32 bits: the same number in Python and here */
export function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** the words, the pairs of neighbours and the three- and four-letter pieces of each word */
export function features(masked: string, buckets: number): number[] {
  const w = masked.split(" ").filter(Boolean);
  const out = new Set<number>();
  const add = (f: string) => out.add(hash(f) % buckets);
  const edge = ["<s>", ...w, "</s>"];
  for (let i = 0; i < w.length; i++) {
    add(`w ${w[i]}`);
    if (/^x(player|club|num|money|hit)$/.test(w[i])) continue;
    const c = `<${w[i]}>`;
    for (const n of [3, 4]) for (let k = 0; k + n <= c.length; k++) add(`c ${c.slice(k, k + n)}`);
  }
  for (let i = 0; i + 1 < edge.length; i++) add(`b ${edge[i]} ${edge[i + 1]}`);
  add(`n ${Math.min(w.filter((x) => x === "xplayer").length, 3)}`);
  add(`l ${Math.min(w.length, 8)}`);
  return [...out].sort((a, b) => a - b);
}

export type Net = { model: Model; w1: Int8Array; w2: Int8Array };
const bytes = (b64: string) => Int8Array.from(atob(b64), (c) => c.charCodeAt(0));
export const wake = (model: Model): Net => ({ model, w1: bytes(model.w1), w2: bytes(model.w2) });

export type Guess = { label: string; p: number };

/** every label, the likeliest first */
export function guess(masked: string, { model: m, w1, w2 }: Net): Guess[] {
  const f = features(masked, m.buckets);
  const norm = 1 / Math.sqrt(f.length || 1);
  const h = m.b1.map((b, j) => {
    let x = 0;
    for (const i of f) x += w1[i * m.hidden + j];
    return Math.max(0, b + x * m.s1 * norm);
  });
  const z = m.b2.map((b, k) => h.reduce((x, v, j) => x + v * w2[j * m.labels.length + k] * m.s2, b));
  const top = Math.max(...z);
  const e = z.map((x) => Math.exp(x - top));
  const total = e.reduce((a, b) => a + b, 0);
  return m.labels.map((label, k) => ({ label, p: e[k] / total })).sort((a, b) => b.p - a.p);
}
