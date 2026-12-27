"use client";

// The reader's FPL ID (lot 11): asked once, kept on the device, read by every page that needs it.
import { useState, useSyncExternalStore } from "react";
import { ENTRY_ID, ENTRY_KEY } from "@/lib/entry-id";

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

// Keep this tab usable even when the browser blocks persistent storage.
let temporary: string | null = null;
const read = () => {
  try {
    const id = temporary ?? window.localStorage.getItem(ENTRY_KEY) ?? "";
    return ENTRY_ID.test(id) ? id : "";
  } catch {
    return "";
  }
};

/** the saved ID; "" when there is none; null until the browser has been asked (the server cannot know) */
export const useEntry = () => useSyncExternalStore<string | null>(subscribe, read, () => null);

/** Call it once FPL has answered for this ID: a typing mistake is never remembered. */
export function saveEntry(id: string) {
  try {
    window.localStorage.setItem(ENTRY_KEY, id);
    temporary = null;
  } catch {
    temporary = id;
  }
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
    const ok = ENTRY_ID.test(clean);
    setInvalid(!ok);
    if (ok) void onSubmit(clean);
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-xl bg-stand p-5 lg:p-8">
      <label className="min-w-[9rem] flex-1 sm:max-w-80">
        <span className="mb-1 block text-base text-chalk-2">Your FPL ID</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 1234567"
          className="min-h-11 w-full rounded-md bg-stand-2 px-4 text-chalk placeholder:text-chalk-3"
        />
      </label>
      <button type="submit" disabled={busy} className="btn disabled:opacity-60">
        {busy ? "Loading" : label}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} className="btn-2">
          Cancel
        </button>
      )}
      {invalid && (
        <p role="alert" className="w-full text-base text-chalk">
          {NOT_AN_ID}
        </p>
      )}
      <p className="wrap-anywhere w-full text-xs text-chalk-3">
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
  if (saved == null) return <div className="min-h-14 rounded-full bg-stand" aria-hidden />;
  if (saved && !editing)
    return (
      <div className="flex min-h-14 items-center gap-1 rounded-full bg-stand pr-2 pl-5">
        <p className="min-w-0 flex-1 truncate text-base text-chalk-2">
          FPL ID <span className="tab text-chalk">{saved}</span>
        </p>
        {onReload && (
          <button type="button" onClick={onReload} disabled={busy} className="min-h-11 rounded-full px-4 text-base font-semibold text-chalk-2 hover:text-chalk disabled:opacity-60">
            {busy ? "Loading" : "Reload"}
          </button>
        )}
        <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-full px-4 text-base font-semibold text-chalk-2 hover:text-chalk">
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
