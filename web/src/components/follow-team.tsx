"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Section } from "@/components/bits";
import { EntryForm, saveEntry, useEntry } from "@/components/entry";

/** On the home page, for a first visit only: give the ID here and every page knows the team. */
export function FollowTeam() {
  const saved = useEntry();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (saved !== "" && !busy) return null;

  async function follow(id: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/entry/${id}`);
      const data = await r.json().catch(() => ({ error: "The FPL website did not answer. Try again shortly." }));
      if (!r.ok) throw new Error(data.error ?? "Could not load that team.");
      saveEntry(id);
      router.push("/live");
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Follow your team" sub="Live points, your mini-leagues, your best lineup and transfers." id="follow">
      <EntryForm onSubmit={follow} busy={busy} label="Follow" />
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-flare/50 bg-flare/10 px-4 py-3 text-[0.9rem] text-chalk">
          {error}
        </p>
      )}
    </Section>
  );
}
