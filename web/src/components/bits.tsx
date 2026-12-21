import Link from "next/link";
import { TrendingDown, TrendingUp } from "lucide-react";
import { CountUp } from "@/components/count-up";
import { TeamBadge } from "@/components/team-badge";
import { cn } from "@/lib/utils";
import type { Chip, FdrFx, Fx, TeamMeta } from "@/lib/types";

export function PageTitle({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-[60ch]">
        <h1 className="heading text-[2.6rem] text-chalk md:text-[3.4rem]">{title}</h1>
        {sub && <p className="mt-2 text-[0.95rem] text-chalk-2">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Section({
  title,
  sub,
  action,
  children,
  className,
  id,
}: {
  title: string;
  sub?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={cn("mt-10 scroll-mt-6 first:mt-0", className)} id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 id={id ? `${id}-h` : undefined} className="heading text-[1.7rem] text-chalk">
            {title}
          </h2>
          {sub && <p className="mt-1 max-w-[65ch] text-[0.85rem] text-chalk-3">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Chips({ chips, className }: { chips: Chip[]; className?: string }) {
  if (!chips.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)}>
      {chips.map((c) => (
        <li
          key={c.label}
          className={cn(
            "inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 text-[0.78rem] text-chalk",
            c.tone === "good" ? "border-signal/40 bg-signal/10" : "border-flare/40 bg-flare/10",
          )}
        >
          {c.tone === "good" ? (
            <TrendingUp className="size-3.5 text-signal" aria-label="Positive" />
          ) : (
            <TrendingDown className="size-3.5 text-flare" aria-label="Negative" />
          )}
          {c.label}
        </li>
      ))}
    </ul>
  );
}

export function Stat({ label, value, sub, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-micro text-chalk-3">{label}</div>
      <div className="num mt-1 text-[1.9rem] text-chalk">{typeof value === "string" || typeof value === "number" ? <CountUp text={String(value)} /> : value}</div>
      {sub && <div className="mt-0.5 text-micro text-chalk-2">{sub}</div>}
    </div>
  );
}

/** Horizontal meter: one value on a 0..max track. */
export function Meter({ value, max = 1, tone = "chalk", label }: { value: number; max?: number; tone?: "chalk" | "armband" | "signal" | "flare"; label?: string }) {
  const w = Math.max(0, Math.min(1, value / max));
  const fill = { chalk: "bg-chalk-2", armband: "bg-armband", signal: "bg-signal", flare: "bg-flare" }[tone];
  return (
    <span className="relative block h-2 w-full rounded-full bg-stand-2" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <span className={cn("absolute inset-y-0 left-0 rounded-full", fill)} style={{ width: `${w * 100}%` }} />
    </span>
  );
}

export function KitRow({ color, href, children, className }: { color?: string; href?: string; children: React.ReactNode; className?: string }) {
  const cls = cn("kit flex min-h-14 items-center gap-3 rounded-md bg-stand pr-3 pl-4", href && "transition-colors hover:bg-stand-2", className);
  const style = { "--kit": color } as React.CSSProperties;
  return href ? (
    <Link href={href} className={cls} style={style}>
      {children}
    </Link>
  ) : (
    <div className={cls} style={style}>
      {children}
    </div>
  );
}

/** Opponent label: "ARS (H)" with crest. */
export function Opp({ fx, team, compact = false }: { fx: Fx; team?: TeamMeta; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <TeamBadge team={team} size={compact ? 14 : 16} />
      <span className={cn(compact ? "text-micro" : "text-[0.8rem]", fx.home ? "text-chalk" : "text-chalk-2")}>
        {team?.short ?? "?"} {fx.home ? "(H)" : "(A)"}
      </span>
    </span>
  );
}

// Fixture difficulty: a diverging scale, easy (teal) -> neutral grey -> hard (red).
export const FDR_BG = ["", "#16735f", "#245b55", "#3a4658", "#7d3442", "#a82f3e"];
export const FDR_TEXT = ["", "#f1f3ea", "#f1f3ea", "#f1f3ea", "#f1f3ea", "#f1f3ea"];

export function FdrCell({ fx, team, mode, showLabel = true }: { fx: FdrFx; team?: Pick<TeamMeta, "short" | "name">; mode: "att" | "def"; showLabel?: boolean }) {
  const r = mode === "att" ? fx.att : fx.def;
  const title = `${team?.name ?? ""} ${fx.home ? "home" : "away"}: ${fx.xg_for.toFixed(2)} xG for, ${fx.xg_against.toFixed(2)} xG against, ${Math.round(fx.cs * 100)}% clean sheet`;
  return (
    <span
      className="flex min-h-9 items-center justify-center gap-1 rounded-[3px] px-1 text-[0.75rem] font-medium"
      style={{ background: FDR_BG[r], color: FDR_TEXT[r] }}
      title={title}
    >
      {showLabel && (
        <>
          {team?.short ?? "?"}
          <span className="opacity-75">{fx.home ? "H" : "A"}</span>
        </>
      )}
    </span>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-line px-4 py-6 text-center text-[0.9rem] text-chalk-3">{children}</p>;
}
