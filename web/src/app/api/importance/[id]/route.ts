import { entry, entryPicks, mapLimit, overallPage } from "@/lib/fpl";
import { currentGameweek, readGameweek } from "@/lib/live-view";
import { getMeta } from "@/lib/data";
import { bonusByMatch, POS_OF_TYPE } from "@/lib/live";
import { playerImpact } from "@/lib/impact";
import { density, type World } from "@/lib/world";

const unavailable = () => Response.json({ error: "Worldwide estimates are unavailable right now." }, { status: 503 });

export async function GET(_: Request, ctx: RouteContext<"/api/importance/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({}, { status: 400 });
  try {
    const [{ boot, gw }, who] = await Promise.all([currentGameweek(), entry(id)]);
    const overall = who.leagues.find(l => l.overall);
    const field = overall?.teams;
    const rank = who.ranks.rank;
    if (!overall || !field || !rank || rank > field || who.ranks.rankGw !== gw) return unavailable();
    // Three narrow bands around the current world rank, bounded to complete pages.
    const last = Math.floor(field / 50);
    const centre = Math.ceil(rank / 50);
    const step = Math.max(1, Math.round(Math.min(field * 0.025, rank * 0.3, (field - rank + 1) * 0.3) / 50));
    const pages = [centre - step, centre, centre + step].map(p => Math.min(last, Math.max(1, p)));
    if (new Set(pages).size < 3) return unavailable();
    const [bands, mine, g] = await Promise.all([
      Promise.all(pages.map(page => overallPage(overall.id, page))), entryPicks(id, gw), readGameweek(boot, gw),
    ]);
    if (!mine || bands.some(b => b.length !== 50)) return unavailable();
    const slope = density(bands.map((b, i) => ({ position: pages[i] * 50 - 25, total: b[24].total })));
    if (!slope || who.points == null || Math.abs(bands[1][24].total - who.points) > 2) return unavailable();
    const sampled = bands.flatMap((b, i) => b.filter((r, j) => j % 4 === 1 && r.entry !== id)
      .slice(0, 12).map(r => ({ id: r.entry, band: i })));
    const picks = await mapLimit(sampled, 4, async r => {
      const p = await entryPicks(r.id, gw, 6 * 3600).catch(() => null);
      return p ? { team: r, multiplier: g.score(p.picks, p.active_chip).multiplier } : null;
    });
    const rivals = picks.filter(p => p !== null);
    if (new Set(rivals.map(r => r.team.id)).size !== rivals.length ||
        bands.some((_, i) => rivals.filter(r => r.team.band === i).length < 10)) return unavailable();
    const multiplier = g.score(mine.picks, mine.active_chip).multiplier;
    const impact = playerImpact({ team: { id }, multiplier }, rivals, g, bonusByMatch(g.fixtures, g.awarded), el => {
      const p = boot.elements.get(el);
      return { name: p?.name ?? `#${el}`, team: g.code(p?.team ?? -1) };
    });
    const rules = getMeta().rules.scoring;
    const players = impact.filter(p => p.mine || p.rivals).map(({ id, name, team, remaining, mine, rivals }) => ({
      id, name, team, remaining, mine, rivals, bench: !mine && multiplier.has(id),
      points: (g.live.get(id)?.stats.total_points ?? 0) + (g.bonus.get(id) ?? 0),
      goal: (rules.goal as Record<string, number>)[POS_OF_TYPE[boot.elements.get(id)?.type ?? 3]], assist: Number(rules.assist),
    }));
    return Response.json({ gw, rank, field, sample: rivals.length, density: slope, players } satisfies World,
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return unavailable();
  }
}
