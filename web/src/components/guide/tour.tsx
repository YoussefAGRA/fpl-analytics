"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { WordDialog, type Opener, type Word } from "@/components/guide/word-dialog";
import type { Stadium, StadiumScene } from "@/lib/stadium/stadium";

export type Stop = { id: string; name: string; title: string; text: string; href: string; cta: string; words: string[] };

/** where a pop-up opens from: the middle of what was pressed, seen from the middle of the screen */
const origin = (el: HTMLElement): Opener => {
  const r = el.getBoundingClientRect();
  return { el, x: r.left + r.width / 2 - window.innerWidth / 2, y: r.top + r.height / 2 - window.innerHeight / 2 };
};

/**
 * The walk through the stadium: the reader's scrolling moves the camera from stop to stop, each with its text, one way
 * in and three words that open a pop-up. Without WebGL2 (or without JavaScript) the same text and words stand in a plain
 * page. With reduced motion the camera cuts from one still view to the next.
 */
export function Tour({ scene, stops, words, lit, children }: { scene: StadiumScene; stops: Stop[]; words: Word[]; lit: string; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const stadium = useRef<Stadium>(null);
  const [mode, setMode] = useState<"flat" | "3d" | "still">("flat");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<{ word: Word; from: Opener } | null>(null);
  const byId = new Map(words.map((w) => [w.id, w]));

  useEffect(() => {
    const track = root.current!;
    const box = view.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    let off = false;
    let raf = 0;
    let engine: Stadium = null;
    let dirty = true;
    let seen = true;
    let last = 0;
    let shownStop = -1;
    let frames = 0;
    const parts = [...track.querySelectorAll<HTMLElement>("[data-stop]")];
    const bars = [...track.querySelectorAll<HTMLElement>("[data-bar]")];
    const touch = () => (dirty = true);

    /** how far the reader has walked: 2.4 is on the way from the third part to the fourth */
    function progress() {
      const pin = parts[0].firstElementChild!.clientHeight;
      const top = track.getBoundingClientRect().top;
      let y = -top;
      for (let i = 0; i < parts.length; i++) {
        const stay = parts[i].offsetHeight - pin;
        if (y < stay || i === parts.length - 1) return { to: i, held: Math.min(1, Math.max(0, y / stay)) };
        y -= stay;
        if (y < pin) return { to: i + y / pin, held: 1 - y / pin };
        y -= pin;
      }
      return { to: 0, held: 0 };
    }

    /** the text stands beside the scene on a computer and on a phone on its side, below it on an upright one */
    const large = window.matchMedia("(width >= 64rem)");
    const short = window.matchMedia("(orientation: landscape) and (width < 64rem) and (height < 32rem)");
    const beside = (w: number, h: number) => (large.matches && w > h * 1.05) || short.matches;
    /** what the bar at the bottom of a phone takes */
    const foot = (part: HTMLElement) => parseFloat(getComputedStyle(part.firstElementChild!).paddingBottom);

    /** tells the camera what the text leaves free at each stop: beside it on a wide screen, above it on a phone */
    function clear() {
      const [w, h] = [box.clientWidth, box.clientHeight];
      const wide = beside(w, h);
      engine!.leave(
        parts.map((p, i) => {
          const text = p.querySelector<HTMLElement>("[data-text]")!;
          const labels = i ? 46 : 0;
          if (!wide) return { l: 10, r: w - 10, t: (i ? 56 : 76) + labels, b: text.offsetTop - 14 };
          return { l: text.offsetLeft + (p.firstElementChild as HTMLElement).offsetLeft + text.offsetWidth + 24, r: w - 28, t: (large.matches ? 84 : 48) + labels, b: h - (large.matches ? 92 : foot(p)) };
        }),
      );
    }

    /** hangs each label over its place in the stadium, inside the screen, clear of the text and of one another */
    const shift = new Map<string, { x: number; y: number }>();
    const rest = new Map<string, { x: number; y: number }>();
    function hang(dt: number) {
      const { stop: there, at } = engine!.labels();
      // gone with the text of their step, when the reader scrolls on
      const stop = there >= 0 && Math.abs(parts[there].firstElementChild!.getBoundingClientRect().top) < 60 ? there : -1;
      if (stop !== shownStop) {
        shownStop = stop;
        shift.clear();
        rest.clear();
        parts.forEach((p, i) => p.toggleAttribute("data-arrived", i === stop));
      }
      if (stop < 1) return;
      const pinned = parts[stop].firstElementChild!;
      const base = pinned.getBoundingClientRect();
      const text = pinned.querySelector("[data-text]")!.getBoundingClientRect();
      const wide = beside(base.width, base.height);
      const lg = large.matches;
      const floor = !wide ? text.top - base.top - 10 : base.height - (lg ? 96 : foot(parts[stop]));
      const taken: { l: number; r: number; t: number; b: number }[] = [];
      for (const li of pinned.querySelectorAll<HTMLElement>("[data-word]")) {
        const p = at[li.dataset.word!];
        li.toggleAttribute("data-lost", !p);
        if (!p) continue;
        const [w, h] = [li.offsetWidth, li.offsetHeight];
        const left = wide ? text.right + 12 : 10;
        let x = Math.min(base.width - 10 - w, Math.max(left, p.x - w / 2));
        let y = Math.min(p.y - 30, floor) - h;
        const roof = lg ? 84 : 56; // under the header, or under the steps
        y = Math.max(y, roof);
        for (let tries = 0; tries < 4; tries++) {
          const hit = taken.find((b) => x < b.r + 6 && x + w > b.l - 6 && y < b.b + 6 && y + h > b.t - 6);
          if (hit) y = hit.t - h - 8 >= roof ? hit.t - h - 8 : hit.b + 8;
        }
        [x, y] = [Math.round(x), Math.round(y)];
        // the camera sways, a label keeps still to be read and pressed: only its line follows, until it is too far off
        const id = li.dataset.word!;
        const old = rest.get(id);
        if (old && Math.hypot(old.x - x, old.y - y) < 16 && !taken.some((b) => old.x < b.r + 4 && old.x + w > b.l - 4 && old.y < b.b + 4 && old.y + h > b.t - 4)) ({ x, y } = old);
        rest.set(id, { x, y });
        taken.push({ l: x, r: x + w, t: y, b: y + h });
        const was = shift.get(id);
        if (was && !still && Math.hypot(was.x - x, was.y - y) > 0.5) {
          const k = 1 - Math.exp(-14 * dt);
          [x, y] = [was.x + (x - was.x) * k, was.y + (y - was.y) * k];
        }
        shift.set(id, { x, y });
        li.style.transform = `translate(${x}px, ${y - base.top}px)`;
        li.style.setProperty("--px", `${(p.x - x).toFixed(1)}px`);
        li.style.setProperty("--py", `${Math.max(0, p.y - y - h).toFixed(1)}px`);
      }
    }

    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const { to, held } = progress();
      const at = Math.round(to);
      setActive(at);
      bars.forEach((b, i) => b.style.setProperty("--done", String(Math.min(1, Math.max(0, to - (i + 1) >= 0.5 ? 1 : at === i + 1 ? 0.15 + 0.85 * (to < i + 1 ? 0 : to > i + 1 ? 1 : held) : 0)))));
      if (!engine || !seen || document.hidden) return void (last = now);
      if (still && !dirty && now - last < 1000) return; // the clock on the screen still runs
      if (engine.resting && !dirty && now - last < 120) return;
      dirty = false;
      if (frames++ % 20 === 0) clear();
      const dt = Math.min(0.25, (now - last) / 1000);
      engine.frame(dt, to, held);
      last = now;
      hang(dt);
      canvas.dataset.ready = "";
    }

    const watch = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    const size = new ResizeObserver(() => {
      engine?.resize(box.clientWidth, box.clientHeight);
      frames = 0;
      touch();
    });

    let from: { x: number; y: number; id: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && !e.target.closest("a, button, [role=dialog]")) from = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "mouse") engine?.pointer(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5);
      if (!from || e.pointerId !== from.id) return;
      engine?.look(e.clientX - from.x, e.clientY - from.y, true);
      from = { ...from, x: e.clientX, y: e.clientY };
      touch();
    };
    const up = () => {
      if (from) engine?.look(0, 0, false);
      from = null;
      touch();
    };
    const lost = (e: Event) => {
      e.preventDefault();
      engine = stadium.current = null;
      canvas.remove();
      setMode("flat");
    };

    async function build() {
      const { createStadium } = await import("@/lib/stadium/stadium");
      // the site's own font, for what is written in the stadium. Not the whole list: the spare one stands on Arial, and
      // asking for it fails where there is none, as on Android
      const [family] = getComputedStyle(document.body).fontFamily.split(",");
      await document.fonts.load(`800 40px ${family}`).catch(() => {});
      if (off) return;
      try {
        engine = createStadium(canvas, scene, { still, onChange: touch });
      } catch (e) {
        console.warn(e);
      }
      if (!engine) return;
      stadium.current = engine;
      box.prepend(canvas);
      engine.resize(box.clientWidth, box.clientHeight);
      engine.load();
      setMode(still ? "still" : "3d");
      frames = 0;
      touch();
    }

    watch.observe(track);
    size.observe(box);
    canvas.addEventListener("webglcontextlost", lost);
    track.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("scroll", touch, { passive: true });
    raf = requestAnimationFrame(tick);
    void build();
    return () => {
      off = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      size.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      track.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("scroll", touch);
      parts.forEach((p) => p.removeAttribute("data-arrived"));
      stadium.current = null;
      engine?.dispose();
      canvas.remove();
      setMode("flat");
    };
  }, [scene]);

  function goTo(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    e.preventDefault();
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: calm ? "instant" : "smooth" });
  }
  function show(word: Word, from: Opener) {
    stadium.current?.focusOn(stops[active - 1]?.words.includes(word.id) ? word.id : null);
    setShown({ word, from });
    setOpen(true);
  }
  function close() {
    stadium.current?.focusOn(null);
    setOpen(false);
  }

  return (
    <>
      <div ref={root} className="tour" data-mode={mode} style={{ "--lit": lit } as React.CSSProperties}>
        <nav aria-label="Steps of the week" className="tour-rail" data-start={active === 0 || undefined}>
          <div>
            {stops.map((s, i) => (
              <a key={s.id} href={`#${s.id}`} onClick={(e) => goTo(e, s.id)} aria-current={active === i + 1 ? "step" : undefined}>
                <span data-bar className="tour-bar" />
                <span className="max-lg:sr-only">{s.name}</span>
              </a>
            ))}
          </div>
        </nav>
        <div ref={view} className="tour-view" />

        <section data-stop aria-labelledby="guide-h" className="tour-stop">
          <div>
            <div data-text className="tour-text">
              {children}
              <div className="mt-6 flex flex-wrap gap-2">
                <a href={`#${stops[0].id}`} onClick={(e) => goTo(e, stops[0].id)} className="btn">
                  Start the tour
                </a>
                <a href="#words" onClick={(e) => goTo(e, "words")} className="btn-2">
                  All the words
                </a>
              </div>
            </div>
            <p className="tour-hint">Scroll to walk, drag to look around</p>
          </div>
        </section>

        {stops.map((s, i) => (
          <section key={s.id} id={s.id} data-stop aria-labelledby={`${s.id}-h`} className="tour-stop">
            <div>
              <div data-text className="tour-text">
                <h2 id={`${s.id}-h`} className="heading text-4xl text-balance text-chalk short:text-3xl lg:text-5xl xl:text-6xl">
                  {s.title}
                </h2>
                <p className="mt-3 max-w-[46ch] text-base text-pretty text-chalk-2 short:mt-2 lg:mt-4 lg:text-lg">{s.text}</p>
                <div className="mt-5 flex flex-wrap gap-2 short:mt-3">
                  <Link href={s.href} className="btn">
                    {s.cta}
                  </Link>
                  <a href={`#${stops[i + 1]?.id ?? "words"}`} onClick={(e) => goTo(e, stops[i + 1]?.id ?? "words")} className="btn-2">
                    {stops[i + 1] ? `Next: ${stops[i + 1].name.toLowerCase()}` : "All the words"}
                  </a>
                  {i === stops.length - 1 && mode === "3d" && (
                    <button type="button" className="btn-2" onClick={() => stadium.current?.shoot()}>
                      Shoot again
                    </button>
                  )}
                </div>
              </div>
              <ul className="tour-words" aria-label={`Words of this step: ${s.name.toLowerCase()}`}>
                {s.words.map((id) => (
                  <li key={id} data-word={id}>
                    <button type="button" className="tour-word" aria-haspopup="dialog" onClick={(e) => show(byId.get(id)!, origin(e.currentTarget))}>
                      {byId.get(id)!.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>

      <section id="words" aria-labelledby="words-h" className="scroll-mt-6 pt-16 lg:scroll-mt-28 lg:pt-24">
        <h2 id="words-h" className="heading text-4xl text-chalk lg:text-6xl">
          Every word, explained
        </h2>
        <p className="mt-4 text-lg text-chalk-2">Open one to see it with this week&apos;s real numbers</p>
        <div className="mt-10 grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-5 lg:gap-x-4">
          {stops.map((s) => (
            <div key={s.id}>
              <h3 className="heading text-2xl text-chalk">{s.name}</h3>
              <ul className="mt-3 grid gap-1.5">
                {s.words.map((id) => (
                  <li key={id}>
                    <button type="button" aria-haspopup="dialog" onClick={(e) => show(byId.get(id)!, origin(e.currentTarget))} className="min-h-12 w-full rounded-md bg-stand px-4 py-2 text-left text-base font-semibold text-chalk hover:bg-stand-2">
                      {byId.get(id)!.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {shown && <WordDialog open={open} {...shown} words={words} onMove={(w) => show(w, shown.from)} onClose={close} />}
    </>
  );
}
