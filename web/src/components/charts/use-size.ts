"use client";

import { useEffect, useRef, useState } from "react";

/** Size of a chart's box in pixels: drawn at its real size, a chart keeps 12 px text on a phone as on a desktop. */
export function useSize(initial: { w: number; h: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(initial);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  return [box, size] as const;
}
