import Image from "next/image";
import Link from "next/link";
import logo from "@/assets/edge-dark.jpg";
import { CircleHelp } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { TopNav } from "@/components/shell/nav";
import { getMeta } from "@/lib/data";
import { kickoffLabel } from "@/lib/format";

/** On every page: the name of the site, its sections on a wide screen, and the time left before the deadline. */
export function TopBar() {
  const meta = getMeta();
  const gw = meta.state.next;
  const deadline = meta.deadlines[String(gw)] ?? meta.state.next_deadline;
  return (
    <header className="topbar relative z-40 pt-[env(safe-area-inset-top)] lg:sticky lg:top-0">
      <div className="mx-auto flex h-[var(--bar)] max-w-[87rem] items-center gap-3 px-5 lg:gap-1.5 lg:px-10 xl:gap-4">
        <Link href="/" className="-ml-1 flex min-h-11 shrink-0 items-center rounded-md mix-blend-screen">
          <Image src={logo} alt="FPL Edge" preload sizes="96px" className="h-11 w-[5.5rem] object-cover contrast-110 lg:w-24" />
          <span className="sr-only">, home</span>
        </Link>
        <TopNav />
        <p
          className="ml-auto flex min-h-9 items-center gap-1 rounded-full bg-black/45 px-2 text-sm sm:px-4 lg:max-xl:bg-transparent lg:max-xl:px-0 whitespace-nowrap text-white/85"
          title={`Gameweek ${gw} deadline: ${kickoffLabel(deadline, { day: "numeric", month: "short" })}`}
        >
          <Countdown gw={gw} to={deadline} className="font-semibold text-white" />
        </p>
        {/* on a phone the guide would be lost in the More menu; a wide screen has it in the header */}
        <Link href="/guide" className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-full text-white/85 hover:text-white max-[22rem]:hidden lg:hidden">
          <CircleHelp className="size-5" aria-hidden />
          <span className="sr-only">Guide</span>
        </Link>
      </div>
    </header>
  );
}
