import { getMeta, playerMap } from "@/lib/data";

// FPL proxy for "My team": the browser cannot call the FPL API directly (no CORS), so this route reads the public
// entry endpoints server-side and returns only what the planner needs. Nothing is stored.
const FPL = "https://fantasy.premierleague.com/api";
const HEADERS = { "User-Agent": "FPL Edge planner (team import)", Accept: "application/json" };

type Pick = { element: number };
type Transfer = { element_in: number; element_in_cost: number; event: number; time: string };
type HistoryRow = { event: number; bank: number; event_transfers: number };
type ChipRow = { name: string; event: number };

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${FPL}${path}`, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw Object.assign(new Error(`FPL ${r.status}`), { status: r.status });
  return r.json() as Promise<T>;
}

export async function GET(_req: Request, ctx: RouteContext<"/api/entry/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d{1,10}$/.test(id)) return Response.json({ error: "An FPL ID is a number, found in your team's points page URL." }, { status: 400 });
  try {
    const meta = getMeta();
    const players = playerMap();
    const entry = await get<{
      id: number;
      name: string;
      player_first_name: string;
      player_last_name: string;
      started_event: number;
      current_event: number | null;
    }>(`/entry/${id}/`);
    if (!entry.current_event) return Response.json({ error: "This team has not played a gameweek yet." }, { status: 404 });

    const [history, transfers] = await Promise.all([
      get<{ current: HistoryRow[]; chips: ChipRow[] }>(`/entry/${id}/history/`),
      get<Transfer[]>(`/entry/${id}/transfers/`),
    ]);
    let picksEvent = entry.current_event;
    let picks = await get<{ picks: Pick[]; active_chip: string | null }>(`/entry/${id}/event/${picksEvent}/picks/`);
    // a Free Hit squad reverts: plan from the squad that comes back
    if (picks.active_chip === "freehit" && picksEvent > entry.started_event) {
      picksEvent -= 1;
      picks = await get<{ picks: Pick[]; active_chip: string | null }>(`/entry/${id}/event/${picksEvent}/picks/`);
    }
    const squad = picks.picks.map((p) => p.element);

    // purchase price: last transfer in; players kept from the first squad use their price in the first gameweek
    const fhEvents = new Set(history.chips.filter((c) => c.name === "freehit").map((c) => c.event));
    const purchase: Record<number, number> = {};
    for (const t of transfers.toSorted((a, b) => a.time.localeCompare(b.time))) {
      if (squad.includes(t.element_in) && !fhEvents.has(t.event)) purchase[t.element_in] = t.element_in_cost / 10;
    }
    const missing = squad.filter((el) => purchase[el] == null);
    await Promise.all(
      missing.map(async (el) => {
        try {
          const s = await get<{ history: { round: number; value: number }[] }>(`/element-summary/${el}/`);
          const first = s.history.find((h) => h.round >= entry.started_event);
          if (first) purchase[el] = first.value / 10;
        } catch {
          /* fall back to the current price below */
        }
      }),
    );
    const sell: Record<number, number> = {};
    for (const el of squad) {
      const now = players.get(el)?.price;
      const bought = purchase[el] ?? now;
      if (now == null || bought == null) continue;
      // FPL keeps half of any rise, rounded down to £0.1m
      const rise = Math.round((now - bought) * 10);
      sell[el] = rise > 0 ? (Math.round(bought * 10) + Math.floor(rise / 2)) / 10 : now;
    }

    // free transfers: one a week, up to five banked, kept through a Wildcard or Free Hit
    const chipAt = new Map(history.chips.map((c) => [c.event, c.name]));
    let ft = 1;
    for (const h of history.current.filter((r) => r.event > entry.started_event)) {
      const chip = chipAt.get(h.event);
      ft = chip === "wildcard" || chip === "freehit" ? Math.min(5, ft + 1) : Math.min(5, Math.max(0, ft - h.event_transfers) + 1);
    }
    const last = history.current.at(-1);
    const gw = meta.state.next;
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
        manager: `${entry.player_first_name} ${entry.player_last_name}`.trim(),
        gw,
        picks_event: picksEvent,
        squad,
        unknown: squad.filter((el) => !players.has(el)),
        bank: (last?.bank ?? 0) / 10,
        ft,
        sell,
        chips_available: [...new Set(available)],
        chips_left: left,
        chips_used: used,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404) return Response.json({ error: "No FPL team with that ID." }, { status: 404 });
    return Response.json({ error: "The FPL website did not answer. It is often busy around deadlines: try again shortly." }, { status: 502 });
  }
}
