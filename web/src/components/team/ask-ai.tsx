"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, MessageSquareText, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { askText, QUESTIONS, type AskInput, type Question } from "@/components/team/ask";
import type { EntryData } from "@/lib/types";

const TABS: { v: Question; l: string }[] = [
  { v: "transfers", l: "Transfers" },
  { v: "captain", l: "Captain" },
  { v: "compare", l: "Compare" },
];
const CHATS = [
  { name: "ChatGPT", href: "https://chatgpt.com/" },
  { name: "Claude", href: "https://claude.ai/new" },
  { name: "Gemini", href: "https://gemini.google.com/app" },
];

type Plan = AskInput["plan"];

/** the browser's language, named in English for the AI ("French") */
function browserLanguage() {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(navigator.language.split("-")[0]);
  } catch {
    return undefined;
  }
}

/**
 * "Ask your AI" (lot 19): a text with the squad, the projections and the optimiser's plan, to paste into whichever
 * AI chat the reader already uses. The site calls no AI and sends the text nowhere.
 */
export function AskAI({ entry, onChoose, ...rest }: Omit<AskInput, "kind" | "own" | "plan" | "language" | "entry"> & { entry: EntryData; /** go and pick the players to compare */ onChoose: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Question>("transfers");
  const [own, setOwn] = useState("");
  // undefined: still searching; null: no answer
  const [plan, setPlan] = useState<Plan | undefined>(undefined);
  const [copied, setCopied] = useState<"yes" | "by hand" | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const choosing = useRef(false);

  // the plan is asked for once, when the transfers question is first on screen; leaving early drops the request
  const wanted = open && kind === "transfers" && plan === undefined;
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const r = await fetch("/api/optimize", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ squad: entry.squad, bank: entry.bank, ft: entry.ft, sell: entry.sell, horizon: rest.gws.length, max_hits: 2, max_total_hits: 2, risk: "balanced" }),
        });
        const data = await r.json();
        if (!controller.signal.aborted) setPlan(r.ok && data.plan?.length ? data : null);
      } catch {
        if (!controller.signal.aborted) setPlan(null);
      }
    })();
    return () => controller.abort();
  }, [wanted, entry, rest.gws.length]);

  const short = kind === "compare" && rest.compare.length < 2;
  const waiting = kind === "transfers" && plan === undefined;
  const text = open && !short && !waiting ? askText({ ...rest, entry, kind, own, plan: plan ?? null, language: browserLanguage() }) : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      // no permission, or an old browser: leave the text selected for the reader to copy
      area.current?.focus();
      area.current?.select();
      setCopied("by hand");
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); setCopied(null); }}>
      <Dialog.Trigger className="btn">
        <MessageSquareText className="size-4" aria-hidden />
        Ask your AI
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 data-open:animate-in data-open:fade-in-0" />
        <Dialog.Content
          onCloseAutoFocus={(e) => {
            if (!choosing.current) return;
            choosing.current = false;
            e.preventDefault();
            onChoose();
          }}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-xl bg-stand text-chalk data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-6 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[min(40rem,calc(100vw-2.5rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
        >
          {/* scrolls inside the rounded box: Chrome leaves the corners unpainted when one box does both */}
          <div className="min-h-0 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:my-4 sm:px-7 sm:py-3">
            <Dialog.Title className="heading pr-12 text-3xl text-chalk">Ask your AI</Dialog.Title>
            <Dialog.Description className="mt-2 text-base text-pretty text-chalk-2">
              Copy your squad, our projections and the transfer plan as one text, then paste it into the AI chat you already use. Your name and FPL ID are left out.
            </Dialog.Description>
            <Dialog.Close className="absolute top-3 right-3 grid size-11 place-items-center rounded-full text-chalk-2 hover:text-chalk">
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </Dialog.Close>

            <div role="radiogroup" aria-label="What to ask about" className="seg mt-5 bg-stand-2">
              {TABS.map((t) => (
                <button key={t.v} type="button" role="radio" aria-checked={kind === t.v} onClick={() => { setKind(t.v); setCopied(null); }} className="flex-1 text-base">
                  {t.l}
                </button>
              ))}
            </div>

            {short ? (
              <div className="mt-5">
                <p className="text-base text-chalk-2">Choose two or three players to compare first.</p>
                <button type="button" className="btn mt-4" onClick={() => { choosing.current = true; setOpen(false); }}>
                  Choose players
                </button>
              </div>
            ) : (
              <>
                <label className="mt-5 block">
                  <span className="mb-1 block text-sm text-chalk-2">Your question, in any language (optional)</span>
                  <textarea
                    value={own}
                    onChange={(e) => { setOwn(e.target.value); setCopied(null); }}
                    rows={3}
                    maxLength={500}
                    placeholder={QUESTIONS[kind]}
                    className="block w-full resize-none rounded-md bg-stand-2 px-4 py-3 text-base text-chalk placeholder:text-chalk-3"
                  />
                </label>

                {waiting ? (
                  <div className="mt-4" role="status">
                    <p className="text-base text-chalk-2">Searching for your best transfers. This takes a few seconds.</p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stand-2">
                      <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-chalk-2" />
                    </div>
                  </div>
                ) : (
                  <>
                    {kind === "transfers" && plan === null && (
                      <p role="alert" className="mt-4 text-base text-chalk">
                        The optimiser did not answer, so the text has no transfer plan.{" "}
                        <button type="button" onClick={() => setPlan(undefined)} className="min-h-11 font-semibold underline underline-offset-4">
                          Try again
                        </button>
                      </p>
                    )}
                    <button type="button" onClick={() => void copy()} className="btn mt-4 w-full">
                      {copied === "yes" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                      {copied === "yes" ? "Copied" : "Copy the text"}
                    </button>
                    <p role="status" className="mt-3 text-base text-chalk-2">
                      {copied === "yes" ? "Now open your AI chat and paste it:" : copied === "by hand" ? "Your browser did not allow the copy. The text below is selected: copy it, then open your AI chat." : "Then paste it into:"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {CHATS.map((c) => (
                        <a key={c.name} href={c.href} target="_blank" rel="noopener noreferrer" className="btn-2 max-sm:gap-1 max-sm:px-3.5">
                          {c.name}
                          <ArrowUpRight className="size-4" aria-hidden />
                          <span className="sr-only"> (new tab)</span>
                        </a>
                      ))}
                    </div>
                    <label className="mt-5 block">
                      <span className="mb-1 block text-sm text-chalk-2">What will be copied</span>
                      <textarea ref={area} readOnly value={text} rows={7} className="block w-full resize-none rounded-md bg-night px-4 py-3 text-sm text-chalk-2" />
                    </label>
                    <p className="mt-3 text-sm text-chalk-3">An AI can misread figures or invent them. Check its advice against this page before you confirm a transfer.</p>
                  </>
                )}
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
