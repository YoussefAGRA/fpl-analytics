"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS = {
  team: { label: "My team views", views: [{ href: "/team", label: "Squad" }, { href: "/planner", label: "Planner" }] },
  fixtures: { label: "Fixtures views", views: [{ href: "/fixtures", label: "Matches" }, { href: "/teams", label: "Difficulty" }] },
};

/** On a phone two pages can share one place in the bottom bar: this switches between them. The header of a wide screen lists both. */
export function SectionTabs({ group }: { group: keyof typeof GROUPS }) {
  const path = usePathname();
  const { label, views } = GROUPS[group];
  return (
    <nav aria-label={label} className="seg mb-6 lg:hidden">
      {views.map((v) => {
        const on = path === v.href;
        return (
          <Link
            key={v.href}
            href={v.href}
            aria-current={on ? "page" : undefined}
            className="flex-1 text-base"
          >
            {v.label}
          </Link>
        );
      })}
    </nav>
  );
}
