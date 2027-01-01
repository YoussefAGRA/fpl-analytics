import { getMeta, getProfile, playerMap } from "@/lib/data";
import { fplGet as get } from "@/lib/fpl-request";
import { nextFree } from "@/lib/draft";
import { bootstrap, cached, entry as readEntry, entryHistory, entryPicks, entryTransfers, FplError, mapLimit } from "@/lib/fpl";
import type { SquadDetail } from "@/lib/types";

// FPL proxy for "My team": the browser cannot call the FPL API directly (no CORS), so this route reads the public
// entry endpoints server-side and returns only what the planner and the "My team" page need. Nothing is stored.
async function squadAt(id: number, gw: number) {
  const team = await entryPicks(id, gw, 300, true);
  if (!team) throw new FplError(503, "picks", "pending");
  return team;
}

export async function GET(_req: Request, ctx: RouteContext<"/api/entry/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d{1,10}$/.test(id)) return Response.json({ error: "An FPL ID is a number, found in your team's points page URL." }, { status: 400 });
  try {
    const meta = getMeta();
    const players = playerMap();
    const entry = await readEntry(Number(id));
    const current = entry.ranks.rankGw;
    if (!current) throw new FplError(503, "entry", "pending");

    // Read the deadline squad alongside the other feeds. Only Free Hit needs
    // another week, and it must not wait for unrelated price information.
    const [history, transfers, boot, picks] = await Promise.all([
      entryHistory(entry.id, current, true),
      entryTransfers(entry.id, current).catch(() => null),
      bootstrap().catch(() => null),
      squadAt(entry.id, current).then(team => team.active_chip === "freehit" && current > entry.startedEvent
        ? squadAt(entry.id, current - 1) : team),
    ]);
    const picksEvent = picks.entry_history.event;
    if (history.current.at(-1)?.event !== current) throw new FplError(503, "history", "pending");
    const squad = picks.picks.map((p) => p.element);
    // the squad's projections for the "My team" page: points distribution next week, fixtures and availability
    const detail: Record<number, SquadDetail> = {};
    for (const el of squad) {
      const prof = getProfile(el);
      if (!prof) continue;
      detail[el] = {
        hist: prof.hist ?? [],
        weeks: prof.projection.map((w) => ({
          gw: w.gw,
          fixtures: w.fixtures,
          avail: w.avail,
          p_play: w.p_play,
          p60: w.p60,
          q: [w.p10, w.p25, w.p50, w.p75, w.p90],
          p10plus: w.p10plus,
          pblank: w.pblank,
        })),
      };
    }

    // purchase price: last transfer in; players kept from the first squad use their price in the first gameweek
    const fhEvents = new Set(history.chips.filter((c) => c.name === "freehit").map((c) => c.event));
    const purchase: Record<number, number> = {};
    for (const t of (transfers ?? []).toSorted((a, b) => a.time.localeCompare(b.time))) {
      if (squad.includes(t.element_in) && !fhEvents.has(t.event)) purchase[t.element_in] = t.element_in_cost / 10;
    }
    const missing = squad.filter((el) => purchase[el] == null);
    // Initial prices are optional. Share prices across managers, restrict the
    // fan-out and give the entire group one deadline. A missing transfer log
    // means we cannot assume every player was bought at the starting price.
    const budget = AbortSignal.timeout(4500);
    if (transfers) await mapLimit(missing, 3, async el => {
      if (budget.aborted) return;
      try {
        const prices = await cached(`prices:${el}:${current}`, 86400, async () => {
          const s = await get<{ history: { round: number; value: number }[] }>(`/element-summary/${el}/`, false, budget);
          return s.history.map(h => ({ gw: h.round, price: h.value / 10 }));
        });
        const first = prices.find(h => h.gw >= entry.startedEvent);
        if (first) purchase[el] = first.price;
      } catch { /* Use the marked estimate below. */ }
    });
    const sell: Record<number, number> = {};
    for (const el of squad) {
      const price = boot?.elements.get(el)?.price;
      const now = price ? price / 10 : players.get(el)?.price;
      const bought = purchase[el] ?? now;
      if (now == null || bought == null) continue;
      // FPL keeps half of any rise, rounded down to £0.1m
      const rise = Math.round((now - bought) * 10);
      sell[el] = rise > 0 ? (Math.round(bought * 10) + Math.floor(rise / 2)) / 10 : now;
    }

    // free transfers: one a week, up to five banked, kept through a Wildcard or Free Hit
    const chipAt = new Map(history.chips.map((c) => [c.event, c.name]));
    let ft = 1;
    for (const h of history.current.filter((r) => r.event > entry.startedEvent)) {
      const chip = chipAt.get(h.event);
      ft = nextFree(ft, h.event_transfers, chip, meta.rules.squad.max_extra_ft + 1);
    }
    const last = history.current.at(-1);
    const gw = meta.state.next;
    const planningGw = meta.horizon.find(week => week > current && Date.parse(meta.deadlines[week]) > Date.now()) ?? meta.state.n_events + 1;
    const used = history.chips;
    const available = meta.rules.squad.chips
      .filter((c) => gw >= c.start && gw <= c.stop && !used.some((u) => u.name === c.name && u.event >= c.start && u.event <= c.stop))
      .map((c) => c.name);
    // every chip still to play, with its window: the planner's chip plan places them (lot 3)
    const left = meta.rules.squad.chips
      .filter((c) => c.stop >= gw && !used.some((u) => u.name === c.name && u.event >= c.start && u.event <= c.stop))
      .map((c) => ({ name: c.name, start: c.start, stop: c.stop }));

    return Response.json(
      {
        id: entry.id,
        team: entry.name,
        manager: entry.manager,
        gw,
        picks_event: picksEvent,
        validUntil: meta.deadlines[current + 1],
        estimatedPrices: !boot || squad.some(el => purchase[el] == null),
        planningGw,
        squad,
        unknown: squad.filter((el) => !players.has(el)),
        bank: (history.current.find(h => h.event === picksEvent)?.bank ?? last?.bank ?? 0) / 10,
        market: boot ? Object.fromEntries([...boot.elements].map(([id,p]) => [id, [p.price, p.status]])) : undefined,
        ft,
        sell,
        chips_available: [...new Set(available)],
        chips_left: left,
        chips_used: used,
        // the planner names the players before any plan
        people: Object.fromEntries(
          squad.flatMap((el) => {
            const p = players.get(el);
            return p ? [[el, { name: p.name, team: p.team, pos: p.pos, price: p.price, photo: p.photo, xp: p.xp ?? [] }]] : [];
          }),
        ),
        // lot 4: the season so far, the last team picked and the squad's projections
        summary: { points: entry.points, ...entry.ranks, value: (last?.value ?? 0) / 10 },
        // while a gameweek is played, FPL's history row stays at 0 points: the entry's live summary has the running figures
        history: history.current.map((h) => {
          const live = h.event === current;
          return {
            gw: h.event,
            points: (live ? entry.eventPoints : null) ?? h.points,
            total: (live ? entry.points : null) ?? h.total_points,
            rank: live ? entry.ranks.rank : h.overall_rank,
            gw_rank: live ? entry.ranks.gwRank : h.rank,
            value: h.value / 10,
            bank: h.bank / 10,
            transfers: h.event_transfers,
            cost: h.event_transfers_cost,
            bench: h.points_on_bench,
            chip: chipAt.get(h.event) ?? null,
          };
        }),
        picks: {
          gw: picksEvent,
          order: picks.picks.toSorted((a, b) => a.position - b.position).map((p) => p.element),
          captain: picks.picks.find((p) => p.is_captain)?.element ?? null,
          vice: picks.picks.find((p) => p.is_vice_captain)?.element ?? null,
          chip: picks.active_chip,
        },
        detail,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof FplError && e.source === "entry" && e.status === 404) return Response.json({ error: "No FPL team with that ID." }, { status: 404 });
    const failure = e instanceof FplError ? { source: e.source, status: e.status, reason: e.reason } : undefined;
    return Response.json({ error: "Team update temporarily unavailable.", failure },
      { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
