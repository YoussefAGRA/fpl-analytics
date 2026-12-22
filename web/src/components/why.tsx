"use client";

import { useEffect, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/** "Why?" drawer: the evidence behind a number, kept out of the page until asked for. */
export function Why({ title, summary, children, label = "Why?" }: { title: string; summary?: string; children: React.ReactNode; label?: string }) {
  const wide = useWide();
  return (
    <Sheet>
      <SheetTrigger className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-[0.85rem] text-chalk-2 hover:bg-stand-2 hover:text-chalk">
        <CircleHelp className="size-4" aria-hidden />
        {label}
      </SheetTrigger>
      <SheetContent
        side={wide ? "right" : "bottom"}
        className="max-h-[85dvh] overflow-y-auto border-line bg-stand pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-chalk md:max-h-none"
      >
        <SheetHeader>
          <SheetTitle className="heading text-[1.6rem] text-chalk">{title}</SheetTitle>
          {summary && <SheetDescription className="text-chalk-2">{summary}</SheetDescription>}
        </SheetHeader>
        <div className="space-y-4 px-4 text-[0.9rem] text-chalk-2">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
