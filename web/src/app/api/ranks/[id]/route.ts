import { entry, FplError } from "@/lib/fpl";

// Share the entry cache with Live and My Team without waiting for picks, history or fixtures.
export async function GET(req: Request, ctx: RouteContext<"/api/ranks/[id]">) {
  const { id } = await ctx.params;
  if (!/^[1-9]\d{0,9}$/.test(id)) return Response.json({ error: "Invalid FPL ID." }, { status: 400 });
  try {
    const team = await entry(Number(id), req.headers.get("X-Live-Refresh") === "1" ? 3 : 6);
    return Response.json({ id: team.id, ...team.ranks }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: "Rank unavailable." }, { status: error instanceof FplError && error.status === 404 ? 404 : 502 });
  }
}
