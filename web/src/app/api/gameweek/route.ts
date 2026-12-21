import { connection } from "next/server";
import { buildGameweek } from "@/lib/live-view";

// The current gameweek's scores (lot 11): read from the public FPL API, the same for everyone, stored nowhere.
export async function GET() {
  await connection(); // never at build time: the answer changes every minute
  try {
    return Response.json(await buildGameweek(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if ((e as { status?: number }).status === 425) return Response.json({ error: "The season has not started yet: scores begin with the first gameweek." }, { status: 404 });
    return Response.json({ error: "The FPL website did not answer, so live scores are missing for now. Our predictions for the next gameweeks still work." }, { status: 502 });
  }
}
