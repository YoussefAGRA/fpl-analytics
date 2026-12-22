"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The player's large cut-out (500 px), for stages and posters; the small photo stands in where the large one is
 * missing, and nothing where there is none. Decorative: the name is always written beside it. The box is square, the
 * caller gives its height.
 */
export function CutOut({ src, sizes, priority = false, className }: { src: string | null; sizes: string; priority?: boolean; className?: string }) {
  const large = src?.replace("/110x140/", "/500x500/") ?? null;
  const [use, setUse] = useState(large);
  if (!use) return null;
  return (
    <span aria-hidden data-cutout className={cn("pointer-events-none block aspect-square", className)}>
      <Image src={use} alt="" fill sizes={sizes} priority={priority} className="object-contain object-bottom" onError={() => setUse(use === src ? null : src)} />
    </span>
  );
}
