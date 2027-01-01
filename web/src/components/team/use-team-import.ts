"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveEntry, useEntry } from "@/components/entry";
import { rememberRanks } from "@/components/official-ranks";
import type { EntryData } from "@/lib/types";

const LAST = "fpl-edge:team:last:v1";
type Snapshot = { data: EntryData; at: number };

function complete(data: EntryData | null, id: string): data is EntryData {
  return !!data && data.id === Number(id) && !!data.team && Number.isInteger(data.gw) &&
    Array.isArray(data.squad) && data.squad.length === 15 && new Set(data.squad).size === 15 &&
    data.squad.every(n => Number.isInteger(n) && n > 0) && Array.isArray(data.unknown) &&
    Number.isFinite(data.bank) && Number.isInteger(data.ft) && !!data.sell &&
    Array.isArray(data.chips_available) && Array.isArray(data.chips_used);
}

function previous(id: string): Snapshot | null {
  try {
    const item: Snapshot = JSON.parse(localStorage.getItem(LAST) ?? "null");
    if (!item || !complete(item.data, id)) return null;
    // A planner must not import an old squad after another deadline.
    const until = item.data.validUntil ? Date.parse(item.data.validUntil) : Infinity;
    const age = Date.now() - item.at;
    return age >= 0 && age < 86_400_000 && Date.now() < until ? item : null;
  } catch { return null; }
}

class ImportError extends Error {
  constructor(message: string, readonly status: number, readonly upstream?: number) { super(message); }
}

// My Team, Planner and Ask can mount together during navigation. Share the
// in-flight lookup, but let each screen independently discard obsolete replies.
const inFlight = new Map<string, Promise<EntryData>>();
function read(id: string): Promise<EntryData> {
  const pending = inFlight.get(id);
  if (pending) return pending;
  const request = (async () => {
    const response = await fetch(`/api/entry/${id}`, { cache: "no-store", signal: AbortSignal.timeout(35_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !complete(data, id)) {
      throw new ImportError(data?.error ?? "Team update temporarily unavailable.", response.status, data?.failure?.status);
    }
    return data;
  })().finally(() => inFlight.delete(id));
  inFlight.set(id, request);
  return request;
}

/** Only a successful network lookup may change the saved ID. */
export function useTeamImport(onReplace?: (entry: EntryData) => void, disabled = false) {
  const saved = useEntry();
  const [data, setData] = useState<EntryData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [retry, setRetry] = useState<{ id: string; delay: number } | null>(null);
  const active = useRef<{ id: string; data: Promise<EntryData> } | null>(null);
  const loaded = useRef<EntryData | null>(null);

  const load = useCallback(async (id: string, automatic = false, force = false) => {
    const task = { id, data: read(id) };
    active.current = task;
    setBusy(true);
    setError(null);
    const show = (entry: EntryData) => {
      const old = loaded.current;
      if (force || !automatic || old?.id !== entry.id || old.gw !== entry.gw || old.bank !== entry.bank || old.ft !== entry.ft || old.squad.join() !== entry.squad.join()) {
        onReplace?.(entry);
      }
      loaded.current = entry;
      setData(entry);
    };
    if (automatic && loaded.current?.id !== Number(id)) {
      const backup = previous(id);
      setSnapshot(backup);
      if (backup) show(backup.data);
    }
    try {
      const entry = await task.data;
      if (active.current !== task) return null;
      show(entry);
      rememberRanks(entry.id, entry.summary);
      if (!automatic) saveEntry(id);
      try { localStorage.setItem(LAST, JSON.stringify({ data: entry, at: Date.now() })); } catch { /* optional */ }
      setSnapshot(null);
      setRetry(null);
      return entry;
    } catch (err) {
      if (active.current !== task) return null;
      const permanent = err instanceof ImportError && [400, 404].includes(err.status);
      if (permanent && automatic) {
        loaded.current = null;
        setData(null);
        setSnapshot(null);
      }
      if (automatic && !permanent) {
        const backup = previous(id);
        if (backup) setSnapshot(backup);
        const denied = err instanceof ImportError && [403, 429].includes(err.upstream ?? err.status);
        setRetry(old => ({ id, delay: denied ? 60_000 : old?.id === id ? Math.min(old.delay * 2, 60_000) : 5000 }));
      } else {
        setRetry(null);
        setError(err instanceof ImportError ? err.message : "Couldn’t update the team. Try again shortly.");
      }
      return null;
    } finally {
      if (active.current === task) setBusy(false);
    }
  }, [onReplace]);

  useEffect(() => {
    if (disabled || !saved || (loaded.current?.id === Number(saved) && !retry)) return;
    if (active.current?.id !== saved) active.current = null;
    const resume = () => {
      if (!retry || (navigator.onLine && document.visibilityState === "visible")) void load(saved, true);
    };
    const timer = window.setTimeout(resume, retry?.id === saved ? retry.delay : 0);
    if (retry) {
      window.addEventListener("online", resume);
      document.addEventListener("visibilitychange", resume);
    }
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [saved, disabled, retry, load]);
  useEffect(() => () => { active.current = null; }, []);

  const entry = data?.id === Number(saved) ? data : null;
  const notice = snapshot && snapshot.data.id === entry?.id
    ? `Showing your squad saved ${new Date(snapshot.at).toLocaleString("en-GB", {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})}. ${busy ? "Updating…" : "Retrying automatically."}`
    : retry && !entry ? "Waiting for FPL. Retrying automatically."
    : entry?.estimatedPrices ? "Some selling prices are estimates while FPL price data is unavailable." : null;
  return { saved, entry, load, busy, error, notice, active };
}
