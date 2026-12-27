import { readFileSync } from "node:fs";
import path from "node:path";

/** Render the supplied artwork in Next's icon routes. Reserve the outer edge for Android masks. */
export function Mark({ size, variant }: { size: number; variant: "light" | "dark" }) {
  const file = `edge-${variant}.jpg`;
  const source = readFileSync(path.join(process.cwd(), "src/assets", file)).toString("base64");
  const width = size === 512 ? 420 : size;

  // Keep the original wordmark at full scale inside a flat, unrounded home-screen tile.
  const frame = variant === "light" ? { width, height: width } : { width: Math.round(width * 0.94), height: Math.round(width * 0.52) };

  return (
    <div style={{ display: "flex", width: size, height: size, alignItems: "center", justifyContent: "center", background: "#07060b" }}>
      <div style={{ display: "flex", ...frame, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse embeds the JPEG at build time. */}
        <img style={{ flexShrink: 0 }} alt="" src={`data:image/jpeg;base64,${source}`} width={width} height={width} />
      </div>
    </div>
  );
}
