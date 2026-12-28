"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowRight, CircleHelp, Hash } from "lucide-react";
import { Section } from "@/components/bits";
import { EntryForm, saveEntry, useEntry } from "@/components/entry";
import { ENTRY_ID } from "@/lib/entry-id";
import { loadLive } from "@/components/live/load";
import styles from "./home/start.module.css";

export function FollowTeam({ home = false }: { home?: boolean }) {
  const saved = useEntry();
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [navigating, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = loading || navigating;
  const request = useRef<AbortController | null>(null);
  // Leaving the form while FPL is slow must not redirect the visitor back to Live later.
  useEffect(() => () => request.current?.abort(), []);

  // Reopening a suspended home-screen app can reuse the document without a new load.
  // Leave a team change in progress alone, e.g. while the manager copies an ID.
  useEffect(() => {
    if (!home || !saved || editing || busy) return;
    if (!window.matchMedia("(display-mode: standalone)").matches &&
        !("standalone" in navigator && navigator.standalone)) return;
    const resume = () => {
      if (document.visibilityState === "visible" && location.pathname === "/" && !location.hash) {
        router.replace("/live");
      }
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [home, saved, editing, busy, router]);

  async function follow(id: string) {
    if (busy) return false;
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      await loadLive(id, { signal: controller.signal, handoff: true });
      if (controller.signal.aborted) return false;
      saveEntry(id);
      setEditing(false);
      startTransition(() => router.push("/live"));
      return true;
    } catch (err) {
      if (controller.signal.aborted) return false;
      setError(err instanceof TypeError ? "Could not connect to FPL Edge. Try again shortly." : (err as Error).message);
      return false;
    } finally {
      request.current = null;
      setLoading(false);
    }
  }

  if (home) {
    // A native submit before hydration reloads Home without ever saving the ID.
    const initializing = saved === null;
    if (saved && !editing) return (
      <div className={styles.entry}>
        <div className={styles.row}>
          <span>FPL ID <strong>{saved}</strong></span>
          <button type="button" onClick={() => { setHelp(false); setEditing(true); }}>Change<span className="sr-only"> FPL ID</span></button>
        </div>
        <Link href="/live" className={styles.action}>View live score <ArrowRight size={19} aria-hidden /></Link>
      </div>
    );

    return (
      <form className={styles.entry} onSubmit={(event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("team")).trim();
        const id = value.match(/^https?:\/\/fantasy\.premierleague\.com\/entry\/(\d{1,10})(?:\/|$)/i)?.[1] ?? value;
        if (!ENTRY_ID.test(id)) {
          setError("Enter the number from your FPL Points page.");
          return;
        }
        void follow(String(Number(id)));
      }}>
        <div className={styles.field}>
          <Hash aria-hidden size={20} />
          <input aria-label="Your FPL ID" name="team" type="text" inputMode="numeric" autoComplete="off"
            placeholder="Enter your FPL ID" disabled={initializing} readOnly={busy} onChange={() => setError(null)}
            aria-invalid={!!error} aria-describedby={error ? "home-error" : undefined} />
          <button type="button" disabled={initializing} className={styles.hint} onClick={() => setHelp(!help)}
            aria-expanded={help} aria-controls="id-tip" title="Where’s my ID?" aria-label="Where’s my ID?">
            <CircleHelp size={21} aria-hidden />
          </button>
        </div>
        <p id="id-tip" hidden={!help} className={styles.help}>
          Paste your FPL Points page link or enter the number after <b>/entry/</b>, like /entry/<strong>1234567</strong>/event/17. Your ID is saved on this device.
        </p>
        <button type="submit" disabled={initializing || busy} className={styles.action}>
          {busy ? "Loading…" : "View live score"} <ArrowRight size={21} aria-hidden />
        </button>
        {error && <p id="home-error" role="alert" className={styles.error}>{error}</p>}
        {saved && <button type="button" className={styles.cancel} onClick={() => { setEditing(false); setError(null); }} disabled={busy}>Cancel</button>}
      </form>
    );
  }

  if (saved !== "" && !busy) return null;
  return (
    <Section title="Follow your team" sub="Live points, your mini-leagues, your best lineup and transfers" id="follow">
      <EntryForm onSubmit={follow} busy={busy} label="Follow" />
      {error && <p role="alert" className="mt-3 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">{error}</p>}
      <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-base text-chalk-2">
        New to FPL Edge?
        <Link href="/guide" className="btn-2">Walk through the guide</Link>
      </p>
    </Section>
  );
}
