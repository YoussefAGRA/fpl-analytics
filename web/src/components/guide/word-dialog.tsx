"use client";

import Link from "next/link";
import { useRef } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";

export type Word = { id: string; name: string; text: string; /** the word at work, with the numbers of the week */ figure: React.ReactNode; lit: string; href: string; cta: string };

export type Opener = { x: number; y: number; el: HTMLElement | null };

/**
 * One word of the guide in a card that flips out of the label it was opened from and leans towards the pointer. The
 * figure stands in front of the card, in the club's light; the next word is one tap away.
 */
export function WordDialog({ open, word, from, words, onMove, onClose }: { open: boolean; word: Word; /** where on the page it was opened, from the middle of the screen */ from: Opener; words: Word[]; onMove: (w: Word) => void; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const next = words[words.findIndex((w) => w.id === word.id) + 1];

  function lean(e: React.PointerEvent) {
    const el = card.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--ry", `${(((e.clientX - r.left) / r.width - 0.5) * 9).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(((e.clientY - r.top) / r.height - 0.5) * -7).toFixed(2)}deg`);
  }
  const straight = () => {
    card.current?.style.removeProperty("--rx");
    card.current?.style.removeProperty("--ry");
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="word-shade" />
        <Dialog.Content
          className="word"
          style={{ "--dx": `${from.x}px`, "--dy": `${from.y}px`, "--lit": word.lit } as React.CSSProperties}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            from.el?.focus({ preventScroll: true });
          }}
          onPointerMove={lean}
          onPointerLeave={straight}
          onClick={(e) => e.target === e.currentTarget && onClose()}
        >
          <div ref={card} className="word-card">
            <div key={word.id} className="word-figure">
              {word.figure}
            </div>
            <div className="p-5 lg:p-7">
              <Dialog.Title className="heading text-3xl text-chalk lg:text-4xl">{word.name}</Dialog.Title>
              <Dialog.Description className="mt-3 text-base text-pretty text-chalk-2 lg:text-lg">{word.text}</Dialog.Description>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href={word.href} className="btn">
                  {word.cta}
                </Link>
                {next && (
                  <button type="button" className="btn-2" onClick={() => onMove(next)}>
                    Next: {next.name}
                  </button>
                )}
              </div>
            </div>
            <Dialog.Close className="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-black/55 text-white hover:bg-black/80">
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
