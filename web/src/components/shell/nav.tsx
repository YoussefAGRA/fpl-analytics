"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Binoculars, CalendarDays, ClipboardList, Crown, Ellipsis, House, Radio, Shield, Shirt, Target, Trophy, X, type LucideIcon } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; note: string; icon: LucideIcon };

/** what a manager opens every week, in the bottom bar of a phone and at the top of the sidebar */
const DAILY: Item[] = [
  { href: "/live", label: "Live", note: "Your points now", icon: Radio },
  { href: "/team", label: "My team", note: "Lineup and transfers", icon: Shirt },
  { href: "/leagues", label: "Leagues", note: "Your mini-leagues", icon: Trophy },
  { href: "/fixtures", label: "Fixtures", note: "Scores and predictions", icon: CalendarDays },
];
const TOOLS: Item[] = [
  { href: "/", label: "Home", note: "The week at a glance", icon: House },
  { href: "/captain", label: "Captain", note: "Armband options", icon: Crown },
  { href: "/planner", label: "Planner", note: "Transfers and chips", icon: ClipboardList },
  { href: "/scout", label: "Scout", note: "Player projections", icon: Binoculars },
  { href: "/teams", label: "Teams", note: "Fixture difficulty", icon: Shield },
  { href: "/backtest", label: "Backtest", note: "How good are we?", icon: Target },
];
/** on a phone these open from a tab inside a daily page (SectionTabs), which stays lit */
const INSIDE: Record<string, string> = { "/planner": "/team", "/teams": "/fixtures" };

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`) || (href === "/scout" && path.startsWith("/players"));
}

function SideLink({ item: { href, label, icon: Icon }, path }: { item: Item; path: string }) {
  const on = active(path, href);
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-3 text-[0.95rem] text-chalk-2 transition-colors hover:bg-stand hover:text-chalk",
        on && "bg-stand text-chalk shadow-[inset_3px_0_0_var(--color-armband)]",
      )}
    >
      <Icon className={cn("size-4 shrink-0", on ? "text-armband" : "text-chalk-3")} aria-hidden />
      {label}
    </Link>
  );
}

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line bg-night px-3 py-6 md:flex">
      <Link href="/" className="mb-6 flex min-h-11 items-center gap-1 px-3">
        <span className="num text-[2rem] text-chalk">FPL</span>
        <span className="num text-[2rem] text-armband">Edge</span>
        <span className="sr-only">, home</span>
      </Link>
      <nav className="flex flex-col gap-1" aria-label="Main">
        {DAILY.map((item) => (
          <SideLink key={item.href} item={item} path={path} />
        ))}
        <p className="mt-5 mb-1 px-3 text-micro text-chalk-3">More</p>
        {TOOLS.map((item) => (
          <SideLink key={item.href} item={item} path={path} />
        ))}
      </nav>
      <p className="mt-auto px-3 pt-6 text-micro text-chalk-3">
        Projections from shot-level data. Not affiliated with the Premier League.
      </p>
    </aside>
  );
}

const TAB = "flex h-full w-full flex-col items-center justify-center gap-1 whitespace-nowrap text-[0.72rem] text-chalk-3";

function TabFace({ icon: Icon, label, on }: { icon: LucideIcon; label: string; on: boolean }) {
  return (
    <>
      <span className={cn("grid h-7 w-12 place-items-center rounded-full", on && "bg-armband/15")}>
        <Icon className={cn("size-5", on && "text-armband")} aria-hidden />
      </span>
      {label}
    </>
  );
}

export function BottomTabs() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const inside = Object.entries(INSIDE).find(([href]) => active(path, href))?.[1];
  const more = !inside && TOOLS.some((t) => active(path, t.href));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-night/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid h-[var(--tab-h)] grid-cols-5">
        {DAILY.map(({ href, label, icon }) => {
          const here = active(path, href);
          const on = here || inside === href;
          return (
            <li key={href}>
              <Link href={href} aria-current={here ? "page" : on ? "true" : undefined} className={cn(TAB, on && "text-chalk")}>
                <TabFace icon={icon} label={label} on={on} />
              </Link>
            </li>
          );
        })}
        <li>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className={cn(TAB, more && "text-chalk")}>
              <TabFace icon={Ellipsis} label="More" on={more} />
            </SheetTrigger>
            <SheetContent
              side="bottom"
              showCloseButton={false}
              className="gap-0 rounded-t-xl border-line bg-stand px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden"
            >
              <div className="flex items-center justify-between">
                <SheetTitle className="heading text-[1.5rem] text-chalk">More</SheetTitle>
                <SheetClose className="-mr-2 grid size-11 place-items-center rounded-md text-chalk-2 hover:text-chalk">
                  <X className="size-5" aria-hidden />
                  <span className="sr-only">Close</span>
                </SheetClose>
              </div>
              <SheetDescription className="sr-only">Every other section of the site</SheetDescription>
              <ul className="mt-1 grid grid-cols-2 gap-2">
                {TOOLS.map(({ href, label, note, icon: Icon }) => {
                  const on = active(path, href);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={on ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={cn("flex h-full min-h-16 items-center gap-3 rounded-md bg-stand-2 px-3 py-2", on && "ring-1 ring-armband")}
                      >
                        <Icon className={cn("size-5 shrink-0", on ? "text-armband" : "text-chalk-2")} aria-hidden />
                        <span className="min-w-0">
                          <span className="block text-[0.92rem] font-semibold text-chalk">{label}</span>
                          <span className="block text-micro text-chalk-2">{note}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </SheetContent>
          </Sheet>
        </li>
      </ul>
    </nav>
  );
}
