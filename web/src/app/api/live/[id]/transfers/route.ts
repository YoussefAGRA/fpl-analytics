import { buildTransfers } from "@/lib/live-view";

export async function GET(req: Request, ctx: RouteContext<"/api/live/[id]/transfers">) {
  const { id } = await ctx.params;
  const gw = new URL(req.url).searchParams.get("gw") ?? "";
  if (!/^\d{1,10}$/.test(id) || !/^([1-9]|[12]\d|3[0-8])$/.test(gw))
    return Response.json({ error: "Invalid team or gameweek." }, { status: 400 });
  try {
    return Response.json(await buildTransfers(Number(id), Number(gw)), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const status = (e as { status?: number }).status;
    return Response.json({ error: "Transfers unavailable for this gameweek." }, { status: status === 404 ? 404 : 502 });
  }
}
