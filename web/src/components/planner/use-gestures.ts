import { useEffect, useRef } from "react";

// A short hold reserves a touch for dragging. Before that, vertical movement
// belongs to the page and horizontal movement changes the gameweek.
export function useGestures(move: (step: number) => void, drop: (a: number, b: number) => void, valid: (a: number, b: number) => boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const suppress = useRef(0);
  useEffect(() => {
    const root = ref.current!;
    let start: { x: number; y: number; card?: HTMLElement | null; touch: boolean } | null = null;
    let ghost: HTMLElement | null = null, target: HTMLElement | null = null;
    let hold = 0, frame = 0, swipe = false, yNow = 0, xNow = 0;
    const slot = (el: Element | null) => el?.closest<HTMLElement>("[data-slot]");
    function clean() {
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      ghost?.remove();
      root.querySelectorAll("[data-drop]").forEach(el => el.removeAttribute("data-drop"));
      ghost = target = start = null;
      swipe = false;
    }
    function track() {
      if (!ghost) return;
      ghost.style.transform = `translate3d(${xNow}px,${yNow}px,0) translate(-50%,-65%)`;
      const over = slot(document.elementFromPoint(xNow, yNow));
      if (target !== over) {
        if (target) target.dataset.drop = "ok";
        target = over?.dataset.drop === "ok" && root.contains(over) ? over : null;
        if (target) target.dataset.drop = "over";
      }
    }
    function scroll() {
      if (!ghost) return;
      const distance = yNow < 85 ? -8 : yNow > innerHeight - 110 ? 8 : 0;
      if (distance) {
        const container = root.closest<HTMLElement>("[data-expanded]") ?? window;
        container.scrollBy({ top: distance, behavior: "instant" });
        track();
      }
      frame = requestAnimationFrame(scroll);
    }
    function lift() {
      const card = start?.card;
      if (!card || ghost) return;
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-slot");
      ghost.inert = true;
      Object.assign(ghost.style, { position: "fixed", left: "0", top: "0", width: card.offsetWidth + "px",
        pointerEvents: "none", zIndex: "999", opacity: ".95", transition: "none" });
      document.body.appendChild(ghost);
      root.querySelectorAll<HTMLElement>("[data-slot]").forEach(el => {
        el.dataset.drop = valid(Number(card.dataset.slot), Number(el.dataset.slot)) ? "ok" : "dim";
      });
      track();
      scroll();
    }
    function begin(x: number, y: number, el: EventTarget | null, touch: boolean) {
      clean();
      suppress.current = 0;
      start = { x, y, touch, card: slot(el as Element) };
      xNow = x; yNow = y;
      if (touch && start.card) hold = window.setTimeout(lift, 260);
    }
    function slide(x: number, y: number, event: Event) {
      if (!start) return;
      xNow = x; yNow = y;
      const dx = Math.abs(x-start.x), dy = Math.abs(y-start.y);
      if (!ghost && !swipe && Math.max(dx,dy) > 7) {
        clearTimeout(hold);
        if (!start.touch && start.card) lift();
        else if (dx > dy * 1.4) swipe = true;
        else { clean(); return; }
      }
      if (ghost || swipe) {
        if (event.cancelable) event.preventDefault();
        track();
      }
    }
    function finish(x: number, y: number) {
      if (!start) return;
      const { card, x: x0, y: y0 } = start;
      if (ghost || swipe) suppress.current = performance.now() + 400;
      if (ghost && card) {
        xNow = x; yNow = y; track();
        if (target) drop(Number(card.dataset.slot), Number(target.dataset.slot));
      } else if (swipe && Math.abs(x-x0) > Math.max(45, Math.abs(y-y0)*1.4)) move(x < x0 ? 1 : -1);
      clean();
    }
    const mouse = (e: MouseEvent) => { if (!e.button && !start?.touch) begin(e.clientX,e.clientY,e.target,false); };
    const drag = (e: MouseEvent) => { if (!start?.touch) slide(e.clientX,e.clientY,e); };
    const up = (e: MouseEvent) => { if (!start?.touch) finish(e.clientX,e.clientY); };
    const touch = (e: TouchEvent) => e.touches.length === 1 ? begin(e.touches[0].clientX,e.touches[0].clientY,e.target,true) : clean();
    const glide = (e: TouchEvent) => { if (start?.touch) slide(e.touches[0].clientX,e.touches[0].clientY,e); };
    const end = (e: TouchEvent) => {
      if ((swipe || ghost) && e.cancelable) e.preventDefault();
      if (start?.touch) finish(e.changedTouches[0].clientX,e.changedTouches[0].clientY);
    };
    const click = (e: MouseEvent) => { if (performance.now() < suppress.current) { e.preventDefault(); e.stopPropagation(); } };
    const stop = (e: Event) => e.preventDefault();
    const controller = new AbortController();
    const signal = controller.signal;
    root.addEventListener("mousedown", mouse, { signal });
    window.addEventListener("mousemove", drag, { signal });
    window.addEventListener("mouseup", up, { signal });
    root.addEventListener("click", click, { capture: true, signal });
    root.addEventListener("dragstart", stop, { signal });
    root.addEventListener("contextmenu", stop, { signal });
    root.addEventListener("touchstart", touch, { passive: true, signal });
    root.addEventListener("touchmove", glide, { passive: false, signal });
    root.addEventListener("touchend", end, { passive: false, signal });
    root.addEventListener("touchcancel", clean, { signal });
    window.addEventListener("blur", clean, { signal });
    return () => { clean(); controller.abort(); };
  }, [move, drop, valid]);
  return ref;
}
