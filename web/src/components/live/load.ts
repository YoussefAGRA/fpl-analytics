import type { LiveView } from "@/lib/live";

// A successful ID check already returned the whole live squad. Hand it to Live once,
// in this tab only, and fall back to a fresh read if navigation was interrupted.
let handoff: { id: string; view: LiveView; expires: number } | null = null;

export class LiveLoadError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function loadLive(id: string, options?: { signal?: AbortSignal; handoff?: boolean; refresh?: boolean }): Promise<LiveView> {
  const pending = handoff;
  handoff = null;
  if (!options?.handoff && !options?.refresh && pending?.id === id && pending.expires > Date.now()) return pending.view;

  const response = await fetch(`/api/live/${id}`, {
    cache: "no-store", signal: options?.signal,
    headers: options?.refresh ? { "X-Live-Refresh": "1" } : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.id !== Number(id)) {
    throw new LiveLoadError(data?.error ?? "Could not load that team. Try again shortly.", response.status);
  }
  if (options?.handoff && !options.signal?.aborted) handoff = { id, view: data, expires: Date.now() + 15_000 };
  return data;
}
