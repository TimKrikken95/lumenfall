# Architecture

## Layers

| Layer | Project | Responsibility |
|---|---|---|
| Game mechanics and maths | `Lumenfall.Engine` | `GameRules`, `ProgressionMath`, `Round` state machine, `RtpAnalyzer`. No I/O, no presentation. |
| Random outcome generation | `Lumenfall.Engine` (`ProvablyFair`, `IRoundOutcomeProvider`, `IOutcomeSource`) | `ProvablyFairOutcomes` in production: HMAC-SHA256 of the round's server and client seed (see [fairness.md](fairness.md)). `CryptoOutcomeSource` and `SeededOutcomeSource` are for simulations and tests. |
| Round management and balance | `Lumenfall.Server/Game/GameService` | Per-player lock, bet deduction/payout credit, idempotency, and history. |
| Persistence | `Lumenfall.Server/Persistence` | `SqlitePlayerStore` (EF Core + SQLite, write-through) behind `IPlayerStore`. `InMemoryPlayerStore` for tests or `Persistence:Provider=InMemory`. |
| Abandoned rounds | `Lumenfall.Server/Game/AbandonedRoundSweeper` | Background service that settles idle rounds and pushes the new snapshot to the player. |
| Realtime transport | `Lumenfall.Server/Hubs/GameHub` | Thin SignalR hub. It contains no rules. |
| Betting simulation | `Lumenfall.Simulation` | Monte Carlo runner and player strategies. |
| Presentation | `src/frontend` | React UI. Animates confirmed server results only. See *Frontend* below. |

## Round state machine

```text
             StartRound (bet deducted)
                     │
                     ▼
   ┌──────── Active @ checkpoint k ◄───────────┐
   │      │                │                   │
   │ CashOut (k > 0)  ChoosePath(path)         │ success, k+1 < max, M < cap
   │      │                ├───────────────────┘
   │      ▼                ├── success, k+1 = max ──► CashedOut (FinalCheckpoint)
   │  CashedOut            ├── success, M = cap ────► CashedOut (MaxMultiplier)
   │  (PlayerCashOut)      └── failure ─────────────► Lost (PathFailed)
   │
   └── idle ≥ AbandonedRoundTimeout ──► CashedOut (AutoCashOut) if k > 0
                                        Voided (bet refunded)    if k = 0
```

- A cash-out is only possible after at least one successful passage. At checkpoint 0 there is no **Cash Out** option.
- Every action carries `expectedCheckpoint` and `roundId`. Stale or duplicate actions are rejected with `CheckpointMismatch`, `RoundNotActive`, or `NoActiveRound`.
- An ended round accepts no further actions, so a cash-out after a loss is impossible.

## Abandoned rounds and reconnects

An active round is persisted, so closing the tab, losing the connection, or restarting the server does not end it. On reconnect the client fetches the snapshot and continues where it was.

A round with no player action for `Game:AbandonedRoundTimeout` (default 30 minutes) is settled by `AbandonedRoundSweeper` (checked every `Game:AbandonedRoundSweepInterval`):

| State when abandoned | Result | Why |
|---|---|---|
| Checkpoint > 0 | `CashedOut` / `AutoCashOut` at the current multiplier | Same value as a player cash-out, so the RTP is unchanged and the player never loses a win by disconnecting. |
| Checkpoint 0 | `Voided`, bet refunded | No outcome has been drawn yet, so there is nothing to settle. A void is not a wager and gives no advantage. |

Every player action resets the timer. Connected clients of that player receive a `SnapshotUpdated` event.

## Persistence (SQLite + EF Core)

| Table | Content |
|---|---|
| `Players` | Fictional balance. A row is created on the player's first action. |
| `Rounds` | Bet, status, end reason, checkpoint, multiplier, payout, timestamps. A filtered unique index allows at most one `Active` round per player. |
| `RoundSteps` | Every resolved passage (path, success, resulting multiplier). |
| `ProcessedActions` | The last `Game:IdempotencyCacheSize` action results per player, so a retried `actionId` returns the same response even after a restart. |

- **Write-through:** `GameService` mutates the cached `PlayerState` under the player's lock and then calls `IPlayerStore.Save`, which writes balance, round, steps, and processed action in one transaction. Only then is the response returned.
- **Failure handling:** if the save fails, the cached state is evicted and the error is returned. The next request reloads the last committed state, so memory and database never diverge.
- **Restore by replay:** on load, rounds are rebuilt with `Round.Restore`, which replays the recorded passages through the engine rules without drawing new outcomes. Data that no longer matches the rules (tampering or an incompatible rules change) is rejected for active rounds and skipped for the last ended round.
- **Schema changes** go through EF Core migrations in `Persistence/Migrations`; they are applied at startup. SQLite runs in WAL mode.

## SignalR contract (`/hubs/game?playerId=<guid>`)

Enums are serialised as camelCase strings. Money is in integer cents. Multipliers are integer hundredths (`135` = 1.35x).

| Client → server | Request | Response |
|---|---|---|
| `GetSnapshot()` | – | `GameSnapshotDto` |
| `StartRound` | `{ actionId, betCents }` | `ActionResponseDto` |
| `ChoosePath` | `{ actionId, roundId, checkpoint, path }` | `ActionResponseDto` |
| `CashOut` | `{ actionId, roundId, checkpoint }` | `ActionResponseDto` |
| `SetClientSeed` | `{ actionId, clientSeed }` | `ActionResponseDto` (applies from the next round) |

| Server → client event | Payload | Purpose |
|---|---|---|
| `SnapshotUpdated` | `GameSnapshotDto` | Synchronises other connections (tabs and devices) of the same player. |

`ActionResponseDto = { accepted, error?: { code, message }, passage?: { fromCheckpoint, path, success, multiplierHundredths }, snapshot }`

The `snapshot` field contains the balance, the active (or last) round with `pathOptions` (multiplier and exact success probability per path), the last 20 rounds, the fairness commitment (`{ clientSeed, nextServerSeedHash }`), and the game limits including the path factors. Each round carries `seeds: { serverSeedHash, clientSeed, serverSeed }`; `serverSeed` is `null` until the round has ended.

**Idempotency:** `actionId` is a client-generated GUID. A retry with the same id returns the original result and never deducts or pays twice. The last 100 actions per player are kept, in memory and in the database.

## Frontend

| Folder | Responsibility |
|---|---|
| `src/api` | `contracts.ts` (a TypeScript mirror of the DTOs) and `gameClient.ts` (the SignalR client with auto-reconnect; it re-fetches the snapshot after a reconnect). |
| `src/game` | Framework-free client logic. `gameState.ts` holds the pure reducer and view selector. `gameController.ts` sequences actions and animations. `regions.ts`, `sceneLayout.ts` and `format.ts` handle presentation. |
| `src/components` | React views (`Scene`, `Hud`, `PathChoices`, `ControlBar`, `ResultBanner`). They contain no game rules. |

**Animation follows the server.** On a path choice the Lumen starts its approach immediately while the request is in flight. When the response arrives, the controller holds back the new snapshot. Only when the crossing animation has finished do the multiplier, balance and options update. A failed passage always breaks at the same fixed point of the bridge, so the visuals never suggest an "almost made it" (no near-misses).

**Regions** (Crystal Valley → Floating Gardens → Celestial Ruins → Violet Storm → Heart Star) are pure presentation, derived from `checkpoint / maxCheckpoints`. A new region is one entry in `regions.ts` plus optional island decoration; the engine is unaffected.

**Rendering:** SVG + CSS (with `@property` colour transitions) and a small `requestAnimationFrame` hook for the Lumen's motion. Particles are drawn on a canvas laid over the SVG (`ParticleLayer.tsx`), driven by a framework-free simulation (`game/particles.ts`) and effect presets (`game/effects.ts`). There is no animation dependency; PixiJS remains an option if particle density outgrows Canvas 2D. `prefers-reduced-motion` shortens the timings, disables particles and the multiplier count-up, and disables decorative animations.

**Effects only follow confirmed results.** The crossing hook emits `onLand` and `onBreak` events at the moment the Lumen actually reaches the island or the fixed break point. The landing burst, the collapse (shards, sparks, screen shake) and the cash-out fountain are triggered from those events, or from a confirmed `cashedOut` snapshot. A cash-out celebration only plays for a round the player watched being played, so it does not replay after a page reload. Win tiers ("Great win" from 5x, "Epic win" from 25x) scale the celebration and depend only on the final multiplier. Each region has its own ambient particles. The lightning in the Violet Storm runs on a fixed loop that has nothing to do with outcomes. Entering a new region shows a short title card. Background layers move with progress (parallax).

**Audio.** All sound is synthesised at runtime with the Web Audio API (`src/audio`), so the game ships without audio files or licensed samples. `soundDesign.ts` holds the pure data: an ambient pad and wind bed for each region, a pentatonic ladder that rises one step for every landed bridge, a separate timbre for each path, and cash-out arpeggios that scale with the win tier. `SoundEngine` creates the `AudioContext` only after the first user gesture, as browsers require, and suspends it while the tab is hidden. The same rule applies as for visuals: landing and collapse sounds are triggered by the crossing events, and the cash-out fanfare only plays for a confirmed `cashedOut` result. No sound hints at a result before the server has confirmed it. Audio still plays when reduced motion is on. Players can mute with the speaker button or the `M` key, and the choice is stored in `localStorage` (`lumenfall.muted`).

## Security and fairness model

- The server is authoritative. Outcomes are provably fair: `draw < numerator` where `draw` is an exactly uniform integer in `[0, denominator)` derived from HMAC-SHA256 of the round's server seed and client seed, with rejection sampling. Probabilities are exact rationals, so there is no floating-point bias. Details: [fairness.md](fairness.md).
- The server seed is committed (SHA-256) before the round and revealed only after it ends, so the client cannot read future outcomes, and the server cannot change them after the bet. The player's own client seed prevents the server from choosing a favourable seed.
- The "Provably fair" panel (`FairnessPanel.tsx`, `game/fairness.ts`) independently re-verifies the last round in the browser.
- The client sends only intent: bet, path, cash-out. Multipliers, payouts, and balance are always computed server-side.
- Path probabilities are shown to the player as they are. No visual representation may suggest a different probability, and there are no deceptive near-misses.

## Known prototype limitations

- Identity is a client-supplied `playerId`. There is no authentication yet.
- The store assumes a single server process owns the SQLite file (round numbers and the player cache are per process). Horizontal scaling needs a shared database and a distributed lock or optimistic concurrency.
- Loaded players stay cached for the lifetime of the process; there is no eviction policy for idle players yet.
- Database calls are synchronous inside the player lock. This is fine for the prototype but limits throughput per player.
- Seeds are stored in plaintext in SQLite; unrevealed server seeds should be encrypted at rest in production.
