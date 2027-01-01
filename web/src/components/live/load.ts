import type { LiveView } from "@/lib/live";

// A successful ID check already returned the whole live squad. Hand it to Live once,
// in this tab only, and fall back to a fresh read if navigation was interrupted.
let handoff: { id: string; view: LiveView; expires: number } | null = null;

export class LiveLoadError extends Error {
  constructor(message: string, readonly status: number, readonly upstream?: number) { super(message); }
}

export async function loadLive(id: string, options?: { signal?: AbortSignal; handoff?: boolean; refresh?: boolean }): Promise<LiveView> {
  const pending = handoff;
  handoff = null;
  if (!options?.handoff && !options?.refresh && pending?.id === id && pending.expires > Date.now()) return pending.view;

  const response = await fetch(`/api/live/${id}`, {
    cache: "no-store", signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000),
    headers: options?.refresh ? { "X-Live-Refresh": "1" } : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !complete(data, Number(id))) {
    throw new LiveLoadError(data?.error ?? "Could not load that team. Try again shortly.", response.status, data?.failure?.status);
  }
  if (options?.handoff && !options.signal?.aborted) handoff = { id, view: data, expires: Date.now() + 15_000 };
  return data;
}

// Keep just the last complete public squad on this device. Never use this to
// validate a new ID, and never advance the original score timestamp on a retry.
const LAST = "fpl-edge:live:last:v1";
const DAY = 24 * 60 * 60 * 1000;

function complete(view: LiveView | undefined, id: number): view is LiveView {
  if (!view || view.id !== id || !Number.isInteger(view.gw) || !view.counts ||
      !Array.isArray(view.players) || view.players.length !== 15 ||
      !Array.isArray(view.matches) || !Array.isArray(view.leagues) ||
      !view.players.every(p => p && Number.isInteger(p.id) && Array.isArray(p.matches) && Array.isArray(p.breakdown)) ||
      new Set(view.players.map(p => p.id)).size !== 15 || !Number.isFinite(view.net) ||
      !Number.isFinite(Date.parse(view.updated))) return false;
  return true;
}

function usable(view: LiveView | undefined, id: number) {
  if (!complete(view, id)) return false;
  const age = Date.now() - Date.parse(view.updated);
  return age >= -60_000 && age <= DAY;
}

export function rememberLive(view: LiveView) {
  try {
    if (usable(view, view.id)) localStorage.setItem(LAST, JSON.stringify(view));
  } catch { /* In-memory scores still work when storage is full or disabled. */ }
}

export function lastLive(id: string): LiveView | null {
  try {
    const data = JSON.parse(localStorage.getItem(LAST) ?? "null");
    return usable(data, Number(id)) ? data : null;
  } catch { return null; }
}
