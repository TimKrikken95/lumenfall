# Mathematical model

## Design goal

The theoretical RTP is **97%** (house edge 3%). It is configurable through `GameRules.TargetRtpBps` and is not hard-coded anywhere else. The model is built so that **no permitted strategy** can deviate from the target. Path choice affects only volatility, not expected value.

## Definitions

- The multiplier `M` is an integer in hundredths. It starts at `M₀ = 100` (1.00x).
- Each path has a factor `f`: Safe ×1.10, Balanced ×1.35, Risky ×2.00.
- Next multiplier: `M' = min(cap, max(M + 1, ⌊M · f⌋))`. The cap is 1000.00x.
- Conditional success probability of a passage from checkpoint `k`:
  - `k = 0`: `p = RTP / (M'/100)`, which is `TargetRtpBps / (M' · 100)` as an exact fraction.
  - `k > 0`: `p = M / M'`.
- Payout on a cash-out or automatic settlement: `bet · M / 100`. Bets are in whole credits, so the payout is always an exact number of cents.

## Proof: every strategy returns exactly the RTP

Suppose a player passes through multipliers `M₀ → M₁ → … → Mₙ` (any combination of paths, `n ≥ 1`). The probability of surviving all passages is:

```text
P(reach Mₙ) = (RTP · 100 / M₁) · (M₁ / M₂) · … · (Mₙ₋₁ / Mₙ) = RTP · 100 / Mₙ
```

The product telescopes. The expected return of the strategy "follow these paths and then cash out" is:

```text
E[payout / bet] = P(reach Mₙ) · Mₙ / 100 = RTP
```

This holds independently of the chosen paths, the number of steps, rounding (the actual integer `Mᵢ` is used), and the cap (a capped `M'` simply enters the next fraction).

- **Deterministic strategies:** a round has a single live history. Each deterministic strategy is therefore a path sequence followed by a cash-out or an automatic settlement (final checkpoint or cap). Every such sequence returns exactly the RTP.
- **Adaptive and random strategies:** these are probability mixtures of deterministic strategies, so their RTP is also exactly the target.
- **Cash-out at checkpoint 0** (a 100% refund) is not allowed. Otherwise a "never play" strategy would return 100%.

`RtpAnalyzer.AnalyzeAllDeterministicStrategies` checks this exactly with `BigInteger` fractions for all **88,572** deterministic strategies (3 paths × up to 10 checkpoints). Minimum and maximum RTP are both exactly `97/100`. The unit tests repeat this check for 97% and 95%.

## Probabilities and multipliers per path

| Path | Factor | First passage (from 1.00x) | Later passage |
|---|---|---|---|
| Safe (blue) | ×1.10 | 97/110 ≈ 88.2% | ≈ 1/1.10 ≈ 90.9% |
| Balanced (gold) | ×1.35 | 97/135 ≈ 71.9% | ≈ 1/1.35 ≈ 74.1% |
| Risky (violet) | ×2.00 | 97/200 = 48.5% | ≈ 1/2.00 = 50.0% |

The values for later passages vary slightly because of integer rounding of `M'`. The exact values are in `pathOptions` of every snapshot.

The house edge sits entirely in the first passage. Each later passage is fair in expectation (EV-neutral). Commercially, the decision "continue or cash out" is a pure risk-appetite choice that costs no additional edge.

## Simulation (1,000,000 rounds per strategy, seed 20261219)

Full output: [simulation/rtp-report.txt](simulation/rtp-report.txt) and [simulation/rtp-report.json](simulation/rtp-report.json).

| Strategy | Observed RTP | 95% CI | z |
|---|---|---|---|
| Safe until 1.01x | 97.03% | [96.96, 97.10] | +0.89 |
| Safe until 1.50x | 96.91% | [96.76, 97.07] | −1.12 |
| Balanced until 2.00x | 96.93% | [96.70, 97.17] | −0.58 |
| Risky until 5.00x | 96.86% | [96.34, 97.37] | −0.55 |
| Risky until 50.00x | 96.88% | [95.35, 98.41] | −0.15 |
| Safe to the end | 97.00% | [96.75, 97.24] | −0.03 |
| Risky to the end (1000x) | 99.40% | [93.22, 105.58] | +0.76 |
| Random paths, 25% cash-out | 97.14% | [96.57, 97.71] | +0.48 |

All observations fall within their 95% confidence interval around the theoretical 97%. The wide interval for "Risky to the end" reflects the very high volatility: a win rate of 0.1% at 1000x. It converges only with considerably more rounds.

## Provably fair draws (1,000,000 rounds per strategy, fresh random seeds)

The same strategies, but every passage is drawn with the production algorithm from [fairness.md](fairness.md) (HMAC-SHA256 + rejection sampling, a new random server and client seed per round): `--fair`. Full output: [simulation/rtp-report-fair.txt](simulation/rtp-report-fair.txt).

| Strategy | Observed RTP | 95% CI | z |
|---|---|---|---|
| Safe until 1.01x | 96.96% | [96.89, 97.02] | −1.27 |
| Safe until 1.50x | 96.96% | [96.81, 97.11] | −0.53 |
| Balanced until 2.00x | 96.86% | [96.63, 97.10] | −1.15 |
| Risky until 5.00x | 97.23% | [96.72, 97.74] | +0.88 |
| Risky until 50.00x | 97.90% | [96.36, 99.44] | +1.15 |
| Safe to the end | 96.86% | [96.62, 97.11] | −1.10 |
| Risky to the end (1000x) | 96.80% | [90.70, 102.90] | −0.06 |
| Random paths, 25% cash-out | 97.01% | [96.45, 97.57] | +0.03 |

All observations again fall within their 95% confidence interval around 97%, so the provably fair draw does not change the RTP.

## Assumptions

- The RNG is uniform. `RandomNumberGenerator.GetInt32` is unbiased; HMAC-SHA256 output is treated as uniform, and rejection sampling removes the modulo bias.
- Bets are whole credits, so there is no payout rounding.
- Abandoned rounds (no action for `Game:AbandonedRoundTimeout`) do not change the RTP. After at least one passage they are auto-cashed-out at the current multiplier, which is exactly the value of the strategy "stop here". Before the first passage no outcome has been drawn, so the round is voided and the bet refunded; a voided round is not a wager and is excluded from RTP statistics.
