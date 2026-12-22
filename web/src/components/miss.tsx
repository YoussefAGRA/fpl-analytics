import { CountUp } from "@/components/count-up";
import { num } from "@/lib/format";

/** One average miss, as a figure and a bar on the same scale as the other's */
export function Miss({ label, value, of, ours = false }: { label: string; value: number; of: number; ours?: boolean }) {
  return (
    <div className="mt-5">
      <div className="flex items-end justify-between text-lg">
        <span>{label}</span>
        <span className="num text-4xl">
          <CountUp text={num(value, 2)} />
        </span>
      </div>
      <div className="mt-3 h-2.5 rounded-full" style={{ width: `${(value / of) * 100}%`, background: ours ? "var(--color-chalk)" : "var(--color-dim)" }} />
    </div>
  );
}
