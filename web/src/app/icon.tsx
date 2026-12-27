import { ImageResponse } from "next/og";
import { Mark } from "./mark";

export function generateImageMetadata() {
  return [32, 192, 512].map((n) => ({ id: String(n), size: { width: n, height: n }, contentType: "image/png" }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const n = Number(await id);
  return new ImageResponse(<Mark size={n} variant={n === 32 ? "light" : "dark"} />, { width: n, height: n });
}
