"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const VIEWS = [
  { href: "/live", label: "My points" },
  { href: "/leagues", label: "My leagues" },
];

/** On a phone the two live pages share one place in the bottom bar: this switches between them. */
export function LiveTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Live views" className="mb-4 flex rounded-md bg-stand p-1 md:hidden">
      {VIEWS.map((v) => {
        const on = path === v.href;
        return (
          <Link
            key={v.href}
            href={v.href}
            aria-current={on ? "page" : undefined}
            className={cn("grid min-h-11 flex-1 place-items-center rounded text-[0.9rem]", on ? "bg-armband font-semibold text-night" : "text-chalk-2 hover:text-chalk")}
          >
            {v.label}
          </Link>
        );
      })}
    </nav>
  );
}
