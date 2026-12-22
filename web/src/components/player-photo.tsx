"use client";

import Image from "next/image";
import { useState } from "react";

/** Small player cut-out for rows and the pitch; `size` is its largest width. Falls back to initials when the photo is missing. */
export function PlayerPhoto({
  src,
  name,
  size = 56,
  priority = false,
  className = "",
}: {
  src: string | null;
  name: string;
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
      style={{ width: size, height: h, containerType: "inline-size" }}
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
        <span className="num absolute inset-0 grid place-items-center text-chalk-2" style={{ fontSize: "42cqw" }} aria-label={name}>
          {initials}
        </span>
      )}
    </span>
  );
}
