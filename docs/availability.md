# Playing time and availability

The simulator estimates three separate probabilities for a fit player. The player can start, come on if benched, or reach 60 minutes if starting. A substitute can still reach 60 minutes. The match availability multiplier scales both entry routes exactly once.

The [participation model](../engine/fpl_edge/models/participation.py) calibrates all three estimates from their original probabilities, position, recent full games (85+ minutes), unused games, substitute appearances and the latest match. In particular, a start cut short before 45 minutes has a different meaning from a 20-minute appearance off the bench. The model cannot distinguish an injury from a tactical substitution with certainty.

Use the original estimates for incomplete five-match histories, first appearances back from flag-explained absences, and historical fits within the training window. The existing return adjustment remains in force for those absences.

## Flag handling

- For flagged players, a valid next-round percentage takes precedence over an estimated return date. Fully available and unavailable statuses retain their explicit handling.
- Compare a dated return to the kickoff of each fixture, falling back to the gameweek deadline if kickoff is unknown. A return date remains an estimate. The existing 90% availability assumption from that date onward has not been validated against historical flags.
- In doubles, the two fixtures can have different availability. The weekly availability field is the higher of the two. The displayed starting probability is the probability of at least one start under the simulator's independent match draws. A blank has zero minutes and starts.
- The player profile's underlying start rate remains conditional on availability. My Team uses the gameweek probability. The Scout matchup information and tactical PVI research stay separate from projected points.

## Validation

The [replay](https://github.com/YoussefAGRA/fpl-analytics/actions/runs/52154231232) fit the three logistic regressions on 2022/23 through 2024/25. It evaluated 36,188 matched player-gameweeks across 52 completed weeks in 2025/26 and 2026/27. A player needed five known match records and one game in the target week. The roster and prices came from earlier matches. Simulations used the same 5,000 draws per fixture for the two models.

| Error measure | Original | Calibrated |
| --- | ---: | ---: |
| Starting, Brier | 0.08419 | 0.07999 |
| Coming on if benched, Brier | 0.08893 | 0.08327 |
| Reaching 60 if starting, Brier | 0.06389 | 0.06218 |
| Any appearance, Brier | 0.09170 | 0.08672 |
| Reaching 60 overall, Brier | 0.08651 | 0.08335 |
| Minutes, RMSE | 22.20 | 21.74 |
| FPL points, RMSE | 1.969 | 1.958 |
| Scoring 8+ points, Brier | 0.03444 | 0.03436 |

Lower is better. The 5.4% relative reduction in appearance error is a change in mean squared probability error. It does not mean that 5.4% more lineups were predicted correctly. The paired 95% interval for the change in appearance error was −0.00573 to −0.00421, resampling whole gameweeks. Among 20,018 observations with at least one appearance in the previous five matches, that error fell from 0.14123 to 0.13429.

The archive lacks historical injury flags and announced penalty orders. This measures the participation model without live flags, odds or PVI. It cannot establish how well the return-date rules predict actual recoveries. The later seasons have been used in earlier experiments. Check fresh [pre-deadline snapshots](pvi.md#prospective-checks) before drawing conclusions about future performance.

## Reproduction

Select the availability option in the **PVI research** workflow. The job reads the engine cache, fits the models again, evaluates the committed coefficients and checks a disposable build when there is an upcoming week. With the same cache, run `python -m fpl_edge.backtest.availability` from `engine/`. Historical data corrections can change the fitted coefficients. The replay reports differences and leaves the published version untouched.
