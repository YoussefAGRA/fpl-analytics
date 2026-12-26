import type { Metadata } from "next";
import { getImageProps } from "next/image";
import { BenchFigure, BonusFigure, ChipsFigure, DeadlineFigure, DoubledFigure, FixturesFigure, FreshFigure, HaulFigure, IdFigure, LeagueFigure, OwnedFigure, PointsFigure, ProjectedFigure, ShotsFigure, TransferFigure } from "@/components/guide/figures";
import { Tour, type Stop } from "@/components/guide/tour";
import type { Word } from "@/components/guide/word-dialog";
import { FDR_BG } from "@/components/bits";
import { litColor } from "@/lib/color";
import { getCaptain, getFixtures, getMeta, getPlanner, getPlayers, getProfile, playerMap, teamMap } from "@/lib/data";
import { kickoffLabel, num, pct } from "@/lib/format";
import type { StadiumCard, StadiumScene } from "@/lib/stadium/stadium";
import type { PlayerRow, Pos } from "@/lib/types";
import { bestByPosition, teamFixtures } from "@/lib/view";

export const metadata: Metadata = { title: "Guide", description: "A walk through the stadium: your Fantasy week in five steps, and every word explained." };

/** the addresses to try for a player's cut-out, through the site's own image server (WebGL only accepts those) */
const photos = (src: string | null) => (src ? [src.replace("/110x140/", "/500x500/"), src].map((s) => getImageProps({ src: s, alt: "", width: 192, height: 192 }).props.src) : []);

export default function GuidePage() {
  const meta = getMeta();
  const gw = meta.state.next;
  const deadline = meta.deadlines[String(gw)] ?? meta.state.next_deadline;
  const players = playerMap();
  const teams = teamMap();
  const cap = getCaptain();
  const top = cap.candidates[0];
  const topP = players.get(top.id)!;
  const lit = (p: PlayerRow) => litColor(teams.get(p.team));

  // the planner's best squad, or the best of each position when a snapshot has no plan
  const plan = getPlanner()?.wildcard;
  const week = plan?.plan?.[0];
  const best = bestByPosition(5);
  const row = (pos: Pos, n: number) => (week ? week.xi.map((id) => players.get(id)!).filter((p) => p?.pos === pos) : best[pos].slice(0, n));
  const eleven = [row("GKP", 1), row("DEF", 4), row("MID", 4), row("FWD", 2)];
  const names = new Set(eleven.flat().map((p) => p.id));
  const bench = week ? week.bench.map((id) => players.get(id)!) : [best.DEF[4], best.MID[4], best.FWD[2], best.GKP[1]];

  // the first trade of the plan; without one, the best player left out for the weakest one picked
  const move = plan?.plan.slice(1).find((w) => w.in.length > 0 && w.out.length > 0);
  const total = (p: PlayerRow, from = 0) => p.xp.slice(from).reduce((a, b) => a + b, 0);
  const from = move ? Math.max(0, meta.horizon.indexOf(move.gw)) : 0;
  const into = (move && players.get(move.in[0])) ?? getPlayers().filter((p) => p.pos === "MID" && !names.has(p.id)).toSorted((a, b) => total(b) - total(a))[0];
  const out = (move && players.get(move.out[0])) ?? eleven[2].toSorted((a, b) => total(a) - total(b))[0];
  const span = `GW${meta.horizon[from]} to ${meta.horizon.at(-1)}`;

  const all = getProfile(into.id)?.shots ?? [];
  const season = all.filter((s) => s[6] === 0);
  const shots = (season.length >= 6 ? season : all).slice(-40);
  const run = meta.horizon.map((g) => ({ gw: g, fixtures: teamFixtures(into.team, g) }));
  const first = getFixtures()
    .filter((f) => f.gw === gw && f.kickoff)
    .map((f) => f.kickoff!)
    .toSorted()[0];

  const card = (p: PlayerRow, value: string, unit: string): StadiumCard => ({ name: p.name, club: teams.get(p.team)?.short ?? "", value, unit, lit: lit(p), photos: photos(p.photo) });
  const scene: StadiumScene = {
    gw,
    deadline,
    eleven: eleven.map((r) => r.map((p) => card(p, num(p.xp[0]), "points"))),
    captains: cap.candidates.slice(0, 3).map((c) => card(players.get(c.id)!, num(c.cap), "captain points")),
    out: card(out, num(total(out, from)), `out, ${span}`),
    in: card(into, num(total(into, from)), `in, ${span}`),
    shots: shots.map((s) => ({ x: s[0], y: s[1], xg: s[2], goal: s[3] === 0 })),
    fixtures: run.flatMap((r) => r.fixtures.map((f) => ({ label: `${teams.get(f.opp)?.short ?? "?"} ${f.home ? "H" : "A"}`, color: FDR_BG[f.att] }))).slice(0, 6),
  };

  const stops: Stop[] = [
    { id: "team", name: "Team", title: "Start with your team", text: "Give your FPL ID once. My team then shows your players with their projected points, and your best eleven for the week.", href: "/team", cta: "Open My team", words: ["fpl-id", "projected", "bench"] },
    { id: "captain", name: "Captain", title: "Pick your captain", text: `Your captain scores double, so this is the biggest call of the week. For gameweek ${gw}, ${topP.name} comes out first.`, href: "/captain", cta: "Captain options", words: ["doubled", "haul", "template"] },
    { id: "transfers", name: "Transfers", title: "Plan your transfers", text: `Look for players with good chances and kind fixtures. The planner tests your moves up to gameweek ${meta.horizon.at(-1)}${move ? `: here, ${out.name} out and ${into.name} in for gameweek ${move.gw}` : ""}.`, href: "/planner", cta: "Open the planner", words: ["xg", "free-transfer", "fixtures"] },
    { id: "deadline", name: "Deadline", title: "Beat the deadline", text: `Gameweek ${gw} locks on ${kickoffLabel(deadline, { day: "numeric", month: "short" })}, London time. After that your team stays as it is until the matches are over.`, href: "/fixtures", cta: "Projected goals", words: ["deadline", "chips", "fresh"] },
    { id: "live", name: "Live", title: "Then follow it live", text: "Points move while the matches are played. Live counts your players, and Leagues shows where you stand against your friends.", href: "/live", cta: "Open Live", words: ["points", "bonus", "mini-league"] },
  ];

  const scoring = meta.rules.scoring as { minutes_long: number; assist: number; goal: Record<Pos, number>; cs: Record<Pos, number> };
  const day = kickoffLabel(deadline, { weekday: "long", day: "numeric", month: "long", hour: undefined, minute: undefined });
  const time = (iso: string) => kickoffLabel(iso, { weekday: undefined });
  const club = teams.get(into.team);
  const words: Word[] = [
    { id: "fpl-id", name: "FPL ID", text: "The number of your team. On the official FPL site, open Points: it is in the address, between two slashes.", figure: <IdFigure gw={gw} />, lit: "#2f3a56", href: "/team", cta: "Enter my ID" },
    { id: "projected", name: "Projected points", text: "The score we expect from a player on average. It adds up minutes, goals, assists, clean sheets and bonus, against this week's opponent.", figure: <ProjectedFigure p={topP} top={top} />, lit: lit(topP), href: "/scout", cta: "See every player" },
    { id: "bench", name: "Bench", text: "Your four substitutes. If one of your eleven does not play, the first substitute who fits comes in automatically, so the order matters.", figure: <BenchFigure bench={bench} />, lit: "#2f3a56", href: "/team", cta: "Open My team" },
    { id: "doubled", name: "Captain points", text: "Projected points, doubled for the armband. If your captain does not play, your vice-captain takes over.", figure: <DoubledFigure p={topP} top={top} />, lit: lit(topP), href: "/captain", cta: "Captain options" },
    { id: "haul", name: "Blank and haul", text: `A blank is a week with almost nothing, a haul is a big score. We play ${topP.name}'s match ${meta.model.n_sims.toLocaleString("en-GB")} times and count how often each one happens.`, figure: <HaulFigure p={topP} top={top} />, lit: lit(topP), href: "/captain", cta: "Captain options" },
    { id: "template", name: "Template pick", text: `A captain that ${cap.template_own}% of managers or more own: safe, because your rivals score too. A differential is the opposite: few managers own one, so every point moves you up.`, figure: <OwnedFigure p={topP} />, lit: lit(topP), href: "/captain", cta: "Captain options" },
    { id: "xg", name: "xG", text: "Expected goals: the chance that a shot goes in, from 0 to 1. A penalty is worth about 0.8, a long shot about 0.03. White circles are goals.", figure: <ShotsFigure shots={shots} name={into.name} />, lit: lit(into), href: `/players/${into.id}`, cta: `${into.name}'s shots` },
    { id: "free-transfer", name: "Free transfer", text: `You get one free transfer each gameweek and can keep up to ${meta.rules.squad.max_extra_ft + 1}. Any transfer beyond them is a hit: it costs 4 points.`, figure: <TransferFigure most={meta.rules.squad.max_extra_ft + 1} />, lit: "#2f3a56", href: "/planner", cta: "Open the planner" },
    { id: "fixtures", name: "Fixture colours", text: "Green is a kind opponent, red a hard one. H is at home, A is away. The colours come from our own ratings of each club.", figure: club ? <FixturesFigure team={club} teams={teams} gws={run} /> : null, lit: lit(into), href: "/teams", cta: "Every club" },
    { id: "deadline", name: "Deadline", text: "The moment teams lock, 90 minutes before the first match. Transfers, captain and bench order must be done by then.", figure: <DeadlineFigure day={day} lock={time(deadline)} first={first ? time(first) : null} />, lit: "#2f3a56", href: "/fixtures", cta: "All the matches" },
    { id: "chips", name: "Chips", text: "Four special moves. You get one set for each half of the season and can play one chip in a gameweek.", figure: <ChipsFigure />, lit: "#2f3a56", href: "/planner", cta: "Plan a chip" },
    { id: "fresh", name: "Last update", text: "How old our projections are. A red triangle means that later team news is missing: check for injuries before the deadline.", figure: <FreshFigure at={meta.generated_at} date={kickoffLabel(meta.generated_at, { day: "numeric", month: "short" })} deadline={deadline} />, lit: "#2f3a56", href: "/captain", cta: "Captain options" },
    { id: "points", name: "Live points", text: "What your team has scored so far, captain doubled and hits taken off. These are the actions that count most.", figure: <PointsFigure rows={[["Plays 60 minutes", scoring.minutes_long], ["Goal by a forward", scoring.goal.FWD], ["Goal by a midfielder", scoring.goal.MID], ["Assist", scoring.assist], ["Clean sheet by a defender", scoring.cs.DEF]]} />, lit: "#2f3a56", href: "/live", cta: "Open Live" },
    { id: "bonus", name: "Bonus", text: "The three best players of each match get 3, 2 and 1 extra points. Live shows provisional bonus from 20 minutes. It can change until the end.", figure: <BonusFigure />, lit: lit(topP), href: "/live", cta: "Open Live" },
    { id: "mini-league", name: "Mini-league", text: "A private table with your friends. Leagues ranks it again at every goal and compares your team with any rival.", figure: <LeagueFigure />, lit: "#2f3a56", href: "/leagues", cta: "Open Leagues" },
  ];

  return (
    <Tour scene={scene} stops={stops} words={words} lit={lit(topP)}>
      <h1 id="guide-h" className="heading text-5xl text-balance text-white lg:text-6xl xl:text-7xl">
        Your week in five steps
      </h1>
      <p className="mt-4 max-w-[40ch] text-lg text-pretty text-white/85 lg:text-xl">
        What to open on FPL Edge, when, and what the words mean.
      </p>
      <span className="sr-only">
        This week, {topP.name} is projected {num(top.cap)} captain points and is owned by {pct(top.own / 100)} of managers.
      </span>
    </Tour>
  );
}
