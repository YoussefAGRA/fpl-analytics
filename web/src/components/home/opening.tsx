import Image from "next/image";
import Link from "next/link";
import fantasy from "@/assets/fantasy.svg";
import premierLeague from "@/assets/premier-league.svg";
import { CutOut } from "@/components/cut-out";
import { cn } from "@/lib/utils";

export type LineUpPlayer = { id: number; name: string; photo: string | null; lit: string; value: string };

/**
 * Where each player stands, best first: the first in the middle and in front, the next two at the shoulders, the last
 * two at the ends (wide screens only). `delay` is the order the lights come on: from the ends to the middle.
 */
const PLACES = [
  { at: "left-1/2", size: "h-[23rem] sm:h-[34rem] lg:h-[min(44rem,74svh)]", z: "z-3", delay: 620 },
  { at: "left-[14%] lg:left-[29%]", size: "h-[19rem] sm:h-[29rem] lg:h-[min(38rem,64svh)]", z: "z-2", delay: 420 },
  { at: "left-[86%] lg:left-[71%]", size: "h-[19rem] sm:h-[29rem] lg:h-[min(38rem,64svh)]", z: "z-2", delay: 420 },
  { at: "left-[9%] max-lg:hidden", size: "h-[min(33rem,56svh)]", z: "z-1", delay: 220 },
  { at: "left-[91%] max-lg:hidden", size: "h-[min(33rem,56svh)]", z: "z-1", delay: 220 },
];

/** The two marks the site is built around. They belong to the Premier League: the line above them says who we are not. */
export function Marks({ className }: { className?: string }) {
  return (
    <div className={className}>
      <p className="text-sm text-white/85">An unofficial companion to</p>
      <div className="mt-2.5 flex items-center gap-5 lg:mt-3 lg:gap-7">
        <Image src={fantasy} alt="Fantasy" unoptimized loading="eager" className="h-7 w-auto lg:h-9" />
        <span aria-hidden className="h-7 w-px bg-white/30 lg:h-9" />
        <Image src={premierLeague} alt="Premier League" unoptimized loading="eager" className="h-6 w-auto lg:h-8" />
      </div>
    </div>
  );
}

/**
 * The opening titles: the name of the site across the whole stage and, in front of it, the week's five best projections,
 * each under the light of their club. The lights come on one after the other (globals.css, `.opening`); the text is
 * readable from the first frame.
 */
export function Opening({ gw, players, children }: { gw: number; players: LineUpPlayer[]; children: React.ReactNode }) {
  return (
    <section className="opening" aria-labelledby="opening-h">
      <div className="relative flex min-h-[max(41rem,calc(100svh-var(--bar)-var(--tab-h)))] flex-col max-[22rem]:min-h-[46rem] lg:h-[calc(100svh-var(--bar))] lg:max-h-[60rem] lg:min-h-[40rem]">
        <h1 id="opening-h" className="opening-name -z-2 mt-2 lg:mt-14">
          FPL <span className="max-sm:block">Edge</span>
          <span className="sr-only">, gameweek {gw}</span>
        </h1>

        <div aria-hidden className="opening-lights">
          {players.map((p, i) => (
            <span key={p.id} className={cn("opening-light", PLACES[i].at)} style={{ "--lit": p.lit, "--delay": `${PLACES[i].delay}ms` } as React.CSSProperties} />
          ))}
        </div>
        <div aria-hidden className="opening-line-up">
          {players.map((p, i) => {
            const place = PLACES[i];
            return (
              <div key={p.id} className={cn("opening-player absolute bottom-0 -translate-x-1/2", place.at, place.z)} style={{ "--delay": `${place.delay}ms` } as React.CSSProperties}>
                <CutOut src={p.photo} priority={i < 3} sizes={i === 0 ? "(width >= 64rem) 41rem, 25rem" : "(width >= 64rem) 35rem, 19rem"} className={cn("opening-cutout relative", place.size)} />
              </div>
            );
          })}
        </div>

        <div className="relative mt-auto grid gap-5 pb-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-12 lg:pb-12">
          <div>{children}</div>
          <Marks className="lg:pb-1" />
        </div>
      </div>
    </section>
  );
}

/** The five on the stage, by name, the captain pick first; `label` says what the figures are. */
export function LineUpNames({ players, label, className }: { players: LineUpPlayer[]; label: string; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4 xl:gap-x-5", className)} aria-label={label} title={label}>
      {players.map((p) => (
        <li key={p.id} className="max-lg:nth-[n+4]:hidden">
          <Link href={`/players/${p.id}`} className="flex min-h-11 items-center gap-2 text-base text-white/85 hover:text-white hover:underline lg:max-xl:text-sm">
            {p.name} <span className="font-bold text-white">{p.value}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
