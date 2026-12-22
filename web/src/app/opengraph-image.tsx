import fs from "node:fs";
import path from "node:path";
import { cacheLife } from "next/cache";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { litColor } from "@/lib/color";
import { getCaptain, playerMap, teamMap } from "@/lib/data";
import { num } from "@/lib/format";

/**
 * The picture shown when a link to the site is shared: the week's captain pick in front of the name of the site, like
 * the opening of the home page. Drawn at build time, so each publication of the robot renews it.
 */
const size = { width: 1200, height: 630 };

function pick() {
  const { gw, candidates } = getCaptain();
  const top = candidates[0];
  const player = playerMap().get(top.id)!;
  return { gw, player, points: num(top.cap), lit: litColor(teamMap().get(player.team)) };
}

// the address changes with the pick: an app that keeps the pictures it has seen asks for the new one
export function generateImageMetadata() {
  const { gw, player, points } = pick();
  return [
    {
      id: `gw${gw}-${player.id}`,
      size,
      contentType: "image/jpeg",
      alt: `FPL Edge. Captain for gameweek ${gw}: ${player.name}, ${points} projected points with the armband`,
    },
  ];
}

/** The large cut-out, else the small photo, else nothing: a card without a photo beats a build that fails. */
async function cutOut(photo: string | null) {
  for (const url of photo ? [photo.replace("/110x140/", "/500x500/"), photo] : []) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) return `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
    } catch {
      // no answer: try the next one
    }
  }
  return null;
}

const font = (file: string) => fs.readFileSync(path.join(process.cwd(), "src/assets", file));

const layer = { position: "absolute", left: 0, top: 0, width: size.width, height: size.height, display: "flex" } as const;

async function draw() {
  // drawn once per deployment, at build time, and not at each visit
  "use cache";
  cacheLife("max");
  const { gw, player, points, lit } = pick();
  const photo = await cutOut(player.photo);
  // on one line, clear of the player: a long name is set smaller
  const nameSize = Math.min(84, Math.floor(870 / player.name.length));

  const png = await new ImageResponse(
    (
      <div style={{ ...layer, background: "#000", color: "#fff", fontFamily: "Text" }}>
        <div style={{ ...layer, backgroundImage: `radial-gradient(circle at 78% 62%, ${lit} 0%, ${lit} 12%, rgba(0,0,0,0) 62%)` }} />
        <div style={{ position: "absolute", left: 52, top: -26, display: "flex", fontFamily: "Wide", fontSize: 230, letterSpacing: -9 }}>FPL Edge</div>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the picture, not into a page */}
        {photo && <img src={photo} alt="" width={570} height={570} style={{ position: "absolute", left: 645, top: 184, objectFit: "contain", objectPosition: "bottom" }} />}
        <div style={{ ...layer, backgroundImage: "linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0) 32%)" }} />
        <div style={{ position: "absolute", left: 60, bottom: 52, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 38, lineHeight: 1.1 }}>{`Captain for gameweek ${gw}`}</div>
          <div style={{ display: "flex", marginTop: 8, fontFamily: "Wide", fontSize: nameSize, letterSpacing: nameSize * -0.035, lineHeight: 1.15 }}>{player.name}</div>
          <div style={{ display: "flex", marginTop: 22, alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontFamily: "Wide", fontSize: 76, letterSpacing: -3, lineHeight: 0.8 }}>{points}</div>
            <div style={{ display: "flex", marginLeft: 16, fontSize: 38, lineHeight: 0.9 }}>projected points</div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Wide", data: font("stage-wide.ttf") },
        { name: "Text", data: font("stage-text.ttf") },
      ],
    },
  ).arrayBuffer();

  // a photo and a gradient are heavy in PNG, and a chat app drops a picture that is too heavy (WhatsApp: 600 KB)
  const jpeg = await sharp(Buffer.from(png)).jpeg({ quality: 84, chromaSubsampling: "4:4:4", mozjpeg: true }).toBuffer();
  return new Uint8Array(jpeg);
}

export default async function ShareCard() {
  return new Response(await draw(), { headers: { "content-type": "image/jpeg" } });
}
