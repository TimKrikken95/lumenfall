import type { ActionResponse, GameLimits, GameSnapshot, PassageResult, RoundView } from '../api/contracts'

export const limits: GameLimits = {
  minBetCents: 100,
  maxBetCents: 100_000,
  betIncrementCents: 100,
  maxCheckpoints: 10,
  maxMultiplierHundredths: 100_000,
  targetRtpBps: 9_700,
  paths: [
    { path: 'safe', multiplierFactorBps: 11_000 },
    { path: 'balanced', multiplierFactorBps: 13_500 },
    { path: 'risky', multiplierFactorBps: 20_000 },
  ],
}

export function round(overrides: Partial<RoundView> = {}): RoundView {
  return {
    roundId: 'round-1',
    roundNumber: 1,
    betCents: 1_000,
    checkpoint: 0,
    maxCheckpoints: 10,
    multiplierHundredths: 100,
    potentialPayoutCents: 1_000,
    status: 'active',
    endReason: null,
    canCashOut: false,
    payoutCents: 0,
    pathOptions: [
      { path: 'safe', risk: 'low', multiplierOnSuccessHundredths: 110, successProbability: 0.8818 },
      { path: 'balanced', risk: 'medium', multiplierOnSuccessHundredths: 135, successProbability: 0.7185 },
      { path: 'risky', risk: 'high', multiplierOnSuccessHundredths: 200, successProbability: 0.485 },
    ],
    steps: [],
    seeds: { serverSeedHash: 'hash-1', clientSeed: 'client-1', serverSeed: null },
    ...overrides,
  }
}

export function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return { balanceCents: 100_000, round: null, history: [], fairness: { clientSeed: 'client-1', nextServerSeedHash: 'hash-2' }, limits, ...overrides }
}

export function accepted(snap: GameSnapshot, passage: PassageResult | null = null): ActionResponse {
  return { accepted: true, error: null, passage, snapshot: snap }
}
