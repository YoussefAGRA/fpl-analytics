"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowRight, CircleHelp } from "lucide-react";
import { Section } from "@/components/bits";
import { EntryForm, saveEntry, useEntry } from "@/components/entry";
import { loadLive } from "@/components/live/load";
import styles from "./home/start.module.css";

export function FollowTeam({ home = false }: { home?: boolean }) {
  const saved = useEntry();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [navigating, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = loading || navigating;
  const request = useRef<AbortController | null>(null);
  // Leaving the form while FPL is slow must not redirect the visitor back to Live later.
  useEffect(() => () => request.current?.abort(), []);

  async function follow(id: string) {
    if (busy) return false;
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      await loadLive(id, { signal: controller.signal });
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
    if (saved && !editing) return (
      <div className={styles.entry}>
        <div className={styles.row}>
          <span>FPL ID <strong>{saved}</strong></span>
          <button type="button" onClick={() => setEditing(true)}>Change<span className="sr-only"> FPL ID</span></button>
        </div>
        <Link href="/live" className={styles.action}>View live score <ArrowRight size={19} aria-hidden /></Link>
      </div>
    );

    return (
      <form className={styles.entry} onSubmit={(event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("team")).trim();
        const id = value.match(/^https?:\/\/fantasy\.premierleague\.com\/entry\/(\d{1,10})(?:\/|$)/i)?.[1] ?? value;
        if (!/^\d{1,10}$/.test(id) || Number(id) === 0) {
          setError("Enter the number from your FPL Points page.");
          return;
        }
        void follow(String(Number(id)));
      }}>
        <div className={styles.row}>
          <label htmlFor="home-id">Your FPL ID</label>
          {saved && <button type="button" onClick={() => { setEditing(false); setError(null); }} disabled={busy}>Cancel</button>}
        </div>
        <div className={styles.field}>
          <input id="home-id" name="team" type="text" inputMode="numeric" autoComplete="off"
            placeholder="e.g. 1234567" readOnly={busy} onChange={() => setError(null)}
            aria-invalid={!!error} aria-describedby={error ? "home-error" : undefined} />
          <button type="submit" disabled={busy} className={styles.action}>
            {busy ? "Loading…" : "View live score"} <ArrowRight size={18} aria-hidden />
          </button>
        </div>
        {error && <p id="home-error" role="alert" className={styles.error}>{error}</p>}
        <details className={styles.help}>
          <summary><CircleHelp size={15} aria-hidden /> Where’s my ID?</summary>
          <p>Paste your FPL Points page link or enter the number after <b>/entry/</b>, like /entry/<strong>1234567</strong>/event/17. Your ID is saved on this device.</p>
        </details>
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
