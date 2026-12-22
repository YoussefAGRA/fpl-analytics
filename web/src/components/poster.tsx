import Link from "next/link";
import { CutOut } from "@/components/cut-out";
import { cn } from "@/lib/utils";

/** A player as a poster in the club's colour: the figure at the top, the name at the foot. */
export function Poster({ id, name, photo, lit, value, sub, className }: { id: number; name: string; photo: string | null; lit: string; value: string; sub: string; className?: string }) {
  return (
    <Link href={`/players/${id}`} className={cn("poster group block h-64 w-42 lg:h-80 lg:w-53", className)} style={{ "--lit": lit } as React.CSSProperties}>
      <CutOut src={photo} sizes="17rem" className="absolute! bottom-0 left-1/2 -z-1 h-53 -translate-x-1/2 transition-[scale] duration-400 ease-swift group-hover:scale-104 lg:h-66" />
      <span className="num absolute top-4 left-4 text-4xl text-white lg:text-[2.5rem]">{value}</span>
      <span className="absolute inset-x-4 bottom-3 z-1">
        <span className="block truncate text-lg font-bold text-white">{name}</span>
        <span className="block truncate text-sm text-white/85">{sub}</span>
      </span>
    </Link>
  );
}
