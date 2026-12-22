"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { freshness } from "@/lib/freshness";
import { cn } from "@/lib/utils";

/**
 * "Projections updated 3 hours ago", worked out in the browser: the page itself is static and says the date. Late
 * projections say what they lack.
 */
export function DataAge({ what, at, date, deadline, className }: { what: string; at: string; date: string; deadline: string | null; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const seen = now === null ? null : freshness(at, now, deadline);
  return (
    <p className={cn("text-sm text-chalk-3", className)} title={date}>
      {seen?.late && <TriangleAlert className="mr-2 inline size-4 align-[-0.15em] text-flare" aria-hidden />}
      {what} {seen ? "updated" : "from"} <time dateTime={at}>{seen ? seen.age : date}</time>
      {seen?.late && <span className="text-chalk">. Later team news is not included.</span>}
    </p>
  );
}
