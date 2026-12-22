import { DataAge } from "@/components/data-age";
import { getMeta } from "@/lib/data";
import { kickoffLabel } from "@/lib/format";

/** When the robot last published what the page shows. For every page with projections, not for the live scores. */
export function ProjectionsDate({ what = "Projections", className }: { what?: string; className?: string }) {
  const { generated_at: at, state, deadlines } = getMeta();
  return (
    <DataAge
      what={what}
      at={at}
      date={kickoffLabel(at, { day: "numeric", month: "short" })}
      deadline={deadlines[String(state.next)] ?? state.next_deadline ?? null}
      className={className}
    />
  );
}
