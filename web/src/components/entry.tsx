"use client";

// The reader's FPL ID (lot 11): asked once, kept on the device, read by every page that needs it.
import { useState, useSyncExternalStore } from "react";

export const ENTRY_KEY = "fpl-edge:entry";
const CHANGED = "fpl-edge:entry-changed";
const NOT_AN_ID = "Enter the number from your FPL points page address, for example 1234567.";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange); // another tab
  window.addEventListener(CHANGED, onChange); // another page of this one, kept alive by the router
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

const read = () => {
  const s = window.localStorage.getItem(ENTRY_KEY) ?? "";
  return /^\d+$/.test(s) ? s : "";
};

/** the saved ID; "" when there is none; null until the browser has been asked (the server cannot know) */
export const useEntry = () => useSyncExternalStore<string | null>(subscribe, read, () => null);

/** Call it once FPL has answered for this ID: a typing mistake is never remembered. */
export function saveEntry(id: string) {
  window.localStorage.setItem(ENTRY_KEY, id);
  window.dispatchEvent(new Event(CHANGED));
}

/** onSubmit loads the team and says whether that worked. */
type Submit = (id: string) => Promise<boolean>;

export function EntryForm({ onSubmit, busy, label, onCancel }: { onSubmit: Submit; busy: boolean; label: string; onCancel?: () => void }) {
  const [typed, setTyped] = useState("");
  const [invalid, setInvalid] = useState(false);
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const clean = typed.trim();
    const ok = /^\d+$/.test(clean);
    setInvalid(!ok);
    if (ok) void onSubmit(clean);
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-lg bg-stand p-4">
      <label className="min-w-[9rem] flex-1">
        <span className="mb-1 block text-[0.85rem] text-chalk-2">Your FPL ID</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 1234567"
          className="min-h-11 w-full rounded-md border border-line bg-night px-3 text-chalk placeholder:text-chalk-3 focus:border-armband focus:outline-none"
        />
      </label>
      <button type="submit" disabled={busy} className="min-h-11 rounded-md bg-armband px-5 font-semibold text-night disabled:opacity-60">
        {busy ? "Loading" : label}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} className="min-h-11 rounded-md border border-line px-4 text-[0.85rem] text-chalk-2 hover:text-chalk">
          Cancel
        </button>
      )}
      {invalid && (
        <p role="alert" className="w-full text-[0.85rem] text-chalk">
          {NOT_AN_ID}
        </p>
      )}
      <p className="w-full text-micro text-chalk-3">
        The number in the address of your Points page: fantasy.premierleague.com/entry/<strong className="text-chalk-2">1234567</strong>/event/16. Asked
        once: it stays on this device and every page uses it. Only public team data is read, nothing is stored on our side.
      </p>
    </form>
  );
}

/** At the top of a page about the reader's team: the form the first time, then one line with the ID in use. */
export function EntryBar({ onSubmit, busy, label, onReload }: { onSubmit: Submit; busy: boolean; label: string; onReload?: () => void }) {
  const saved = useEntry();
  const [editing, setEditing] = useState(false);
  // as tall as the line below, so that nothing moves for a reader whose ID is known
  if (saved == null) return <div className="min-h-14 rounded-lg bg-stand" aria-hidden />;
  if (saved && !editing)
    return (
      <div className="flex min-h-14 items-center gap-2 rounded-lg bg-stand px-4">
        <p className="min-w-0 flex-1 truncate text-[0.85rem] text-chalk-2">
          FPL ID <span className="tab text-chalk">{saved}</span>
        </p>
        {onReload && (
          <button type="button" onClick={onReload} disabled={busy} className="min-h-11 rounded-md px-3 text-[0.85rem] text-chalk-2 hover:text-chalk disabled:opacity-60">
            {busy ? "Loading" : "Reload"}
          </button>
        )}
        <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-md px-3 text-[0.85rem] text-chalk-2 hover:text-chalk">
          Change<span className="sr-only"> FPL ID</span>
        </button>
      </div>
    );
  return (
    <EntryForm
      busy={busy}
      label={label}
      onCancel={saved ? () => setEditing(false) : undefined}
      onSubmit={async (id) => {
        const ok = await onSubmit(id);
        if (ok) setEditing(false);
        return ok;
      }}
    />
  );
}
