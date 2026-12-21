import { FplError } from "@/lib/fpl";
import { buildLeagueList } from "@/lib/league-view";

// The classic leagues of one FPL team (lot 9), read from the public FPL API and stored nowhere.
export async function GET(_req: Request, ctx: RouteContext<"/api/leagues/[entry]">) {
  const { entry } = await ctx.params;
  if (!/^\d{1,10}$/.test(entry)) return Response.json({ error: "An FPL ID is a number, found in your team's points page URL." }, { status: 400 });
  try {
    return Response.json(await buildLeagueList(Number(entry)), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof FplError && e.status === 404) return Response.json({ error: "No FPL team with that ID." }, { status: 404 });
    return Response.json({ error: "The FPL website did not answer. It is often busy around deadlines and kick-offs: try again shortly." }, { status: 502 });
  }
}
