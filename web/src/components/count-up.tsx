"use client";

import { useEffect, useRef } from "react";
import { useEntrance } from "@/components/motion-provider";

// a number inside a label: "£103.3m", "1,346,478", "58.1", "16%"
const PARTS = /^(\D*?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\D*)$/;

/** Counts the text of `el` up from zero in 700 ms; returns what stops it on its final value. */
function play(el: HTMLElement | null, final: () => string) {
  const node = el?.firstChild;
  const m = PARTS.exec(final());
  if (!node || !m) return;
  const [, before, whole, frac = "", after] = m;
  const grouped = whole.includes(",");
  const digits = Math.max(0, frac.length - 1);
  const target = Number(whole.replaceAll(",", "") + frac);
  const show = (v: number) => `${before}${grouped ? Math.round(v).toLocaleString("en-GB") : v.toFixed(digits)}${after}`;
  const start = performance.now();
  let raf = 0;
  const tick = (now: number) => {
    const k = Math.min(1, (now - start) / 700);
    // ease out: fast first, settling on the value
    node.nodeValue = k < 1 ? show(target * (1 - (1 - k) ** 3)) : final();
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  node.nodeValue = show(0);
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    node.nodeValue = final();
  };
}

/**
 * A numeral that counts up from zero when its page is opened from a link or, with `whenSeen`, the first time it is
 * scrolled into view. The text rendered (on the server too) is the final value, so screen readers and reduced motion
 * always get the real number.
 */
export function CountUp({ text, whenSeen = false }: { text: string; whenSeen?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);

  useEntrance(() => (whenSeen ? undefined : play(ref.current, () => latest.current)));

  useEffect(() => {
    const el = ref.current;
    if (!whenSeen || !el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: void | (() => void);
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      stop = play(el, () => latest.current);
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
      stop?.();
    };
  }, [whenSeen]);

  return <span ref={ref}>{text}</span>;
}
