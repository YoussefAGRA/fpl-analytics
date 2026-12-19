"use client";

import { MotionConfig } from "motion/react";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

// The address the visit started on, and whether the app has left it since. The page content hydrates after the
// layout (streaming), so "has the app started" cannot single out the first page; its address can.
const startPath = typeof window === "undefined" ? null : window.location.pathname;
let navigated = false;

/** whether the user asked the system for less motion */
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Runs `play` (from a layout effect, so before the first paint) when the caller's page is opened from a link, or
 * shown again: the app keeps visited pages alive (`cacheComponents`) and shows them back without remounting them.
 * Never on the first page of a visit, which shows at once (fastest first paint), and never with reduced motion.
 * `play` may return a cleanup, called when the page is left or hidden.
 */
export function useEntrance(play: () => void | (() => void)) {
  const path = usePathname();
  const [late] = useState(() => navigated || (startPath !== null && path !== startPath));
  const firstRun = useRef<number | null>(null);
  useLayoutEffect(() => {
    const now = performance.now();
    // a later run is the page shown again, unless it comes at once: React's development double run of effects
    const shownAgain = firstRun.current !== null && now - firstRun.current > 250;
    firstRun.current ??= now;
    if ((!late && !shownAgain) || reducedMotion()) return;
    return play();
    // the entrance is decided by when the page appears, not by later renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Every animation follows the user's reduced-motion setting. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  useEffect(() => {
    if (startPath !== null && path !== startPath) navigated = true;
  }, [path]);
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
