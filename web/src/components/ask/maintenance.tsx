import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageTitle } from "@/components/bits";

const MEANWHILE = [
  { href: "/captain", label: "Captain", note: "Who to give the armband" },
  { href: "/planner", label: "Planner", note: "Transfers and chips for your team" },
  { href: "/scout", label: "Scout", note: "Every player's projection" },
  { href: "/teams", label: "Teams", note: "Who has the best fixtures" },
];

/** What /ask shows while the assistant is closed (lib/assistant/open.ts). */
export function Maintenance() {
  return (
    <>
      <PageTitle title="Under maintenance" sub="Ask Edge is closed while we improve it. Until it is back, these pages have the answers." />
      <ul className="grid gap-2 sm:grid-cols-2">
        {MEANWHILE.map(({ href, label, note }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-20 items-center justify-between gap-4 rounded-md bg-stand px-5 py-4 hover:bg-stand-2">
              <span>
                <span className="block text-lg font-semibold text-chalk">{label}</span>
                <span className="block text-base text-chalk-2">{note}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-chalk-3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
