"use client";

import { useRef } from "react";
import { useEntrance } from "@/components/motion-provider";

/**
 * Wraps every page: when a section is opened from a link, its blocks rise in one after the other
 * (globals.css, `.page-enter`). The first page of a visit shows at once.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEntrance(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove("page-enter");
    void el.offsetWidth; // restart the animation when the page is shown again
    el.classList.add("page-enter");
  });
  return (
    <div ref={ref} className="page">
      {children}
    </div>
  );
}
