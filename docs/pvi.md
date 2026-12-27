# Positional vulnerability research

The question is whether this particular player's likely position gives him an unusual advantage against the defence, beyond ordinary fixture difficulty. A high rating is not a prediction of points. This experiment runs separately from Scout and the points engine.

## Evaluation plan

- Use the engine cache without fetching data. Use 2025/26 for initial exposure. Replay all officially finished 2026/27 gameweeks in deadline order. Use only matches already played before each deadline to construct model features. These are retrospective reconstructions using today's corrected data. They cannot reproduce late news or old injury feeds.
- Compare the same players against venue-adjusted opponent strength and the current shot-style multiplier. Compare both matchup-only rankings and picks weighted by recent minutes and attacking threat. Never filter on the actual start or on minutes in the target game. Keep zero-minute scores.
- Primary check for the role adjustment is whether it improves predicted shares of attacking chances within a team. Compare non-penalty xG plus expected assists. Report FPL points, goals or assists and 8+ point games separately for the three highest scores per outfield position per week. A captain, clean sheet or bonus point can change FPL scores without telling us much about attacking matchups.
- Compare with the 15 archived GW12–16 charts on their labelled players only. Keep the transcriptions outside this repository. Chart selection and ties make these five weeks exploratory. Reserve future weeks for confirmation. Do not enable a new ranking or modify xP based on a handful of hauls.
