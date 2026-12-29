import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { CutOut } from "./cut-out";
import styles from "./pitch-card.module.css";

type CardProps = {
  name: string;
  photo: string | null;
  kit?: string;
  value: string | number;
  armband?: "C" | "TC" | "V";
  change?: "In" | "On" | "Off";
  status?: { text: ReactNode; live: boolean };
  badges?: ReactNode;
  fixture?: ReactNode;
  slot?: number;
  target?: boolean;
  onInspect?: () => void;
  description?: string;
  profile?: { href: string; title: string };
};

export function PitchCard({ slot, target, name, photo, kit, value, armband, change, status, badges, fixture, onInspect, description, profile }: CardProps) {
  const initials = name.split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("");
  const content = (
    <span data-pitch-card role={description ? "img" : undefined} aria-label={description} className={styles.card} style={{ "--shirt": kit } as CSSProperties} data-live={status?.live || undefined}>
      <span className={styles.portrait}>
        <CutOut key={photo} src={photo} sizes="(max-width: 540px) 116px, 168px" className={styles.photo} />
        <span className={styles.initials} aria-hidden>{initials}</span>
      </span>
      {armband && <span className={styles.armband} data-role={armband}>{armband}</span>}
      {change && <span className={styles.change} data-off={change === "Off" || undefined}>{change}</span>}
      {badges}
      <span className={styles.label} data-fixture={fixture ? true : undefined}>
        <span className={styles.name} data-long={name.length > 9 || undefined}>{name}</span>
        {fixture ?? <span className={styles.value}>{value}</span>}
        {status && <span className={styles.status}>{status.text}</span>}
      </span>
    </span>
  );

  if (onInspect) return (
    <button type="button" data-slot={slot} data-target={target} className={styles.slot} onClick={onInspect} aria-haspopup="dialog">{content}</button>
  );
  if (!profile) return <div className={styles.slot}>{content}</div>;
  const role = armband && { C: "captain", TC: "triple captain", V: "vice-captain" }[armband];
  return (
    <Link className={styles.slot} href={profile.href} title={profile.title}>
      {content}
      <span className="sr-only"> projected points{role && `, ${role}`}{change && ", transferred in"}</span>
    </Link>
  );
}

export function PitchBoard({ rows, bench, boosted, live }: {
  rows: ReactNode[][];
  bench: ReactNode[];
  boosted?: boolean;
  live?: boolean;
}) {
  return (
    <div className={styles.board} data-live-board={live || undefined}>
      <div className={`turf ${styles.field}`}>
        {rows.map((row, i) => row.length > 0 && <div key={i} className={styles.row}>{row}</div>)}
      </div>
      {bench.length > 0 && (
        <div className={styles.bench} data-boosted={boosted || undefined}>
          <div className={styles.caption}>{boosted ? "Bench (boosted)" : "Bench"}</div>
          <div className={styles.row}>{bench}</div>
        </div>
      )}
    </div>
  );
}
