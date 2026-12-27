import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { CutOut } from "@/components/cut-out";
import { FollowTeam } from "@/components/follow-team";
import { getCaptain, getMeta, playerMap } from "@/lib/data";
import styles from "@/components/home/start.module.css";

export default function Home() {
  const players = playerMap();
  const lineup = getCaptain().candidates.map(({ id }) => players.get(id)).filter((p) => p?.photo).slice(0, 3);
  const gw = getMeta().state.next;

  return (
    <section className={styles.start} aria-labelledby="start-heading">
      <div className={styles.art} aria-hidden>
        <div className={styles.pitch} />
        {lineup.map((p) => p && (
          <CutOut key={p.id} src={p.photo} priority sizes="(min-width: 900px) 40vw, 68vw" className={styles.player} />
        ))}
      </div>
      <div className={styles.copy}>
        <h1 id="start-heading">Your team, <em>live.</em></h1>
        <p>Follow your FPL points, rank and mini-leagues as the matches unfold.</p>
        <FollowTeam home />
        <Link href="/explore" prefetch={false} className={styles.explore}>
          Explore GW{gw} projections <ArrowUpRight size={16} aria-hidden />
        </Link>
      </div>
    </section>
  );
}
