# Positional vulnerability research

The question is whether this particular player's likely position gives him an unusual advantage against the defence, beyond ordinary fixture difficulty. A high rating is not a prediction of points. The formation-based experiment below runs separately from Scout and the points engine. Scout’s shot-pattern index is documented at the end. Published points use the [playing time and availability model](availability.md). The style matchup remains visible as context and cannot be switched into projected points by a backtest.

## Evaluation plan

- Use the engine cache without fetching data. Use 2025/26 for initial exposure. Replay all officially finished 2026/27 gameweeks in deadline order. Use only matches already played before each deadline to construct model features. These are retrospective reconstructions using today's corrected data. They cannot reproduce late news or old injury feeds.
- Compare the same players against venue-adjusted opponent strength and the current shot-style multiplier. Compare both matchup-only rankings and picks weighted by recent minutes and attacking threat. Never filter on the actual start or on minutes in the target game. Keep zero-minute scores.
- Primary check for the role adjustment is whether it improves predicted shares of attacking chances within a team. Compare non-penalty xG plus expected assists. Report FPL points, goals or assists and 8+ point games separately for the three highest scores per outfield position per week. A captain, clean sheet or bonus point can change FPL scores without telling us much about attacking matchups.
- Compare with the 15 archived GW12–16 charts on their labelled players only. Keep the transcriptions outside this repository. Chart selection and ties make these five weeks exploratory. Reserve future weeks for confirmation. Do not enable a new ranking or modify xP based on a handful of hauls.

## How it works

1. Match historical starters by fixture and stable player code. Infer centre-back, full-back, wingback, central or attacking midfield, winger and striker from the listed formation and slot. Split the wide roles by lane. These are starting positions, not tracking data. Unknown or incomplete starting tens provide no defensive observations. Ignore substitutes' uncertain slots. Match histories retain unused squad days.
2. For each of the ten historical outfield starters, estimate prior threat per 90 from **earlier** appearances, with six match equivalents of position prior. Weight by the minutes actually played in that historical game. Divide the team's realised starter threat in proportion to these weights. A centre-back producing no chances counts. A dangerous opposing winger having a big game is less surprising than a low-threat winger doing so.
3. Compare actual with expected volume by defence and role. Weight observations with a 120-day half-life, add six expected goal involvements to both sides of the ratio and cap the factor at 0.75–1.25. Blend the player's last five starting slots at that club with a 45-day half-life and one neutral observation. An unknown role or unseen opposition yields 1. These constants are starting assumptions, not optimised estimates.
4. Multiply by the venue-adjusted Dixon–Coles concession rate. Rank directly within a position. For the selection variant, multiply by the player's last 20 match rows of smoothed threat per 90 and the minutes fraction from his last five league games. This differs from projected FPL points. No injury, captaincy, substitution, clean sheet or bonus adjustment is implied.
5. Use players with at least 270 minutes in the last five matches for league-wide evaluation, starting GW6. Use their last recorded club and position, and football schedules as recorded today. Score doubles separately and exclude them from the single-fixture evaluation. Resolve ranking ties by ascending player code. Unmatched squad rows remain in the denominator at zero and are counted explicitly. Lower cross-entropy means better allocation of realised chances among the eligible teammates. It is insensitive to the team's total forecast.

Caveats include position changes in-play, dead balls mixed with open play, transfer timing and provider corrections. The estimate is descriptive. It does not establish a causal weakness.

## Reproduce the replay

Use the manual **PVI research** workflow with a warm engine cache. It has read-only repository access. The job writes a score CSV as a separate Actions artifact with a 90-day retention period. Download and retain it before the deadline for prospective validation. A later rerun is a reconstruction, even if the same revision is used.

With the populated store locally, run `python -m fpl_edge.backtest.pvi --scores /tmp/pvi-scores.csv` from `engine`. The output contains stable player codes, opponent, venue, role, and continuous ranking signals. Filter by season and GW. Use `eligible` for comparisons among regulars. Use `upcoming` to identify the next-week snapshot. A role factor of 1.12 means a 12% uplift to the attacking matchup signal relative to fixture alone. It does not mean 12% more fantasy points.

## First replay, 27 December 2026

[Cached-data run](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52108496096) using the same parameters in both seasons. There were 5,471 eligible player-weeks in 2025/26 (two unmatched) and 1,882 in 2026/27 (none unmatched). Coverage was 10,940 matched outfield starting positions. These include a partial GW17 in the cache, which is excluded from the scored weeks. Historical deadlines for 2025/26 are approximated at first kickoff minus 90 minutes.

| Ranking | 2025/26 GW6–38 points | 2026/27 GW6–16 points | Combined goals or assists¹ | Combined 8+ scores |
| --- | ---: | ---: | ---: | ---: |
| Fixture alone | 1,080 | 371 | 95 | 62 |
| Fixture × Scout style | 1,107 | 394 | 100 | 65 |
| Fixture × role | 1,109 | 369 | 101 | 61 |
| Baseline with threat and minutes | 1,295 | 457 | 122 | 83 |
| Style with threat and minutes | 1,297 | 459 | 122 | 86 |
| Role with threat and minutes | 1,263 | 441 | 118 | 78 |

¹ Picks with at least one goal or assist. Each row has 396 picks. The style baseline uses Scout's continuous signal before percentile rounding. No multiplier is used for captaincy.

The role adjustment reduced cross-entropy from 2.015647 to 2.014176 in 2025/26 and from 1.990889 to 1.987018 in 2026/27. The approximate 95% intervals for improvement by whole-week resampling were [−0.000396, 0.003390] and [0.001526, 0.006227]. These small changes describe chance distribution. Weeks can remain correlated and the improvement did not translate to higher overall FPL points.

**Decision** Keep the model experimental. Compare future forecasts frozen before deadlines, starting at GW18. Investigate open play and set-piece contributions separately before promoting any changes to Scout or xP.

## Separating open play from set pieces

This replay adds two challengers. Compare `split_pvi` against `role_pvi` for pure matchups and `split_pick` against `role_pick` when weighting by minutes and player threat. The control, selection rules, points and chance-share targets are unchanged.

- **Shooting only.** Corners, direct free kicks and other designated set plays count as set pieces. Open play includes fast breaks. Penalties and own goals are excluded upstream. Use the fraction of non-penalty shot xG from set pieces to divide each player's FPL non-penalty xG. This keeps the two feeds on one scale. Unlinked xG and match-level expected assists retain the original role rating. The effect measures shooting opportunities, not delivery quality or the number of corners conceded.
- **Defence.** Within each opponent and role, estimate the expected set-piece share of shots faced. Weight historical starters' earlier shooting rates by minutes played, using six matches of prior exposure with one total xG, a quarter from set pieces. Include players with no shots. Use the same 120-day half-life as the pooled model. For reference share r, observed set-piece xG S and total linked non-penalty xG T, estimate the share change as `(S - r × T) / (T + 6)`. Bound its magnitude to `0.25 × min(r, 1 − r)`. Divide by r for the relative set-piece change and by 1 − r with opposite sign for open play. The two effects cancel at the reference mix, so the split does not count an opponent's overall weakness twice.
- **Player.** Mix the phase factors over the same recent starting roles as the control. Estimate shooting mix over the last 20 match rows with the same one-xG prior. Apply the change only to the fraction of threat that is tagged shot xG. The constants are fixed assumptions. If no shots can be linked, the original rating stands.
- **Reading the CSV.** `open_play` and `set_piece` are multipliers relative to the pooled role. `set_share` is the estimated fraction of linked shot xG from set pieces. `shot_share` is the fraction of total threat covered. `split_factor` combines them with the existing `role_factor`. A high set-piece multiplier alone is insufficient to recommend a player.

### Split replay results

[Replay of the same 44 gameweeks](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52109266985). Compared all 30,348 score rows with the saved first replay, including ineligible players and the upcoming GW18 preview. Every field from the original export matched. The evaluation still covers 7,353 eligible player-weeks and 396 selections per method.

| Ranking | 2025/26 points | 2026/27 points | Total | Goal or assist | 8+ points |
| --- | ---: | ---: | ---: | ---: | ---: |
| Scout style | 1,107 | 394 | 1,501 | 100 | 65 |
| Pooled role | 1,109 | 369 | 1,478 | 101 | 61 |
| Split role | 1,126 | 371 | 1,497 | 101 | 64 |
| Scout style with threat and minutes | 1,297 | 459 | 1,756 | 122 | 86 |
| Pooled role with threat and minutes | 1,263 | 441 | 1,704 | 118 | 78 |
| Split role with threat and minutes | 1,263 | 473 | 1,736 | 117 | 80 |

The split replaced 31 of 396 matchup picks, including 18 defenders. It won 12 weeks, tied 24 and lost eight against pooled roles. With player threat and minutes, it replaced 17 picks and won six weeks, tied 34 and lost four. All 32 extra points for the latter comparison came from 2026/27.

The primary chance-share check got slightly worse. Cross-entropy increased from 2.006834 to 2.007255. The estimated improvement interval was [−0.000736, −0.000098] with 2,000 paired whole-week resamples. The sample was reused for development and weeks may be correlated. This is evidence against promoting the split, even though the top picks scored more points. Keep it available in the manual research workflow. Scout and projected points stay unchanged.

## Chance creation and crossing

The control is the open-play and set-piece split above. Neither shooting multiplier changes. Each challenger replaces part of the pooled role adjustment on the creative share of a player's last 20 match rows, calculated as xA divided by non-penalty xG plus xA. Players with no previous xA retain their original score.

- **Chance creation.** Estimate how much xA and how many chances each opposing role usually accounts for. For historical matches, distribute the team's actual outfield starter totals using minutes played in that match and each starter's earlier rates. Use six games of prior exposure at 0.1 xA and one chance per 90. Compare actual to expected by opponent and role. Average the xA and chance-count ratios with equal weights.
- **Crossing.** Allocate historical team cross attempts in the same way, with a prior of two attempts per 90. Multiply expected attempts by the player's earlier completion rate, smoothed with four successes in 20 attempts. Compare observed completions with this expectation. A player's crossing weight is attempts divided by attempts plus three times his covered 90s plus six. This is a proxy for reliance on crosses. The data do not identify the chance, recipient, or shot value of an individual cross.
- **Combined.** Apply the crossing factor to the crossing weight and the creation factor to the remainder. The crossing-only test keeps the pooled role factor for the remainder. Use the same recent starting positions, minutes and team strength in all comparisons.

The new opponent estimates use the same 120-day half-life and 0.75–1.25 limits as the original role model. Add equal prior mass to numerator and denominator, using 3 xA, 30 chances or 12 completed crosses. Include recorded zeroes. If any outfield starter lacks a provider row, exclude that side from the new defensive comparisons. Fall back to the original role factor where no opportunities were expected. These constants were fixed before the replay.

### Evaluation

Compare `creation_pvi`, `crossing_pvi` and `combined_pvi` to `split_pvi`. Their corresponding `_pick` versions also weight by recent minutes and attacking threat. The main chance-share metric still uses non-penalty xG plus xA. The separate creative metric uses xA alone, with recent xA rate and minutes held fixed between models. Both use cross-entropy, where lower is better. For wide roles, report mean absolute error in xA after distributing the realised eligible team total by predicted share. This conditional diagnostic measures distribution among teammates. It cannot tell us how well the model predicts absolute team totals. Wide roles are estimated from earlier starts and include full-backs, wingbacks and wingers.

### Creator replay results

[Research run](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52109965076) across 44 weeks. All 30,348 exported control rows matched the previous replay in every pre-existing column. All 10,940 usable outfield starts had the three delivery fields in the normalized cache, which includes matches for warm-up and the partial GW17. The scored sample covers 7,353 eligible player-weeks, including two unmatched results counted as zero.

| Variant | 2025/26 points | 2026/27 points | Total | 8+ scores | Points with minutes and threat | Threat loss | xA loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Phase split | 1,126 | 371 | 1,497 | 64 | 1,736 | 2.007255 | 2.019341 |
| Creation | 1,098 | 390 | 1,488 | 60 | 1,696 | 2.008042 | 2.012196 |
| Crossing | 1,124 | 388 | 1,512 | 66 | 1,707 | 2.007503 | 2.016621 |
| Combined | 1,104 | 390 | 1,494 | 60 | 1,693 | 2.008359 | 2.011741 |

Each ranking makes 396 selections. Crossing alone changed 26 matchup picks and won nine weeks, tied 25 and lost ten. Its 15-point net improvement comes from −2 in the first season and +17 in the second. It also trailed the previous control after weighting by minutes and threat. No variant reduced the overall threat loss. The approximate 95% week-bootstrap intervals for improvement all include zero on that metric.

Combining both signals reduced xA share loss in both seasons. The pooled improvement interval was [0.004161, 0.011004]. That narrower gain did not carry over to the mean absolute error for the 2,561 wide-role player-weeks. It moved from 0.073753 to 0.073848. Crossing alone reached 0.073731, a negligible difference. These are repeated retrospective comparisons. Keep the models in the research workflow pending prospective evaluation. No change to the published PVI or xP.

## Separate FPL position models

Does a formation matchup have a different value for a defender, midfielder or forward? Compare `position_pvi` with `shared_pvi`. Both are fitted on the same history with the same five signals. The `_pick` columns also include the original recent minutes and threat rates.

1. Start from the fixture concession rate. Use five log ratios to represent shot style versus fixture, tactical role versus fixture, open-play and set-piece split versus role, creation versus split, and crossing versus split. Omit the combined variant since it reuses creation and crossing.
2. Learn weights by minimizing cross-entropy for each player's share of his team's non-penalty xG plus xA among eligible teammates. The offset is the log of the baseline pick score. This controls for prior opportunity. Realised FPL points, lineups and future minutes are never training features. Matchup-only rankings remove the player rate and minutes terms after fitting.
3. Both models start from the original tactical role signal. A unit ridge penalty pulls shared coefficients toward this starting point. The second model also fits a deviation for each FPL position, centered across the three groups and with four times the penalty. Sparse groups stay closer to the shared estimate. There are no position intercepts. Penalties were fixed before this comparison.
4. Refit at each deadline, using only earlier scored weeks. A week enters training after its final recorded kickoff plus a three-hour buffer, provided all fixtures are marked finished in the archive. A late match delays the entire week's use. The buffer approximates availability and cannot account for later corrections. The first week has no training data. The training window expands across seasons. The next-week snapshot never enters the fit.
5. Compare the top three per position by FPL points and examine chance-share loss for the entire eligible population. Resample all nine picks together in each weekly block to estimate uncertainty on the mean weekly points difference. Historical comparisons reuse the same 44 gameweeks as earlier experiments. They are exploratory, even with the chronological fit.

### Position replay results

[44-week replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52110637850). All 1,848 top-three lists across the 14 earlier methods matched the saved control. Some numeric export fields differed by about 0.00000001 or less. Each cell below is raw FPL points from the three picks per position per week.

| Matchup model | DEF | MID | FWD | Total | Total with minutes and threat |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original tactical role | 457 | 493 | 528 | 1,478 | 1,704 |
| Crossing | 472 | 504 | 536 | 1,512 | 1,707 |
| Learned shared weights | 439 | 509 | 529 | 1,477 | 1,679 |
| Learned position weights | 448 | 509 | 536 | 1,493 | 1,703 |

Two of the 396 matchup picks changed versus shared weights. The forward change in 2025/26 GW38 gained seven points, and the defender change in 2026/27 GW15 gained nine. The mean weekly gain's approximate 95% bootstrap interval was 0.00 to 0.93 points. When also weighting minutes and threat, four picks changed and the difference was +24 points over 44 weeks. The corresponding interval was 0.00 to 1.36 points per week.

Chance-share loss was 2.007054 versus 2.007048 for the shared fit. The paired interval for improvement was −0.000079 to 0.000071. This does not show a reliable gain. Leave the models in the research workflow. Crossing remains ahead on matchup-only points, while the Scout style baseline remains ahead on picks weighted by threat and minutes (1,756).

## Forecast audit

Run the **PVI research** workflow with the optional audit enabled or run `python -m fpl_edge.backtest.pvi --audit` with a populated store. This adds aggregate diagnostics, leaving the ranking export, web snapshots and production projections unchanged.

The [44-week audit](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52111705966) compared each method on the same 7,353 eligible outfield player-weeks. Each method got three picks per position per week, independent of price, ownership and squad constraints. All 396 picks count, including absences. Two unmatched results were counted as zero. The engine replay used the existing simulator with 5,000 keyed draws per fixture and each season's scoring rules. The roster and prices use earlier match rows, with £4.5m for missing prices. It omits current injury flags, announced penalty order and bookmaker adjustments. This reconstructs a historical comparison and cannot reproduce exactly what a user saw. Only seasons after the minutes model's training period qualify.

| Ordering | 2025/26 | 2026/27 | Total | 8+ | Did not play |
| --- | ---: | ---: | ---: | ---: | ---: |
| Crossing matchup alone | 1,124 | 388 | 1,512 | 66 | 43 |
| Recent player threat × minutes × fixture | 1,295 | 457 | 1,752 | 83 | 31 |
| Simulated expected points | 1,354 | 478 | 1,832 | 88 | 24 |
| Simulated chance of 8+ | 1,431 | 471 | 1,902 | 94 | 24 |

The points engine beat the crossing index in 33 weeks and lost in 11. Mean difference across the nine weekly selections was +7.27 points with a paired whole-week bootstrap interval of +2.91 to +11.48. The comparison with the simpler threat, minutes and fixture benchmark was less decisive at +1.82 [−1.77, +5.30]. Applying the crossing adjustment to that same simple benchmark yielded 1,707 points (−45 total, weekly interval −2.93 to +0.93). The 8+ strategy led the points engine by 77 points in the first season and trailed by seven in the second.

**Three different questions.** Matchup ratings describe the defence. A player-specific adjustment is the ratio of the matchup to the venue-adjusted fixture factor. Full xP estimates total points. Chance-share loss normalizes within each team-fixture, which cancels the common opponent factor. Use it to check the distribution of chances among teammates. Evaluate the opponent level separately and use full points forecasts to test player selection.

For 513 player-seasons with at least four eligible weeks, compare one best and one worst game by signal per player-season. The fixture factor separated 3.39 from 2.26 points. The crossing index separated 3.36 from 2.28. The isolated original role factor separated 2.82 from 2.74. This is descriptive, with no controls for availability or change in team strength. The aggregate results do not establish that the comparison would hold on unseen seasons.

### Paired forecast validation

With `--audit`, each eligible gameweek gets three runs with identical seeds, fixtures and scoring rules. The control uses the historical simulator. One challenger blends the probabilities of a long start, short start, substitute appearance and absence equally with the last five recorded matches. It retains the engine for incomplete histories. The other applies the isolated opponent-by-role factor to non-penalty scoring and its square root to assists, using the simulator's existing matchup logic. This includes teammates outside the evaluation pool. Neither challenger changes the published model.

Compare root mean squared error for minutes and points and Brier score for playing, reaching 60 minutes, scoring or assisting, and reaching eight points. Lower scores are better. Report challenger minus control with paired 95% intervals from 5,000 resamples of whole gameweeks, weighting players equally. Selection totals remain a separate diagnostic. These intervals do not account for multiple experiments or dependence across weeks.

The [paired replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52151826455) covered 44 weeks and 7,353 player-weeks. Neither adjustment improved overall points accuracy.

| Forecast error | Control | Recent minutes | Tactical role |
| --- | ---: | ---: | ---: |
| Minutes RMSE | 29.68 | 30.26 | unchanged |
| Playing Brier | 0.093379 | 0.096748 | unchanged |
| Reaching 60 minutes Brier | 0.163362 | 0.169234 | unchanged |
| Points RMSE | 3.09864 | 3.10792 | 3.09998 |
| Goal or assist Brier | 0.125349 | 0.125521 | 0.125372 |
| Eight points or more Brier | 0.095676 | 0.095660 | 0.095741 |

**Minutes.** The recent blend predicted a 91.2% appearance rate among regulars versus 88.0% observed and 87.0% for the control. The points RMSE change was +0.00928 [+0.00344, +0.01534]. Selecting three per position by expected points did yield 57 extra points in total, but the weekly interval ranged from −0.52 to +3.43. The archive lacks historical injury flags, so these results say nothing about the effect of fixing a conflicting return date.

**Tactics.** The points RMSE change was +0.00135 [+0.00011, +0.00255]. For goal or assist probability, the Brier change was +0.000023 [−0.000100, +0.000142]. Ranking by the probability of eight points or more found 86 qualifying scores with the role adjustment and 94 with the control across 396 selections each. The tactical model won two weeks, tied 32 and lost ten. Keep role effects experimental.

**Upside.** Ranking the control by eight-point probability instead of expected points found six more qualifying scores (94 vs 88). The weekly difference was +0.14 [−0.02, +0.30]. Treat this as a separate upside measure. Validate on fresh gameweeks before using it to decide player rankings.

### Prospective checks

Before the gameweek deadline, download the matching research artifact and run from `engine/` against the current published snapshots.

```sh
python -m fpl_edge.backtest.pvi_snapshot pvi-scores.csv gw-forecast.csv
```

The command creates a new file and refuses to overwrite it. It records every single-fixture player, including players with no assigned role. Blank role estimates stay blank. Use `eligible` for the historical outfield comparison. Match by season, gameweek, player code, team and opponent. The published projections and experimental roles have separate sources and may have been generated at different times. Save the workflow run and site revision with the file.

`p_start` uses the weekly forecast including availability. Older snapshots fall back to the rounded start rate multiplied by availability. `revised_avail` independently applies the current flag handling to the same news and next-round chance. All other forecast fields stay as published, including any earlier mistakes. Once FPL finalizes the week, use confirmed results to evaluate the saved forecasts. Check unresolved players and fixture changes separately before counting absences. Do not substitute a later injury update into an earlier prediction.

## Scout chart and model picks

Only outfield players with minutes this season and **more than 1.0%** FPL selection appear. Selection controls publication only. PVI describes whether a player’s particular shot patterns coincide with unusual concentrations of chances conceded. It does not measure the team’s overall ease of scoring. We keep the previous fixture percentile as a historical control. The separate style and concession columns retain their old meanings.

### Tactical fit

1. Take the previous 365 days of completed league matches before the deadline. Exclude penalties and own goals. Assign each attempt once, in priority order, to direct free kicks, set-piece headers, other set-piece attempts, fast breaks, open-play headers or one of six open-play areas. The sides are from the attacker’s perspective. The source records where each shot was taken. It cannot identify the origin of an assist or a run behind the line. Changes of club, tactical role and data provider can change how relevant older shots are.
2. Weight shots with a 180-day half-life. Average the attempt and xG shares in each pattern. Stabilise sparse profiles with a league prior equivalent to 18 shots and 1.8 xG for a player. Estimate what a defence would normally face by averaging its past opponents’ mixes against other teams, weighted by attempts faced. Shrink those attacking mixes towards the league with 80 shots and 8 xG. Shrink the defensive mix towards that schedule baseline with 90 shots and 9 xG. This reduces the impact of a run against unusual attacking styles.
3. For each pattern multiply the player’s positive excess share over the league by the relative surplus or deficit allowed by the defence versus its baseline, capped at ±1. Sum these products to get s. Display 50 + 50 × s / (0.1 + |s|), rounded to the nearest integer. Neutral is 50. These are descriptive scaling choices. A rating of 75 does not imply a 75% chance or a 25% increase in goals. There is no club quota.
4. Show the strongest contribution in the direction of the total. Require eight player shots and this pattern in at least two matches. A favourable signal also requires a concession of that type in at least three matches. Otherwise show neutral. The panel gives unweighted counts, including shots valued at 0.25 xG or more, plus the stabilised shares. Goals give context without letting a few finishes drive the rating.

The chart defaults to projected gameweek points on the horizontal axis. The two per-90 views remain available. Each shortlist takes up to three available players with PVI ≥60, at least 45 projected minutes and positive xP, ordered by simulated xP. When a club plays twice, both fixtures appear on the chart and the shortlist uses the more favourable qualifying fixture once. Minutes, points and event probabilities span the entire gameweek. The [participation model](availability.md) learns from previous starts, substitutions and absences. The simulator uses those estimates for each player. A goal or assist counts once per draw even if the player scores multiple goals or plays twice. Older snapshots omit this probability.

### Tactical replay

The [tactical replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52188881581) covered 5,978 single-fixture player-weeks across 44 gameweeks. At a cutoff of 60, 628 player-weeks qualified versus 2,446 under the earlier fixture percentiles. Five or more teammates qualified in two club-gameweeks versus 274. The two scales differ, so the reduction partly reflects a more selective cutoff.

Among players projected for at least 45 minutes, we selected up to three per position and week, limited to the number of qualifying tactical picks in that group. All four methods selected 299 players across 117 position-weeks.

| Ranking | Points per pick | Goal or assist | Eight or more points |
| --- | ---: | ---: | ---: |
| Earlier fixture percentile | 4.19 | 24.4% | 19.7% |
| Tactical PVI | 3.91 | 20.4% | 18.7% |
| Highest xP with tactical PVI ≥60 | 4.32 | 24.1% | 21.7% |
| Highest xP regardless of PVI | 4.60 | 29.1% | 22.4% |

The shortlist did not beat xP. Keep it as a way of investigating a specific tactical question. The score has no effect on points or probabilities.

### Do the highlighted chances materialise?

A [second replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52189373894) checks the precise shot pattern shown in the panel. Of the high-PVI appearances, 447 had at least 45 minutes played and a comparison sample of at least 270 minutes from the same player, club and season. Controls were appearances of at least 45 minutes with PVI below 60, including shotless games. For each flagged appearance we counted shots and xG in its highlighted pattern and compared with that player’s control rate in the same pattern, weighting by minutes played.

| In the highlighted pattern | High PVI | Same player’s other appearances |
| --- | ---: | ---: |
| Attempts per 90 | 0.3484 | 0.3830 |
| Non-penalty xG per 90 | 0.0425 | 0.0500 |

This check found no extra danger in the highlighted pattern. It is descriptive and can include later games in the comparison sample. Realised minutes and later matches are used only for this diagnostic. They never enter pre-match features or the shortlist. The groups may still differ by venue, team strength or tactical role. These numbers do not establish a negative effect either.

### Earlier fixture index

The [Scout replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52155598886) covers 5,978 single-fixture player-weeks in 44 gameweeks across 2025/26 and 2026/27. With the same number of selections per position each week, each method made 396 picks.

| Ranking | Points per pick | Goal or assist | Eight or more points |
| --- | ---: | ---: | ---: |
| Highest PVI | 3.65 | 23.2% | 17.2% |
| Highest xP among favourable matchups | 4.67 | 32.3% | 22.0% |
| Highest xP regardless of PVI | 4.72 | 32.8% | 23.5% |

Across the whole pool, PVI 80–100 averaged 3.36 points and PVI 0–39 averaged 2.64. These groups differ in team strength and player quality. A gap between them cannot establish that the style adjustment adds predictive value. Model picks averaged 4.75 projected points and 4.67 realised points. Their estimated 24.1% chance of scoring eight or more points was a little high against the observed 22.0%.

Use the Scout option in the PVI research workflow or run `python -m fpl_edge.backtest.scout` with the engine cache. The replay estimates previous ownership from the latest completed round in which every club played once, dividing recorded selections by 15 to estimate the number of managers. This can miss transfers, thin records and changes near 1%. It uses the default minutes floor, earlier roster records and prices, simulated points and no historical injury flags, live penalty orders or odds. Unmatched records and doubles are excluded. The replay breaks score ties by player code. These are descriptive historical results for individual picks. They do not measure returns on a constrained squad or prove that the shortlist beats ranking by xP.

## Final box-touch and role test

[Locked implementation](https://github.com/YoussefAGRA/fpl-analytics/commit/eed414b) · [Historical replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52194096953)

**Decision rule set before the run.** Continue only to a prospective trial if adding opponent-specific information reduces within-team chance-share loss by at least 0.5% versus the personal model, the lower end of the paired 95% gameweek bootstrap interval is above zero, the candidate beats the original share baseline, and the tactical adjustment adds at least 0.10 realised FPL points per pick versus xP. Otherwise stop predictive work on this version. There is no search over weights or thresholds on the evaluation season.

**Comparison.** Start with the player’s projected minutes times their estimated non-penalty xG and xA per 90. Fit a regularised conditional logit model on 2025/26 for each player’s share of their teammates’ realised non-penalty xG plus xA. The first stage adds box touches and typical box involvement for the player’s starting roles, comparing up to five recent starts against up to twenty at that club. The second stage freezes the first and learns the incremental value of the defence’s box touches and chance volume allowed by role, an interaction with individual box involvement, and the shot-pattern index. Role frequencies use only past starts. All starters in complete outfield lineups contribute to opponent estimates, including players below the publication threshold. Box touches record involvement on the ball. Unreceived runs are unobserved.

**Evaluation.** Use the earlier Scout replay pool with the pre-deadline ownership proxy above 1% and the chart’s season-minutes filter. Keep zero-minute outcomes. Singletons cannot distinguish teammates and contribute only to the picks check. Calculate chance-share cross-entropy on multi-player team groups, weighting by realised chance volume. Lower is better. Resample whole gameweeks 10,000 times with replacement, keeping both methods paired. Compare up to three picks per position per gameweek with at least 45 projected minutes. For that check only the second stage reallocates simulated attacking points among eligible teammates. The team budget is fixed and all other components stay unchanged. No ratings are written to the website.

**Limitations.** 2026/27 was excluded from coefficient fitting, but earlier studies have already examined this season. This is a retrospective test using corrected archives, with limited weeks, imperfect historical ownership, and no historical injury feed. The interval reflects variation across recorded matchweeks. It does not capture training uncertainty or data revisions.

Run with the box_roles option in the PVI research workflow or from engine with the cached data and `python -m fpl_edge.backtest.box_roles`.

### Result and decision

**Stop predictive PVI work with the present inputs.** Training covered 4,508 player-weeks across 33 rounds. Evaluation covered 1,470 player-weeks in 11 subsequent rounds, including 1,459 in the within-team test.

| Model | Chance-share loss |
| --- | ---: |
| Player rates and projected minutes | 1.8518318 |
| Also personal box touches and recent roles | 1.8511672 |
| Also opponent-specific matchups | 1.8514397 |

Personal information reduced loss by about 0.036%. Adding matchups then worsened it by 0.0147%, improving four of 11 weeks. The 95% interval for improvement was −0.0710% to +0.0464%, below the 0.5% minimum. The tactical ranking scored 473 points compared with 479 for xP over 99 selections, a difference of −0.061 per pick. Only one selection changed, so the points difference tells us little on its own. Neither test supports using these matchups in projection or recommendation logic. The descriptive comparison remains available on the research branch.
