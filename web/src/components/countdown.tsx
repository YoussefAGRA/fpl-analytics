"use client";

import { useEffect, useState } from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60) };
}

/** Time left to a deadline, computed in the browser only (the page itself stays static). */
export function Countdown({ gw, to, className }: { gw: number; to: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // first tick after mount, then once every 20 s (minute precision)
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const target = new Date(to).getTime();
  if (now === null) return <span className={className} aria-hidden>&nbsp;</span>;
  if (now >= target) return <span className={className}>GW{gw} locked</span>;
  const { d, h, m } = parts(target - now);
  return (
    <>
      <span className="max-[90rem]:hidden">Gameweek {gw} locks in</span>
      <span className="min-[90rem]:hidden">GW{gw} in</span>
      <time dateTime={to} className={className} aria-label={`${d} days ${h} hours ${m} minutes to the deadline`}>
        {d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`}
        {/* days ahead the minutes matter little, and on a small laptop the menu needs their room */}
        {d > 0 && <span className="lg:max-xl:hidden">{` ${m}m`}</span>}
      </time>
    </>
  );
}
