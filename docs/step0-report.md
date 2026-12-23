# FPL Edge: Step 0 report (2026-12-06)

Probed live on 2026-12-06. Season 2026/27, GW14 in play, GW15 deadline 2026-12-12 13:30 UTC (read from the FPL API).

## 1. Data coverage

| Data | Source | Seasons | Status |
|---|---|---|---|
| Players, prices, ownership, injuries/news, chance of playing, penalty/corner/FK order, chips, deadlines, scoring rules | FPL API `bootstrap-static` | 2026/27 live | Works |
| Fixtures (all 380) + FDR | FPL API `fixtures` | 2026/27 | Works |
| Per-GW player history: minutes, points, BPS, Opta xG/xA/xGC, defensive contribution | FPL `element-summary`, `event/{gw}/live` | 2026/27 GW1-14 | Works |
| Manager import: picks, bank, chips used, transfers | FPL `entry/{id}/...` | live | Works |
| Most-captained player per GW | FPL `events` | 2026/27 only | Partial |
| Past seasons per-GW history (+ ownership, price) | vaastav/Fantasy-Premier-League (GitHub) | 2016/17-2025/26 full, 2026/27 to GW10 | Works |
| FPL's own expected points (baseline) | vaastav `xP` column | ~35/38 GWs in 2022/23, 2023/24, 2024/25; 11 GWs in 2025/26 | Partial |
| **Shot-level**: x/y, xG, xGOT, body part, situation, outcome (goal/saved/missed/post/blocked), keeper, goal-mouth y/z | FotMob match pages (embedded page JSON) | 2025/26 (380 matches), 2026/27 (140 so far) | Works |
| **Shot-level history**: x/y, xG, body part, situation, outcome incl. woodwork/blocked, last action (cross, aerial...) | Understat via worldfootballR_data GitHub cache | 2014/15-2024/25 full (~10k shots/season), 2025/26 to 14 Sep 2025 | Works (frozen) |
| Understat live | understat.com | none | Unavailable: offline since 2 Nov 2026 (maintenance page, also in a real browser) |
| Aerial duels, crosses, box touches, chances created, xA, tackles/clearances/recoveries per player-match | FotMob `playerStats` | 2025/26, 2026/27 | Works |
| Lineups, formations, subs, unavailable list | FotMob `lineup` + FPL minutes | 2025/26, 2026/27 | Works |
| Flank (left/centre/right attack share) | FotMob `attackingZones` + derived from shot y | 2026/27 native; all seasons derived | Works |
| Goalkeeper quality (xGOT faced minus goals) | FotMob shots | 2025/26, 2026/27 | Works (Understat seasons: pre-shot xG only) |
| Results + bookmaker odds (2026/27 file also has xG) | football-data.co.uk | 2000s-2026/27; upcoming odds next round only | Works / partial |
| Player photos | `resources.premierleague.com/premierleague25/photos/players/110x140/{code}.png` | live | Works (38/40 random sample; fallback: old CDN, then initials) |
| Club badges | `resources.premierleague.com/premierleague25/badges/{team_code}.svg` | live | Works |
| FotMob → FPL player join | FotMob `optaId` = FPL `code` | | Works (40/40 exact) |
| Sofascore | api.sofascore.com | none | Unavailable: 403 to non-browser clients, robots.txt also 403. Not circumventing |
| FBref | fbref.com | none | Unavailable: Cloudflare challenge. Not circumventing |
| xgstat.com | | none | Unavailable: 429 |

Politeness: FotMob robots.txt allows `/` and disallows `/api/*`, so only public match pages are read, never `/api/`. 1 request per ~3 s with jitter, honest user agent, finished matches cached forever in SQLite. One-time backfill is ~520 pages (~30 min), then ~10 pages per GW.

## 2. Architecture

```
engine/  Python 3.11+, pandas, scipy/statsmodels, scikit-learn, PuLP
  sources/   fpl, fotmob, understat_cache, vaastav, footballdata  -> SQLite cache
  link/      player/team ID mapping (Opta id exact; Understat by name+team+minutes)
  models/    minutes, dixon_coles, clean_sheet, xpts (1-6 GW), montecarlo,
             vulnerability, matchup, hidden_value
  optimize/  PuLP ILP: multi-GW transfers (budget, 3-per-club, positions, FTs, -4 hits),
             Free Hit XI, chip planner
  backtest/  walk-forward per GW, strictly no future data
  export/    -> web/public/data/*.json snapshots
web/     Next.js (App Router) + TS + Tailwind + shadcn/ui + Motion + Recharts + custom SVG
  pages statically generated from snapshots; FPL proxy route for team import;
  Vercel Python function reuses the PuLP module for any FPL ID
.github/workflows/refresh.yml   cron -> engine -> snapshots -> redeploy
```

Current GW, fixtures and deadlines are always read from the API.

## 3. Design direction: "Grand écran"

Chosen by the user on 2026-12-22 from three mockups, for the whole site. It replaces "Floodlit" (night navy, amber accent, slanted score bug), which the site wore until lot 12.

A big-screen broadcast: a black stage, the player or the club standing in its own light, and very large figures.

- Colours (`web/src/app/globals.css`): Night `#000000` (background), Stand `#141418` and `#232329` (panels), Chalk `#FFFFFF`, `#CBCBD2` and `#A3A3AD` (text), Turf `#0C3F29` with stripe `#0F4A31` (pitches). There is no accent colour: white marks the main action, the chosen option and our own model. Signal teal `#27E0BE` means good or live, Flare `#FF4F5E` bad.
- The only other colour is the club's. `litColor` (`web/src/lib/color.ts`) takes its first colour that is neither white nor black, darkened until white text reaches 4.5:1 and raised if too dark to read as a light. Newcastle, black and white, gets a grey light.
- Type: Mona Sans alone, one variable family; extra bold and slightly wide for names, figures and headings, narrow for labels on the pitch.
- Photos: the 500 px cut-out of the player on stages, posters and panels, the small one in rows and on pitches; the large one falls back to the small one, then to nothing (initials on pitches).
- Building blocks: `Stage` (top of the home, player and club pages), `LitPanel` (your team on Live and My team, your league), `Poster` (best picks), `.versus` (a match lit by both clubs), `.kit` (a row lit by its club), `.seg` (one choice among a few, white pill), `.btn` and `.btn-2`, `.data` (tables).
- Rules:
  - Twelve text sizes, `text-xs` (12 px) to `text-8xl` (112 px), and nothing smaller, charts included. Keep Tailwind's names: `cn` drops a size it does not know.
  - Spacing on a 4 px grid, controls 44 px high.
  - Icons from lucide only: 16 px, 20 px in the phone's bar, stroke 1.5.
  - One motion curve, `--swift`: 150 ms for feedback, 200 for a panel, 400 for an entrance. Nothing pulses. The first page of a visit shows at once, pages opened from a link play the entrance; reduced motion gives a static page. The home page is the exception (lot 14, asked by the user): its opening plays by itself once, for less than two seconds, with the text readable from the first frame; the rest of the page moves with the reader's scroll (CSS scroll timelines, no script; a browser without them shows the page still). Text may slide, it never fades.
  - A one-sentence subheading or caption has no full stop.
  - No sideways scroll of the page from 320 px up; wide tables and rails scroll inside their own box.
- Home page (lot 14, `web/src/components/home/`): `Opening` (the name of the site behind the five best projections of the week, each in the light of their club), then one scene per feature, `SceneHead` and the week's own data. The Premier League and Fantasy logos (`web/src/assets/`, white versions) stand under the line "An unofficial companion to" and nowhere else: they are the league's trademarks, never used as the mark of this site.
- Age of the projections (lot 16, `ProjectionsDate`): one small line on every page that shows projections, in the browser's time ("Projections updated 3 hours ago"; the static page says the date). A Flare triangle and "Later team news is not included." when they are more than 24 hours old, or more than 6 with the deadline less than 6 hours away. Not on Live, Leagues and Backtest, which show something else.
- Share card (lot 15, `web/src/app/opengraph-image.tsx`): the picture a chat app shows for any link to the site, 1200 x 630. The name of the site, the captain pick standing in front of it in the light of the club, his name and his projected points. No league or Fantasy logo on it. It uses two static cuts of the site's font (`web/src/assets/stage-*.ttf`), because the image generator reads neither WOFF2 nor variable fonts.
- Guide (lot 17, `/guide`, `web/src/components/guide/` and `web/src/lib/stadium/`): for a first visit, asked by the user in 3D, with pop-ups and animations. A night stadium drawn in the browser with WebGL2, without a library or a model file. The scroll moves the camera between six stops: the gameweek in letters, the planner's best eleven, the three captains, the first planned transfer with its shots and fixtures, the big screen with the time left, a goal. Everything on it is the week's own data.
  - The text of a step is ordinary HTML beside the scene, below it on an upright phone. The camera frames its subject in the room the text leaves, whatever the screen.
  - Fifteen words, three per step, hang in the stadium as buttons and open a card that flips out of them, with a figure made of real numbers. The same words are listed under the stadium.
  - Three modes (`data-mode` on `.tour`): `3d`; `still` with reduced motion, where the camera cuts from one still view to the next; `flat` without WebGL2 or JavaScript, a plain page with the same text and words.
  - It draws fewer pixels when a frame takes too long, a few frames a second at rest without a graphics card, and nothing off the screen or in a hidden tab.
  - It is the second page, after the home page, that may move by itself: a slow sway of the camera, the crowd, the ball.
  - Ways in: the header, a question mark in the phone's header, the More menu, and "New to FPL Edge?" under the field for the FPL ID.
- Navigation: a top bar on desktop with the eleven sections and the time left before the deadline; on the phone, a bottom bar with Live, My team, Leagues, Fixtures and a More menu.

## 4. Feature checklist

| Feature | Page | Note |
|---|---|---|
| Player profile: shot map, zones, on-target %, block %, conversion, finishing vs xG, box shots, key passes, xA, box touches, set pieces/pens, minutes stability, 3/6/10/season windows, radar vs position peers, sparkline | /players/[id] | |
| Team vulnerability: zone, situation, aerial/set piece, flank, GK quality, H/A split, recency weighting | /teams/[id] | |
| Fixture difficulty grid, position-specific attack/defence | /teams (fixtures) | |
| Matchup engine for every upcoming GW | /scout | |
| Hidden-value detector + scatter + backtest | /scout | |
| Minutes model, Dixon-Coles, clean-sheet probability, xPts 1-6 GW, Monte Carlo P(8+), P(10+) | engine, used everywhere | |
| Captaincy podium, ceiling/floor, minutes certainty, pens, safe vs differential, backtest vs most-captained | /captain | True most-captained only for 2026/27; earlier seasons use most-owned as a labelled proxy |
| Transfers ILP over multi-GW horizon | /planner | |
| Free Hit XI for any GW + chip planning | /planner | |
| My team import by FPL ID | /planner | |
| Backtest vs xG-only, FPL xP, form, incl. failures | /backtest | FPL xP baseline: 2022/23-2024/25 + 11 GWs of 2025/26 |
| Hero header: GW, countdown, badge fixture strip | every page | |
| PWA, dark, safe areas, dvh, 44px targets, reduced motion | global | |
