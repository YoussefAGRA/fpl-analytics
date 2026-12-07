"use client";

import Image from "next/image";
import { useState } from "react";

/** Player cut-out over a glow in the club colour. Falls back to initials when the photo is missing. */
export function PlayerPhoto({
  src,
  name,
  glow,
  size = 56,
  priority = false,
  className = "",
}: {
  src: string | null;
  name: string;
  glow?: string;
  size?: number;
  priority?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const h = Math.round(size * (140 / 110));
  const initials = name
    .split(/[\s.-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
  return (
    <span
      className={`relative inline-block shrink-0 overflow-hidden ${className}`}
      style={{
        width: size,
        height: h,
        background: `radial-gradient(70% 60% at 50% 70%, ${glow ?? "#8794a6"}55, transparent 70%)`,
      }}
    >
      {src && !failed ? (
        <Image
          src={src}
          alt={name}
          fill
          sizes={`${size}px`}
          priority={priority}
          className="object-contain object-bottom"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="num absolute inset-0 grid place-items-center text-chalk-2" style={{ fontSize: size * 0.42 }} aria-label={name}>
          {initials}
        </span>
      )}
    </span>
  );
}
