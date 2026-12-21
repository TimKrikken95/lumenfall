# Provably fair outcomes

Every passage outcome can be recomputed by the player after the round. The server commits to its secret before the round starts, and the player contributes a seed of their own, so neither side can steer the result.

## Commit and reveal

1. Each player always has a **next server seed** (32 bytes from the OS CSPRNG, written as 64 lowercase hex characters) and a **client seed**. The server publishes only `SHA-256(serverSeed)` (the *commitment*) in the snapshot (`fairness.nextServerSeedHash`).
2. The player may change the client seed at any time (`SetClientSeed`). Because the commitment is already fixed, the server cannot pick a server seed to suit the client seed.
3. `StartRound` locks the pair `(serverSeed, clientSeed)` into the round and immediately generates a new next server seed (with a new commitment).
4. While the round is active, `round.seeds` shows the hash and the client seed; `serverSeed` is `null`.
5. When the round ends (lost, cashed out, auto cash-out, or void) the server reveals `round.seeds.serverSeed`. The player checks that its SHA-256 equals the commitment and recomputes every passage.

A client seed change applies to the **next** round only; the active round keeps the seeds it started with.

**Client seed rules:** 1–64 characters from `A–Z a–z 0–9 _ -` (otherwise error `invalidClientSeed`). The default is 16 random hex characters.

## Drawing one passage

For the passage starting at checkpoint `k` with success probability `numerator / denominator`:

```
attempt = 0
loop:
  mac   = HMAC-SHA256(key = UTF8(serverSeed), message = UTF8("{clientSeed}:{k}:{attempt}"))
  for each of the 4 big-endian uint64 words w in mac:
    if w <= 2^64 - 1 - ((2^64 - 1) mod D + 1) mod D:     # rejection sampling: exactly uniform
      draw = w mod D
      success = draw < numerator
      done
  attempt += 1
```

`D` is the denominator. Rejection removes the modulo bias, so every `draw` in `[0, D)` is equally likely. With the game's denominators (≤ 10⁷) a rejection practically never happens.

The probabilities come from the public rules (`limits.paths`, `limits.targetRtpBps`, `limits.maxMultiplierHundredths`), see [mathematics.md](mathematics.md):

- `next = min(max(floor(current × factorBps / 10000), current + 1), maxMultiplier)` in hundredths, starting at `100`;
- checkpoint 0: `numerator = targetRtpBps`, `denominator = next × 100`;
- later checkpoints: `numerator = current × 100`, `denominator = next × 100`.

Path factors: safe `11000`, balanced `13500`, risky `20000`.

## Reference vectors

Both the C# engine (`ProvablyFairTests.cs`) and the browser verifier (`fairness.test.ts`) are pinned to these values:

| Input | Value |
|---|---|
| Server seed | `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` |
| SHA-256 | `6c86c6aac5fb24bcf5d9939cb7d7d5645ce39418f449e03b262dd4fa14b4b92b` |
| Client seed | `player-seed` |

| Checkpoint | D | Draw |
|---|---|---|
| 0 | 11000 | 2176 |
| 1 | 11000 | 6262 |
| 2 | 11000 | 8643 |
| 7 | 11000 | 5055 |
| 0 | 3·2⁶¹ | 3692592164345907320 |
| 3 | 3·2⁶¹ | 3113258013331539851 (first word rejected) |
| 10 | 3·2⁶¹ | 5392604063303618798 (three words rejected) |

Example: on the safe path, checkpoint 0 has probability 9700/11000. The draw is 2176 < 9700, so the passage succeeds and the multiplier becomes 1.10x.

## In the game

The shield button in the HUD opens the *Provably fair* panel. It shows the next commitment, lets the player edit or randomise the client seed, and verifies the last ended round in the browser (`src/frontend/src/game/fairness.ts`, Web Crypto). The verifier is an independent TypeScript implementation; it uses only the revealed seeds, the recorded path choices and the published rules, and reports a mismatch if any hash, draw, or multiplier differs.

## RTP impact

None. HMAC-SHA256 output is treated as uniform, and rejection sampling makes each draw exactly uniform, so the probabilities are the same rational values as before. The simulator confirms this with `--fair` (fresh random seeds per round), see [mathematics.md](mathematics.md).

## Limitations of the prototype

- Seeds are stored in plaintext in SQLite. A production system would encrypt unrevealed server seeds at rest or keep them in an HSM/secret store.
- Rounds played before this feature have no seeds and are shown as "cannot be verified". An active legacy round receives fresh seeds when it is loaded.
- There is no separate seed-rotation history; each round carries its own seeds, which is enough to verify it.
