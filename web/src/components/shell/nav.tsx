"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Binoculars, ClipboardList, Crown, House, Radio, Shield, Shirt, Target, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", label: "Home", icon: House },
  { href: "/live", label: "Live", icon: Radio },
  { href: "/captain", label: "Captain", icon: Crown },
  { href: "/scout", label: "Scout", icon: Binoculars },
  { href: "/planner", label: "Planner", icon: ClipboardList },
  { href: "/teams", label: "Teams", icon: Shield },
  { href: "/team", label: "My team", icon: Shirt },
];
// the sidebar has room for every section; on a phone the leagues are a tab of the Live page (LiveTabs)
const SIDEBAR = [...TABS.slice(0, 2), { href: "/leagues", label: "Leagues", icon: Trophy }, ...TABS.slice(2), { href: "/backtest", label: "Backtest", icon: Target }];

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`) || (href === "/scout" && path.startsWith("/players"));
}

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-night px-3 py-6 md:flex">
      <Link href="/" className="mb-8 flex min-h-11 items-center gap-1 px-3">
        <span className="num text-[2rem] text-chalk">FPL</span>
        <span className="num text-[2rem] text-armband">Edge</span>
        <span className="sr-only">, home</span>
      </Link>
      <nav className="flex flex-col gap-1" aria-label="Main">
        {SIDEBAR.map(({ href, label, icon: Icon }) => {
          const on = active(path, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-md px-3 text-[0.95rem] text-chalk-2 transition-colors hover:bg-stand hover:text-chalk",
                on && "bg-stand text-chalk shadow-[inset_3px_0_0_var(--color-armband)]",
              )}
            >
              <Icon className={cn("size-[1.1rem]", on ? "text-armband" : "text-chalk-3")} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>
      <p className="mt-auto px-3 text-micro text-chalk-3">
        Projections from shot-level data. Not affiliated with the Premier League.
      </p>
    </aside>
  );
}

export function BottomTabs() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-night/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid h-[var(--tab-h)] grid-cols-7">
        {TABS.map(({ href, label, icon: Icon }) => {
          const on = active(path, href) || (href === "/live" && path === "/leagues");
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1 whitespace-nowrap text-[0.7rem] text-chalk-3",
                  on && "text-chalk",
                )}
              >
                <span className={cn("grid h-7 w-11 place-items-center rounded-full", on && "bg-armband/15")}>
                  <Icon className={cn("size-5", on && "text-armband")} aria-hidden />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
