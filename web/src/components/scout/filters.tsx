"use client";

/** One choice among a few, in a row of buttons. */
export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="seg">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className="text-base"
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
    <label className="flex min-h-11 items-center gap-2 rounded-md bg-stand px-3 text-base text-chalk-2">
      Max price
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-h-11 rounded bg-stand-2 px-2 text-lg text-chalk md:text-base">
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
    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-stand px-3 text-base text-chalk-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-chalk" />
      Likely to play
    </label>
  );
}
