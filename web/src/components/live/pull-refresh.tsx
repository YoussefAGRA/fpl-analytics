import { ArrowDown } from "lucide-react";
import { useEffect, useState } from "react";

const THRESHOLD = 76;

/** Only take over a one-finger downward drag that started at the top of Live. */
export function PullRefresh({ refresh }: { refresh: () => void }) {
  const [distance, setDistance] = useState(0);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = "contain";
    let start: Touch | undefined;
    let pull = 0;
    function reset() {
      start = undefined;
      pull = 0;
      setDistance(0);
    }
    function begin(e: TouchEvent) {
      reset();
      if (window.scrollY > 0 || e.touches.length !== 1 || document.querySelector("dialog[open], [aria-modal=true]")) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, .scroll-x")) return;
      start = e.touches[0];
    }
    function move(e: TouchEvent) {
      if (!start) return;
      if (e.touches.length !== 1 || window.scrollY > 0) return reset();
      const dy = e.touches[0].clientY - start.clientY;
      const dx = Math.abs(e.touches[0].clientX - start.clientX);
      if (dy < 0 || dx > Math.max(6, dy)) return reset();
      if (e.cancelable) e.preventDefault();
      pull = Math.min(dy, THRESHOLD + 24);
      setDistance(pull);
    }
    function end() {
      const ready = pull >= THRESHOLD;
      reset();
      if (ready) refresh();
    }
    document.addEventListener("touchstart", begin, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", reset);
    return () => {
      root.style.overscrollBehaviorY = previous;
      document.removeEventListener("touchstart", begin);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", reset);
    };
  }, [refresh]);

  if (distance < 8) return null;
  const ready = distance >= THRESHOLD;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-50 flex justify-center"
      style={{ top: `calc(env(safe-area-inset-top, 0px) + ${distance * .65}px)` }}>
      <div className="flex items-center gap-2 rounded-full border border-line bg-stand px-4 py-2 text-sm font-semibold text-chalk shadow-lg">
        <ArrowDown className="size-4 text-signal" style={{ transform: `rotate(${Math.min(180, distance / THRESHOLD * 180)}deg)` }} aria-hidden />
        {ready ? "Release to refresh" : "Pull to refresh"}
      </div>
    </div>
  );
}
