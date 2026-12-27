// Shapes of the JSON snapshots written by engine/fpl_edge/stages.py (export stage).

export type Pos = "GKP" | "DEF" | "MID" | "FWD";
export type Tone = "good" | "bad";
export type Chip = { label: string; tone: Tone; value?: number };

export type TeamMeta = {
  code: number;
  id: number;
  name: string;
  short: string;
  colors: { primary: string; secondary: string; glow: string };
  badge: string | null;
};

export type Meta = {
  generated_at: string;
  season: string;
  state: {
    season: string;
    current: number;
    current_finished: boolean;
    next: number;
    next_deadline: string;
    last_finished: number;
    n_events: number;
  };
  horizon: number[];
  deadlines: Record<string, string>;
  /** every gameweek left with its doubles and blanks (from lot 3; absent in older snapshots) */
  calendar?: SeasonCalendar;
  teams: TeamMeta[];
  shot_legend: { fields: string[]; outcome: string[]; body: string[]; situation: string[] };
  zones: Record<string, string>;
  rules: { scoring: Record<string, unknown>; squad: SquadRules };
  model: {
    n_sims: number;
    matchup_applied: boolean;
    dc: { mu: number; home: number; rho: number; matches: number };
    assist_factor: number;
    goal_factor: number;
    assist_factor_pos?: Record<string, number>;
    goal_factor_pos?: Record<string, number>;
    pen_conv: number;
    /** weight of the bookmakers' pre-deadline odds in a match's expected goals, and how many upcoming matches had odds */
    market_weight?: number;
    market_matches?: number;
  };
  coverage: {
    fotmob_matches: Record<string, number>;
    shots: Record<string, Record<string, number>>;
    players: number;
    seasons: string[];
  };
};

export type SquadRules = {
  squad_size: number;
  xi: number;
  club_limit: number;
  budget: number;
  max_extra_ft: number;
  positions: Record<Pos, { squad: number; min: number; max: number }>;
  chips: { name: string; start: number; stop: number }[];
};

export type PlayerRow = {
  id: number;
  code: number;
  name: string;
  first: string;
  last: string;
  team: number;
  pos: Pos;
  price: number;
  own: number;
  status: string;
  chance: number | null;
  news: string;
  photo: string | null;
  xp: number[];
  xp6: number | null;
  /** standard deviation of each week's simulated points (planner risk setting); absent before lot 2.2 */
  sd?: number[];
  /** Simulated probability of at least one goal or FPL assist this gameweek. */
  p_return?: number | null;
  p8: number | null;
  p10: number | null;
  p60: number | null;
  mins: number | null;
  pts: number;
  form: number;
  ep: number;
  minutes: number;
  npxg90: number | null;
  xa90: number | null;
  start: number | null;
  pen: number | null;
  flag: "undervalued" | "overvalued" | null;
  conf: "high" | "medium" | "low" | null;
  tin: number;
  tout: number;
  dprice: number;
};

export type Fx = { opp: number; home: boolean };
export type FdrFx = Fx & { xg_for: number; xg_against: number; cs: number; win: number; att: number; def: number };

export type Components = Record<
  "appearance" | "goals" | "assists" | "clean_sheet" | "conceded" | "saves" | "defcon" | "bonus" | "cards",
  number
>;

export type Projection = {
  gw: number;
  fixtures: Fx[];
  avail: number | null;
  xp: number;
  sd: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p8: number;
  p10plus: number;
  p15: number;
  pblank: number;
  mins: number;
  p_play: number;
  p60: number;
  comp: Components;
};

export type WindowStats = {
  games: number;
  apps: number;
  starts: number;
  minutes: number | null;
  points: number | null;
  goals: number | null;
  assists: number | null;
  npxg: number | null;
  xg: number | null;
  xa: number | null;
  n_shots: number | null;
  np_shots: number | null;
  np_goals: number | null;
  sot: number | null;
  blocked: number | null;
  woodwork: number | null;
  box_shots: number | null;
  head_shots: number | null;
  pen_shots: number | null;
  pen_goals: number | null;
  chances_created: number | null;
  box_touches: number | null;
  bonus: number | null;
  bps: number | null;
  cs: number | null;
  gc: number | null;
  defcon: number | null;
  saves: number | null;
  crosses_acc: number | null;
  crosses_att: number | null;
  aerials_won: number | null;
  aerials_att: number | null;
  xgot_sum: number | null;
  xgot_faced: number | null;
  goals_prevented: number | null;
  yc: number | null;
  mins_per_game: number;
  per90: Record<string, number | null>;
};

export type Shooting = {
  shots: number;
  goals: number;
  npxg: number;
  finishing: number;
  xg_per_shot: number | null;
  on_target_pct: number | null;
  blocked_pct: number | null;
  woodwork: number;
  conversion: number | null;
  box_share: number | null;
  head_share: number | null;
  sp_xg: number;
  xgot: number | null;
  xgot_shots: number;
  zones: { zone: string; shots: number; xg: number; goals: number }[];
  pens_taken: number;
  pens_scored: number;
};

/** [x, y, xg, outcome, body, situation, season(0 current / 1 previous), gw, xgot] */
export type ShotTuple = [number, number, number, number, number, number, number, number, number | null];

export type Game = {
  gw: number;
  opp: number;
  home: boolean;
  min: number;
  pts: number;
  g: number;
  a: number;
  npxg: number | null;
  xa: number | null;
  shots: number | null;
  bonus: number | null;
  cs: number | null;
  dc: number | null;
  sv: number | null;
  bt: number | null;
  kp: number | null;
  st: number | null;
};

export type SeasonLine = {
  season: string;
  apps: number;
  minutes: number | null;
  points: number | null;
  goals: number | null;
  assists: number | null;
  npxg: number | null;
  xa: number | null;
  cs: number | null;
  bonus: number | null;
  ppg: number | null;
  price_end: number | null;
};

export type Reason = { label: string; tone: Tone };

export type Profile = Omit<PlayerRow, "xp" | "xp6" | "p8" | "p10" | "p60" | "mins" | "pts" | "form" | "ep" | "minutes" | "npxg90" | "xa90" | "start" | "pen" | "flag" | "conf" | "tin" | "tout" | "dprice"> & {
  birth_date: string | null;
  projection: Projection[];
  hist: number[] | null;
  matchups: (Fx & { mult: number; reasons: Reason[] })[];
  windows: Record<"last3" | "last6" | "last10" | "season", WindowStats>;
  shooting: { season: Shooting; last_season: Shooting | null };
  shots: ShotTuple[];
  games: Game[];
  history: SeasonLine[];
  minutes_last10: number[];
  setpieces: { pen_order: number | null; corner_order: number | null; fk_order: number | null; pen_share: number | null };
  rates: Record<string, number | null> | null;
  value: {
    flag: "undervalued" | "overvalued" | null;
    confidence: string | null;
    windows_agree: number;
    proc_pct: number | null;
    chips: Chip[];
    windows: Record<string, { luck_pts: number | null; z: number | null; proc90: number | null; res90: number | null; minutes: number | null }>;
  } | null;
  radar?: { axes: { axis: string; value: number | null; pct: number | null; median: number | null }[]; peers: number; minutes: number; min_minutes: number };
  ep_fpl: number;
};

export type Indexed = { share: number; index: number; per_match: number };
export type Vulnerability = {
  matches: number;
  npxga_per_match: number;
  level_index: number;
  npxga_home: number;
  npxga_away: number;
  npxga_recent6: number;
  zones: Record<string, Indexed>;
  situations: Record<string, Indexed>;
  flanks: Record<string, Indexed>;
  headers: { share: number; index: number };
  keeper: { code: number; goals_prevented_per90: number | null; goals_prevented: number | null; save_pct: number; minutes: number } | null;
  league_npxga: number;
};

export type TeamRow = TeamMeta & {
  att: number;
  dfn: number;
  xg_for: number;
  xg_against: number;
  promoted: boolean;
  vuln: Vulnerability | null;
  chips: Chip[];
  form: { gw: number | null; opp: number; home: boolean; gf: number; ga: number; xgf: number | null; xga: number | null; res: "W" | "D" | "L" }[];
  fdr: { gw: number; fixtures: FdrFx[] }[];
};

export type TeamDetail = {
  code: number;
  conceded: ShotTuple[];
  matches: { gw: number | null; opp: number; home: boolean; gf: number; ga: number; xgf: number | null; xga: number | null }[];
};

export type Fixture = {
  gw: number;
  id: number;
  kickoff: string | null;
  home: number;
  away: number;
  xg_home: number;
  xg_away: number;
  p_home: number;
  p_draw: number;
  p_away: number;
  cs_home: number;
  cs_away: number;
  p_over25: number;
  /** the likeliest score of the likeliest result (lot 7); in older snapshots, the likeliest exact score (nearly always 1-1) */
  score: [number, number];
  /** from lot 7, absent in older snapshots: the model score's probability, the result it belongs to, and the
   * likeliest exact scores of the whole grid as [home goals, away goals, probability] */
  p_score?: number;
  pick?: "home" | "draw" | "away";
  top?: [number, number, number][];
  market: { p_home: number; p_draw: number; p_away: number; p_over25: number } | null;
};

export type Candidate = {
  id: number;
  code: number;
  xp: number;
  cap: number;
  p10: number;
  p50: number;
  p90: number;
  p8: number;
  p10plus: number;
  p15: number;
  pblank: number;
  p60: number;
  mins: number;
  pen: number | null;
  pen_share: number | null;
  own: number;
  kind: "template" | "balanced" | "differential";
  hist: number[];
  fixtures: Fx[];
  comp: Components;
};

export type CaptainBacktest = {
  gws: number;
  ours: number;
  bench: number;
  best: number;
  fplxp: number | null;
  fplxp_gws: number;
  ours_on_fplxp_gws: number | null;
  beat_bench: number;
  tie_bench: number;
  bench_kinds: Record<string, number>;
  by_season: { season: string; gws: number; ours: number; bench: number; best: number; bench_kind: string | null }[];
  cumulative: { season: string; gw: number; diff: number }[];
};

export type CaptainData = {
  gw: number;
  candidates: Candidate[];
  template_own: number;
  differential_own: number;
  most_captained_last: number | null;
  backtest: CaptainBacktest | null;
};

export type MatchupRow = { id: number; code: number; opp: number; mult: number; delta: number; xp: number; reasons: Reason[] };
export type ShotPattern = {
  shots: number; total: number; big: number; goals: number; xg: number; matches: number;
  mix: number; baseline: number;
};
export type TacticalFit = {
  channel: "six" | "box_c" | "box_l" | "box_r" | "edge" | "outside" | "open_header" | "break" | "set_header" | "set_other" | "direct_fk";
  player: ShotPattern; opponent: ShotPattern; supported: boolean;
};
export type VulnerabilityRow = {
  id: number; opp: number; home: boolean; index: number; rate: number; mult: number;
  /** Absent on older snapshots. Null means no measurable overlap. */
  tactical?: TacticalFit | null;
};
/** index is missing from snapshots published before lot 10 */
export type MatchupData = { gw: number; applied: boolean; rows: MatchupRow[]; index?: VulnerabilityRow[] };

export type ValueRow = {
  id: number;
  code: number;
  flag: "undervalued" | "overvalued";
  confidence: "high" | "medium" | "low";
  windows_agree: number;
  proc_pct: number | null;
  chips: Chip[];
  luck: Record<string, number | null>;
  z: Record<string, number | null>;
  proc90: number | null;
  res90: number | null;
  luck_p90: number | null;
  xp3: number;
  next: { gw: number; fixtures: FdrFx[] }[];
};

export type FlagStat = { flag: string; confidence?: string; n: number; change: number; future_ppa: number; trailing_ppa: number; improved: number };

export type ValueData = {
  rows: ValueRow[];
  scatter: { id: number; pos: Pos; proc90: number | null; res90: number | null; luck_p90: number | null; flag: string | null }[];
  rules: { under: Record<string, number>; over: Record<string, number>; min_minutes_last10: number };
  backtest: { by_flag: FlagStat[]; by_confidence: FlagStat[]; horizon_gws: number } | null;
};

export type Agg = { gws: number; n: number; mae: number; rmse: number; spearman: number; top10_actual: number; top20_overlap: number; bias: number };

export type BacktestData = {
  generated_at: string;
  methods: string[];
  reference: string[];
  n_sims?: number;
  seasons?: string[];
  /** weight of the bookmakers' odds in each season, chosen on the seasons before it */
  market_weights?: Record<string, number>;
  overall: Record<string, Record<string, Agg>>;
  paired: Record<string, Record<string, { gws: number; model: Agg; baseline: Agg; win_mae: number; win_rho: number }>>;
  by_season: Record<string, Record<string, Agg>>;
  series: ({ season: string; gw: number } & Record<string, number | string | null>)[];
  calibration: { p: number; hit: number; n: number }[];
  brier_p8: number | null;
  captains: CaptainBacktest | null;
  team_model?: {
    matches: number;
    with_market: number;
    logloss: Record<"model" | "market" | "base_rates", number> & Partial<Record<"dc" | "market_pre", number>>;
    brier: Record<"model" | "market" | "base_rates", number> & Partial<Record<"dc" | "market_pre", number>>;
    cs_calibration: { p: number; hit: number; n: number }[];
  };
  flags?: { by_flag: FlagStat[]; by_confidence: FlagStat[]; horizon_gws: number };
  misses?: { over: Miss[]; under: Miss[] };
  fpl_xp_leak: { season: string; ending_n_minus_1: number; ending_n: number; ending_n_plus_1: number; gws: number }[];
};

export type Miss = { season: string; gw: number; code: number; pred: number; actual: number; pos: Pos; err: number; name: string | null };

export type PlanWeek = {
  gw: number;
  chip: string | null;
  in: number[];
  out: number[];
  transfers: number;
  hits: number;
  ft: number;
  bank: number;
  squad: number[];
  xi: number[];
  bench: number[];
  captain: number;
  vice: number;
  xp: number;
  value: number;
};

/** one squad player's projections, as the entry route returns them for the "My team" page (lot 4) */
export type SquadDetail = {
  /** points distribution next gameweek, columns 0..20 (20 = 20 or more) */
  hist: number[];
  weeks: {
    gw: number;
    fixtures: Fx[];
    avail: number | null;
    p_play: number;
    p60: number;
    /** 10th, 25th, 50th, 75th and 90th percentiles of the simulated points */
    q: [number, number, number, number, number];
    p10plus: number;
    pblank: number;
  }[];
};

export type EntryHistoryRow = {
  gw: number;
  points: number;
  total: number;
  rank: number | null;
  gw_rank: number | null;
  value: number;
  bank: number;
  transfers: number;
  cost: number;
  bench: number;
  chip: string | null;
};

/** From FPL's team summary. The timestamp is when we read it, not when FPL recalculated it. */
export type OfficialRanks = {
  rank: number | null;
  gwRank: number | null;
  rankGw: number | null;
  rankCheckedAt: string;
};

/** what /api/entry/[id] returns */
export type EntryData = {
  id: number;
  team: string;
  manager: string;
  gw: number;
  picks_event: number;
  squad: number[];
  unknown: number[];
  bank: number;
  ft: number;
  sell: Record<string, number>;
  chips_available: string[];
  chips_left?: { name: string; start: number; stop: number }[];
  chips_used: { name: string; event: number }[];
  summary?: OfficialRanks & { points: number | null; value: number };
  history?: EntryHistoryRow[];
  picks?: { gw: number; order: number[]; captain: number | null; vice: number | null; chip: string | null };
  detail?: Record<string, SquadDetail>;
};

export type SeasonCalendar = {
  weeks: { gw: number; deadline: string; fixtures: number; doubles: number[]; blanks: number[] }[];
  /** matches postponed without a new gameweek yet */
  unscheduled: number;
};

export type ChipName = "wildcard" | "freehit" | "bboost" | "3xc";

export type ChipPlan = {
  instances: {
    name: ChipName;
    start: number;
    stop: number;
    expiring: boolean;
    weeks: number[];
    gains: { gw: number; gain: number }[];
    recommended: number | null;
    lost: boolean;
  }[];
  recommended: { chips: Partial<Record<ChipName, number[]>>; gain: number; objective_gain: number; status: string; proven_gap: number | null; plan: PlanResult } | null;
  alternatives: { chips: Partial<Record<ChipName, number[]>>; gain: number; objective_gain: number; status: string; proven_gap: number | null }[];
  seconds: number;
};

export type PlanResult = {
  status: string;
  gap?: number;
  proven_gap?: number | null;
  gws: number[];
  plan: PlanWeek[];
  total_xp: number;
  hits: number;
  seconds: number;
  error?: string;
};

export type PlannerData = {
  gws: number[];
  budget: number;
  wildcard: PlanResult;
  free_hit: Record<string, PlanResult>;
  signals: { gw: number; doubles: number[]; blanks: number[]; fixtures: number; top_captain: { id: number; xp: number }[]; free_hit_xp: number | null }[];
};
