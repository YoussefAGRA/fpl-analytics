import { useCallback, useEffect, useRef } from "react";
import { rememberRanks } from "@/components/official-ranks";
import type { OfficialRanks } from "@/lib/types";

export const RANK_SECONDS = 8;

export function useLiveRanks(id?: number, gw?: number, live?: boolean) {
  const pending = useRef<AbortController | null>(null);
  const check = useCallback(async (manual = false) => {
    if (!id || pending.current || document.visibilityState !== "visible" || !navigator.onLine) return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch(`/api/ranks/${id}`, {
        cache: "no-store",
        headers: manual ? { "X-Live-Refresh": "1" } : undefined,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      if (!response.ok) return;
      const ranks: OfficialRanks & { id: number } = await response.json();
      if (!controller.signal.aborted && ranks.id === id && ranks.rankGw === gw) rememberRanks(id, ranks);
    } catch {
      // Retain the last official reading. Full squad refreshes also bring back ranks.
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [id, gw]);

  useEffect(() => {
    const poll = () => void check();
    const timer = live ? window.setInterval(poll, RANK_SECONDS * 1000) : undefined;
    if (live) {
      window.addEventListener("online", poll);
      window.addEventListener("pageshow", poll);
      document.addEventListener("visibilitychange", poll);
    }
    return () => {
      pending.current?.abort();
      pending.current = null;
      window.clearInterval(timer);
      window.removeEventListener("online", poll);
      window.removeEventListener("pageshow", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [check, live]);
  return check;
}
