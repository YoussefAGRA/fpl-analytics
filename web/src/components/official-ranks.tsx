"use client";

import { useSyncExternalStore } from "react";
import { Stat } from "@/components/bits";
import type { OfficialRanks } from "@/lib/types";

// Next keeps the previous page mounted. Share just the latest ranks in this tab so
// returning to My Team never requires reloading the squad or clearing what-if swaps.
let latest: (OfficialRanks & { id: number }) | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function rememberRanks(id: number, ranks?: OfficialRanks) {
  if (!ranks?.rankCheckedAt || (latest?.id === id && latest.rankCheckedAt >= ranks.rankCheckedAt)) return;
  const { rank, gwRank, rankGw, rankCheckedAt } = ranks;
  latest = { id, rank, gwRank, rankGw, rankCheckedAt };
  listeners.forEach((notify) => notify());
}

export function useOfficialRanks(id: number | undefined, own?: OfficialRanks | null) {
  const shared = useSyncExternalStore(subscribe, () => latest, () => null);
  return shared && shared.id === id && (!own || shared.rankCheckedAt > own.rankCheckedAt) ? shared : own;
}

export function RankStat({ ranks, gw }: { ranks?: OfficialRanks | null; gw?: number }) {
  const rank = gw == null ? ranks?.rank : ranks?.rankGw === gw ? ranks.gwRank : null;
  const checked = checkedAt(ranks);
  return (
    <Stat
      label={gw == null ? "Overall rank" : "Gameweek rank"}
      value={rank?.toLocaleString("en-GB") ?? "–"}
      sub={rank == null ? "Awaiting FPL" : checked ? `FPL · checked ${checked}` : "Official FPL rank"}
    />
  );
}

export function checkedAt(ranks?: OfficialRanks | null) {
  return ranks?.rankCheckedAt && new Date(ranks.rankCheckedAt).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}
