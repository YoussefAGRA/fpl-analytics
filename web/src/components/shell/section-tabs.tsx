"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const GROUPS = {
  team: { label: "My team views", views: [{ href: "/team", label: "Squad" }, { href: "/planner", label: "Planner" }] },
  fixtures: { label: "Fixtures views", views: [{ href: "/fixtures", label: "Matches" }, { href: "/teams", label: "Difficulty" }] },
};

/** On a phone two pages can share one place in the bottom bar: this switches between them. The sidebar lists both. */
export function SectionTabs({ group }: { group: keyof typeof GROUPS }) {
  const path = usePathname();
  const { label, views } = GROUPS[group];
  return (
    <nav aria-label={label} className="mb-4 flex rounded-md bg-stand p-1 md:hidden">
      {views.map((v) => {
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
