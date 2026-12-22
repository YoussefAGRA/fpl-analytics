import { CutOut } from "@/components/cut-out";
import { TeamBadge } from "@/components/team-badge";
import type { TeamMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * The top of a page about one player or one club: the whole width, under the header, in the club's own light. The
 * cut-out stands on the right of a wide screen and above the text on a phone. Must be a direct child of the page.
 */
export function Stage({
  lit,
  photo,
  crest,
  children,
  className,
  labelledby,
  id,
  lead = true,
}: {
  lit: string;
  id?: string;
  /** false when the stage is not the first thing on the page: it then starts from black instead of under the header */
  lead?: boolean;
  photo?: string | null;
  /** the club itself is the subject: its crest stands where the cut-out would */
  crest?: TeamMeta;
  children: React.ReactNode;
  className?: string;
  labelledby?: string;
}) {
  return (
    <section id={id} className={cn("stage", !lead && "stage-inner")} style={{ "--lit": lit } as React.CSSProperties} aria-labelledby={labelledby}>
      <div className={cn("relative grid content-end pb-6 lg:pb-12", photo ? "pt-[19.5rem] lg:min-h-[38rem] lg:pt-24 xl:min-h-[44rem]" : "pt-10 lg:pt-28", className)}>
        {photo && (
          <CutOut
            src={photo}
            priority
            sizes="(width >= 64rem) 48rem, 25rem"
            className="absolute! top-0 left-1/2 -z-2 h-[25rem] -translate-x-1/2 mask-[linear-gradient(#000_56%,transparent_96%)] lg:top-auto lg:-right-24 lg:-bottom-12 lg:left-auto lg:h-[40rem] lg:translate-x-0 xl:-right-6 xl:h-[47rem] lg:mask-none"
          />
        )}
        {crest && (
          <TeamBadge team={crest} size={480} eager className="absolute -top-6 -right-24 -z-2 size-72! opacity-35 lg:top-auto lg:right-0 lg:bottom-2 lg:size-[30rem]! lg:opacity-100" />
        )}
        <div className="relative min-w-0 lg:max-w-[31rem] xl:max-w-[44rem]">{children}</div>
      </div>
    </section>
  );
}

/** A stage inside the column, for what is loaded after the page: the club's light from the right, and the cut-out in it. */
export function LitPanel({ lit = "#4a4a54", photo, children, labelledby }: { lit?: string; photo?: string | null; children: React.ReactNode; labelledby?: string }) {
  return (
    <section aria-labelledby={labelledby} className="lit-panel relative isolate overflow-hidden rounded-xl p-5 lg:p-8" style={{ "--lit": lit } as React.CSSProperties}>
      {photo && (
        <CutOut
          key={photo}
          src={photo}
          sizes="26rem"
          className="absolute! -top-1 -right-10 -z-1 h-60 mask-[linear-gradient(#000_60%,transparent_97%)] lg:top-auto lg:right-4 lg:-bottom-6 lg:h-[25rem] lg:mask-none"
        />
      )}
      <div className={cn("min-w-0", photo && "lg:max-w-[62%]")}>{children}</div>
    </section>
  );
}

/** The name on a stage, as large as its longest word lets it be: 56 px at most on a phone, 112 px on a wide screen. */
export function StageName({ children, className }: { children: string; className?: string }) {
  const longest = Math.max(...children.split(" ").map((w) => w.length), 11);
  return (
    <span
      className={cn("-ml-[0.04em] block leading-[0.98] font-extrabold -tracking-[0.045em] [font-size:min(3.5rem,calc((100vw_-_2.5rem)*1.72/var(--n)))] lg:[font-size:calc(min(77rem,85vw)/var(--n))]", className)}
      style={{ "--n": longest } as React.CSSProperties}
    >
      {children}
    </span>
  );
}
