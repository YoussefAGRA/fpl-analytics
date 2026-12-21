"use client";

import { cn } from "@/lib/utils";

/** One choice among a few, in a row of buttons. */
export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md bg-stand p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("min-h-11 min-w-11 rounded px-2.5 text-[0.85rem]", value === o.value ? "bg-armband font-semibold text-night" : "text-chalk-2 hover:text-chalk")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Infinity is "Any": a fixed top price would hide whoever costs more. */
const PRICES = [Infinity, 12, 10, 8, 6.5, 5, 4.5];

export function PriceSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-md bg-stand px-3 text-[0.85rem] text-chalk-2">
      Max price
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-h-11 rounded bg-stand-2 px-2 text-chalk">
        {PRICES.map((p) => (
          <option key={p} value={p}>
            {p === Infinity ? "Any" : `£${p}m`}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FitToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-stand px-3 text-[0.85rem] text-chalk-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-armband" />
      Likely to play
    </label>
  );
}
