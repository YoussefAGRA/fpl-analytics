import { FplError } from "@/lib/fpl";
import { buildLeague } from "@/lib/league-view";

const ID = /^\d{1,10}$/;

// A classic league as the gameweek stands (lot 9): /api/league/880254?entry=54837. Read from the public FPL API,
// computed here, stored nowhere. `entry` is optional: the reader's own team.
export async function GET(req: Request, ctx: RouteContext<"/api/league/[id]">) {
  const { id } = await ctx.params;
  const params = new URL(req.url).searchParams;
  const entry = params.get("entry");
  if (!ID.test(id) || (entry != null && !ID.test(entry))) return Response.json({ error: "League and team IDs are numbers." }, { status: 400 });
  try {
    return Response.json(await buildLeague(Number(id), entry == null ? null : Number(entry), params.get("summary") === "1"), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const { status, start } = e as { status?: number; start?: number };
    if (status === 425)
      return Response.json({ error: start ? `This league starts in gameweek ${start}: its table begins then.` : "The season has not started yet: live tables begin with the first gameweek." }, { status: 404 });
    if (e instanceof FplError && (status === 404 || status === 403)) return Response.json({ error: "No classic league with that ID, or it is not open to view." }, { status: 404 });
    return Response.json({ error: "The FPL website did not answer. It is often busy around deadlines and kick-offs: try again shortly." }, { status: 502 });
  }
}
