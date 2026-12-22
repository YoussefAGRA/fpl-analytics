import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import type { CaptainData, PlayerRow } from "../src/lib/types";

const read = <T,>(file: string) => JSON.parse(readFileSync(path.join(process.env.FPL_EDGE_DATA_DIR ?? "data", file), "utf-8")) as T;
const { gw, candidates } = read<CaptainData>("captain.json");
const players = read<PlayerRow[]>("players.json");

// what a chat app reads when a link to the site is pasted into it
const meta = (html: string, name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];

test("the home page has a share card: the week's captain, light enough for a chat app", async ({ request }) => {
  const html = await (await request.get("/")).text();
  expect(meta(html, "og:title")).toBe("FPL Edge");
  expect(meta(html, "og:site_name")).toBe("FPL Edge");
  expect(meta(html, "twitter:card")).toBe("summary_large_image");
  expect(meta(html, "og:image:alt")).toContain(`Captain for gameweek ${gw}`);

  const url = new URL(meta(html, "og:image")!.replaceAll("&amp;", "&"));
  expect(url.protocol).toBe("https:");
  // a new pick has a new address: an app that keeps pictures cannot show last week's
  expect(url.pathname).toContain(`gw${gw}-${candidates[0].id}`);

  const res = await request.get(url.pathname + url.search);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/jpeg");
  const image = await res.body();
  expect(await sharp(image).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
  expect(image.length, "WhatsApp drops pictures over 600 KB, some versions over 300 KB").toBeLessThan(300 * 1024);
});

test("a page shared on its own keeps its title and has the card too", async ({ request }) => {
  const player = players.find((p) => /^[A-Za-z]+$/.test(p.name))!; // a name written the same in HTML
  for (const [url, title] of [
    ["/captain", "Captain"],
    [`/players/${player.id}`, player.name],
  ]) {
    const html = await (await request.get(url)).text();
    expect(meta(html, "og:title"), url).toContain(title);
    expect(meta(html, "og:description"), url).toBeTruthy();
    expect(meta(html, "og:image"), url).toContain("/opengraph-image/");
  }
});
