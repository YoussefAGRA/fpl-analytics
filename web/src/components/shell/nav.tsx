"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Popover } from "radix-ui";
import { ChevronDown, Binoculars, CalendarDays, CircleHelp, ClipboardList, Compass, Crown, Ellipsis, House, MessageCircle, Radio, Shield, Shirt, Target, Trophy, X, type LucideIcon } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ASK_OPEN } from "@/lib/assistant/open";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; note: string; icon: LucideIcon };

/** what a manager opens every week, in the bottom bar of a phone and first in the header */
const DAILY: Item[] = [
  { href: "/live", label: "Live", note: "Your points now", icon: Radio },
  { href: "/team", label: "My team", note: "Lineup and transfers", icon: Shirt },
  { href: "/leagues", label: "Leagues", note: "Your mini-leagues", icon: Trophy },
  { href: "/fixtures", label: "Fixtures", note: "Scores and predictions", icon: CalendarDays },
];
const TOOLS: Item[] = [
  { href: "/", label: "Home", note: "Your FPL ID and live score", icon: House },
  { href: "/explore", label: "Explore", note: "The week's projections", icon: Compass },
  { href: "/ask", label: "Ask", note: ASK_OPEN ? "Your FPL questions" : "Under maintenance", icon: MessageCircle },
  { href: "/captain", label: "Captain", note: "Armband options", icon: Crown },
  { href: "/planner", label: "Planner", note: "Transfers and chips", icon: ClipboardList },
  { href: "/scout", label: "Scout", note: "Player projections", icon: Binoculars },
  { href: "/teams", label: "Teams", note: "Fixture difficulty", icon: Shield },
  { href: "/backtest", label: "Backtest", note: "How good are we?", icon: Target },
  { href: "/guide", label: "Guide", note: "Your week in five steps", icon: CircleHelp },
];
/** on a phone these open from a tab inside a daily page (SectionTabs), which stays lit */
const INSIDE: Record<string, string> = { "/planner": "/team", "/teams": "/fixtures" };

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`) || (href === "/scout" && path.startsWith("/players"));
}

/** Every section in the header, on a screen wide enough for one line. */
export function TopNav() {
  const path = usePathname();
  const home = path === "/";
  return (
    <nav className={cn("hidden items-center lg:flex", home && "ml-5 gap-4")} aria-label="Main" data-home={home || undefined}>
      {(home ? DAILY : [...DAILY, ...TOOLS]).map(({ href, label }) => {
        const on = active(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-11 items-center justify-center rounded-full px-1 text-sm font-medium whitespace-nowrap text-white/80 transition-colors hover:text-white xl:px-2 xl:text-base min-[90rem]:px-3",
              on && "font-semibold text-white underline decoration-2 underline-offset-8",
              // the logo beside it goes there too, and a small laptop has no room for both
              href === "/" && "max-xl:hidden",
            )}
          >
            {label}
          </Link>
        );
      })}
      {home && (
        <Popover.Root>
          <Popover.Trigger className="flex min-h-11 cursor-pointer items-center gap-1 px-2 font-medium text-white/80 hover:text-white">
            More <ChevronDown aria-hidden size={16} />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="start" sideOffset={8} aria-label="More tools"
              className="z-50 max-h-[var(--radix-popover-content-available-height)] w-56 overflow-auto rounded-lg bg-stand p-2">
              {TOOLS.filter((item) => item.href !== "/").map(({ href, label, icon: Icon }) => (
                <Popover.Close key={href} asChild>
                  <Link href={href} className="flex min-h-11 items-center gap-3 rounded-md px-3 hover:bg-stand-2">
                    <Icon size={18} aria-hidden />{label}
                  </Link>
                </Popover.Close>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </nav>
  );
}

const TAB = "flex h-full w-full flex-col items-center justify-center gap-1 whitespace-nowrap text-xs text-chalk-3";

function TabFace({ icon: Icon, label, on }: { icon: LucideIcon; label: string; on: boolean }) {
  return (
    <>
      <span className={cn("grid h-7 w-12 place-items-center rounded-full", on && "bg-chalk text-night")}>
        <Icon className="size-5" aria-hidden />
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
      className="fixed inset-x-0 bottom-0 z-40 bg-stand pb-[env(safe-area-inset-bottom)] lg:hidden"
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
              className="gap-0 rounded-t-xl border-line bg-stand px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden"
            >
              <div className="flex items-center justify-between">
                <SheetTitle className="heading text-2xl text-chalk">More</SheetTitle>
                <SheetClose className="-mr-2 grid size-11 place-items-center rounded-full text-chalk-2 hover:text-chalk">
                  <X className="size-5" aria-hidden />
                  <span className="sr-only">Close</span>
                </SheetClose>
              </div>
              <SheetDescription className="sr-only">Every other section of the site</SheetDescription>
              <ul className="mt-1 grid grid-cols-2 gap-2">
                {TOOLS.map(({ href, label, note, icon: Icon }) => {
                  const on = active(path, href);
                  return (
                    <li key={href} className="odd:last:col-span-2">
                      <Link
                        href={href}
                        aria-current={on ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={cn("flex h-full min-h-16 items-center gap-3 rounded-md bg-stand-2 px-3 py-2", on && "bg-chalk")}
                      >
                        <Icon className={cn("size-5 shrink-0", on ? "text-night" : "text-chalk-2")} aria-hidden />
                        <span className="min-w-0">
                          <span className={cn("block text-base font-semibold", on ? "text-night" : "text-chalk")}>{label}</span>
                          <span className={cn("block text-xs", on ? "text-night" : "text-chalk-2")}>{note}</span>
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
