// Public FPL reads only. Keep the total per-resource budget under ten seconds:
// bootstrap and the dependent gameweek calls share the client's 25s deadline.
const BASE = "https://fantasy.premierleague.com/api";
const HEADERS = { "User-Agent": "FPL Edge (live scores)", Accept: "application/json" };

export class FplError extends Error {
  constructor(readonly status: number, readonly source = "unknown", readonly reason = "http") {
    super(`FPL ${source} ${status} ${reason}`);
  }
}

function resource(path: string) {
  if (path.includes("/picks/")) return "picks";
  if (path.includes("/history/")) return "history";
  if (path.includes("/transfers/")) return "transfers";
  if (path.includes("/live/")) return "scores";
  return path.split("/")[1] || "unknown";
}

export async function fplGet<T>(path: string, retry = false, budget?: AbortSignal): Promise<T> {
  const source = resource(path);
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(retry ? 4500 : 9500);
    const signal = budget ? AbortSignal.any([timeout, budget]) : timeout;
    try {
      const r = await fetch(BASE + path, { headers: HEADERS, cache: "no-store", signal });
      if (!r.ok) {
        void r.body?.cancel().catch(() => {});
        throw new FplError(r.status, source);
      }
      return await r.json() as T;
    } catch (error) {
      const failure = error instanceof FplError ? error
        : signal.aborted ? new FplError(504, source, "timeout")
        : new FplError(502, source, error instanceof SyntaxError ? "invalid-json" : "network");
      // Never retry denials, missing teams, or rate limits. Bulk reads such
      // as league squads do not opt in, so outages cannot double their load.
      if (budget?.aborted || !retry || attempt || ![408, 500, 502, 503, 504].includes(failure.status)) throw failure;
      await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 200));
    }
  }
}
