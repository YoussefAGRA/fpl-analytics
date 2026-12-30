import { useSort } from "@/components/sort";
import { CHIPS } from "@/components/live/parts";
import type { LeagueTeam } from "@/lib/league";

type Column = "rank" | "team" | "captain" | "captainPoints" | "chip" | "live" | "upcoming" | "net" | "monthTotal" | "total";

export function useLeagueSort() {
  const sort = useSort<Column>();
  function sorted(teams: LeagueTeam[], outside?: LeagueTeam | null, live = false) {
    const rows = outside ? [...teams, outside] : teams;
    return sort.order(rows, (t, field) => {
      switch (field) {
        case "rank": return t.liveRank ?? t.rank;
        case "captain": return t.read ? t.captain?.name : null;
        case "captainPoints": return t.read ? t.captain?.points : null;
        case "chip": return t.chip && (CHIPS[t.chip] ?? t.chip);
        case "live": case "upcoming": return t.read ? t.counts[field] : null;
        case "net": return live && !t.read ? null : t.net;
        default: return t[field];
      }
    });
  }
  return { ...sort, sorted };
}
