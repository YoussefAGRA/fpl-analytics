import { Dialog } from "radix-ui";
import { ChevronRight, X } from "lucide-react";
import type { TacticalFit } from "@/lib/types";
import type { VulnPoint } from "@/lib/vulnerability";
import { pct } from "@/lib/format";

const pattern: Record<TacticalFit["channel"], string> = {
  six: "Six-yard box", box_c: "Centre of the box", box_l: "Left of the box", box_r: "Right of the box",
  edge: "Edge of the box", outside: "Other long shots", open_header: "Open-play headers",
  break: "Counterattacks", set_header: "Set-piece headers", set_other: "Set-piece shots", direct_fk: "Direct free kicks",
};

export function TacticalEvidence({ p, compact = false }: { p: VulnPoint; compact?: boolean }) {
  const fit = p.tactical;
  if (fit === undefined) return null;
  if (!fit) return compact ? null : <span className="text-xs text-chalk-3">No distinct shot pattern</span>;
  const { player, opponent, supported, channel } = fit;
  const label = pattern[channel];
  const text = compact ? "Why?" : supported ? label : "Limited evidence";
  return (
    <Dialog.Root>
      <Dialog.Trigger
        className="inline-flex min-h-11 items-center gap-1 text-left text-sm font-medium text-signal hover:underline"
        aria-label={`${text} · Shot comparison for ${p.name} against ${p.opp}`}
      >
        {text} <ChevronRight className="size-4" aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/70" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[91] max-h-[88dvh] w-[min(92vw,28rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-stand p-5 text-sm text-chalk sm:p-6">
          <Dialog.Close aria-label="Close" className="absolute top-2 right-2 grid size-11 place-items-center rounded-full hover:bg-stand-2">
            <X className="size-5" aria-hidden />
          </Dialog.Close>
          <p className="pr-8 text-chalk-2">{p.name} · {p.opp} ({p.home ? "H" : "A"})</p>
          <Dialog.Title className="heading mt-2 text-xl">{label} <span className="text-signal">· {p.index} PVI</span></Dialog.Title>
          <Dialog.Description className="mt-2 text-chalk-2">
            {supported
              ? `${p.name} favours this pattern. ${p.opp} allow a ${opponent.mix > opponent.baseline ? "larger" : "smaller"} share than expected against the teams they’ve faced.`
              : "Too few repeated chances to rate this pattern. The score stays neutral."}
          </Dialog.Description>
          <table className="tab mt-4 w-full text-right max-sm:text-xs [&_th]:font-normal [&_th]:text-chalk-2 [&_th:first-child]:text-left [&_tr]:border-b [&_tr]:border-line [&_th]:py-2">
            <thead><tr><th>Last 365 days</th><th className="max-w-24 break-words">{p.name}</th><th>{p.opp} allowed</th></tr></thead>
            <tbody>
              <tr><th>Shots</th><td>{player.shots} of {player.total}</td><td>{opponent.shots} of {opponent.total}</td></tr>
              <tr><th>Shots ≥ 0.25 xG</th><td>{player.big}</td><td>{opponent.big}</td></tr>
              <tr><th>xG</th><td>{player.xg.toFixed(2)}</td><td>{opponent.xg.toFixed(2)}</td></tr>
              <tr><th>Goals</th><td>{player.goals}</td><td>{opponent.goals}</td></tr>
              <tr><th>Weighted share</th><td>{pct(player.mix, 1)}</td><td>{pct(opponent.mix, 1)}</td></tr>
              <tr><th>Typical share</th><td>{pct(player.baseline, 1)}</td><td>{pct(opponent.baseline, 1)}</td></tr>
            </tbody>
          </table>
          <p className="mt-4 text-xs leading-relaxed text-chalk-2">Only the strongest pattern is shown. Shares combine shots and xG, with more weight on recent games. Typical shares use the league for {p.name} and past opponents for {p.opp}. Goals are shown for context. Left and right are from the attacking side.</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
