import "server-only";
import fs from "node:fs";
import path from "node:path";
import type {
  BacktestData,
  CaptainData,
  Fixture,
  MatchupData,
  Meta,
  PlannerData,
  PlayerRow,
  Profile,
  TeamDetail,
  TeamRow,
  ValueData,
} from "./types";

// Snapshots are read synchronously: Next prerenders the pages with them (no request-time work, no spinners).
// FPL_EDGE_DATA_DIR points a local server at a copy of the snapshots, to try engine changes without touching web/data.
const DIR = process.env.FPL_EDGE_DATA_DIR || path.join(process.cwd(), "data");
const memo = new Map<string, unknown>();

function read<T>(rel: string): T {
  if (!memo.has(rel)) memo.set(rel, JSON.parse(fs.readFileSync(path.join(DIR, rel), "utf-8")));
  return memo.get(rel) as T;
}

function maybe<T>(rel: string): T | null {
  return fs.existsSync(path.join(DIR, rel)) ? read<T>(rel) : null;
}

export const getMeta = () => read<Meta>("meta.json");
export const getPlayers = () => read<PlayerRow[]>("players.json");
export const getTeams = () => read<TeamRow[]>("teams.json");
export const getFixtures = () => read<Fixture[]>("fixtures.json");
export const getCaptain = () => read<CaptainData>("captain.json");
export const getMatchups = () => read<MatchupData>("matchups.json");
export const getValue = () => read<ValueData>("value.json");
export const getBacktest = () => maybe<BacktestData>("backtest.json");
export const getPlanner = () => maybe<PlannerData>("planner.json");

export function getProfile(id: number): Profile | null {
  return Number.isInteger(id) ? maybe<Profile>(`players/${id}.json`) : null;
}

export function getTeamDetail(code: number): TeamDetail | null {
  return Number.isInteger(code) ? maybe<TeamDetail>(`teams/${code}.json`) : null;
}

export function playerMap(): Map<number, PlayerRow> {
  const key = "__playerMap";
  if (!memo.has(key)) memo.set(key, new Map(getPlayers().map((p) => [p.id, p])));
  return memo.get(key) as Map<number, PlayerRow>;
}

export function playerByCode(): Map<number, PlayerRow> {
  const key = "__playerByCode";
  if (!memo.has(key)) memo.set(key, new Map(getPlayers().map((p) => [p.code, p])));
  return memo.get(key) as Map<number, PlayerRow>;
}

export function teamMap(): Map<number, TeamRow> {
  const key = "__teamMap";
  if (!memo.has(key)) memo.set(key, new Map(getTeams().map((t) => [t.code, t])));
  return memo.get(key) as Map<number, TeamRow>;
}
