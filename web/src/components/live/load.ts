import type { LiveView } from "@/lib/live";

// A successful ID check already returned the whole live squad. Hand it to Live once,
// in this tab only, and fall back to a fresh read if navigation was interrupted.
let handoff: { id: string; view: LiveView; expires: number } | null = null;

export async function loadLive(id: string, navigation?: { signal: AbortSignal }): Promise<LiveView> {
  const pending = handoff;
  handoff = null;
  if (!navigation && pending?.id === id && pending.expires > Date.now()) return pending.view;

  const response = await fetch(`/api/live/${id}`, { cache: "no-store", signal: navigation?.signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.id !== Number(id)) {
    throw new Error(data?.error ?? "Could not load that team. Try again shortly.");
  }
  if (navigation && !navigation.signal.aborted) handoff = { id, view: data, expires: Date.now() + 15_000 };
  return data;
}
