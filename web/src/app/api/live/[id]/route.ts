import { FplError } from "@/lib/fpl";
import { buildLive } from "@/lib/live-view";

// Live points for one FPL team (lot 8): read from the public FPL API, computed here, stored nowhere.
export async function GET(req: Request, ctx: RouteContext<"/api/live/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d{1,10}$/.test(id)) return Response.json({ error: "An FPL ID is a number, found in your team's points page URL." }, { status: 400 });
  try {
    return Response.json(await buildLive(Number(id), req.headers.get("X-Live-Refresh") === "1"), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const status = e instanceof FplError ? e.status : (e as { status?: number }).status;
    if (status === 425) return Response.json({ error: "The season has not started yet: live points begin with the first gameweek." }, { status: 404 });
    if (status === 404) return Response.json({ error: "No FPL team with that ID, or it has no team for this gameweek." }, { status: 404 });
    // Classify the dependency without logging team IDs, URLs or upstream bodies.
    const failure = e instanceof FplError
      ? { source: e.source, status: e.status, reason: e.reason }
      : { source: "edge", status: 500, reason: "processing" };
    console.warn("Live load failed", failure);
    return Response.json({
      error: failure.source === "edge" ? "Edge couldn’t update your scores." : "The live FPL feed is temporarily unavailable.",
      failure,
    }, { status: failure.source === "edge" ? 500 : 502, headers: { "Cache-Control": "no-store" } });
  }
}
