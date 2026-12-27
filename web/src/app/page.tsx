import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import ball from "@/assets/edge-ball.webp";
import { FollowTeam } from "@/components/follow-team";
import { getMeta } from "@/lib/data";
import styles from "@/components/home/start.module.css";

export default function Home() {
  const { current, next } = getMeta().state;
  return (
    <section className={styles.start} aria-labelledby="start-heading">
      <div className={styles.art} aria-hidden>
        <Image src={ball} alt="" preload sizes="(max-width: 767px) 100vw, 69vw" />
      </div>
      <div className={styles.copy}>
        <h1 id="start-heading">FPL Live</h1>
        <p>Track your points, rank and mini-leagues{current ? ` in Gameweek ${current}` : " as matches unfold"}.</p>
        <FollowTeam home />
        <Link href="/explore" prefetch={false} className={styles.explore}>
          Explore GW{next} projections <ArrowUpRight size={19} aria-hidden />
        </Link>
      </div>
    </section>
  );
}
