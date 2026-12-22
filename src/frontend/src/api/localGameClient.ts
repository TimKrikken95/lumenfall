import type {
  ActionResponse,
  CashOutRequest,
  ChoosePathRequest,
  GameErrorCode,
  GameLimits,
  GameSnapshot,
  PassageResult,
  PathId,
  RiskLevel,
  RoundHistoryEntry,
  RoundView,
  SetClientSeedRequest,
  StartRoundRequest,
} from './contracts'
import type { GameClient, GameClientEvents } from './gameClient'
import { draw, nextMultiplier, randomClientSeed, sha256Hex, successProbability } from '../game/fairness'

/**
 * Backend-free client for the static demo build (GitHub Pages). It mirrors the server rules in the
 * browser, including provably fair draws, but nothing is persisted: a reload starts a fresh session.
 * The real game keeps all outcomes on the server; this exists only to try the game on other devices.
 */

const LIMITS: GameLimits = {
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

const RISK: Record<PathId, RiskLevel> = { safe: 'low', balanced: 'medium', risky: 'high' }
const STARTING_BALANCE_CENTS = 100_000
const HISTORY_SIZE = 20

const ERRORS: Record<GameErrorCode, string> = {
  invalidBet: 'Bet must be between 1 and 1000 credits in whole credits.',
  insufficientBalance: 'Insufficient balance.',
  roundAlreadyActive: 'A round is already active.',
  noActiveRound: 'There is no active round.',
  roundNotActive: 'The round has ended.',
  checkpointMismatch: 'The round is at a different checkpoint.',
  cashOutNotAvailable: 'Cash-out is available after the first successful passage.',
  unknownPath: 'Unknown path.',
  invalidClientSeed: 'Client seed: use 1–64 letters, digits, - or _.',
}

class RuleError extends Error {
  readonly code: GameErrorCode

  constructor(code: GameErrorCode) {
    super(ERRORS[code])
    this.code = code
  }
}

interface Seeds {
  serverSeed: string
  serverSeedHash: string
}

async function newServerSeed(): Promise<Seeds> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const serverSeed = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { serverSeed, serverSeedHash: await sha256Hex(serverSeed) }
}

const payout = (betCents: number, multiplierHundredths: number) => Math.floor((betCents * multiplierHundredths) / 100)

export class LocalGameClient implements GameClient {
  private balanceCents = STARTING_BALANCE_CENTS
  private round: RoundView | null = null
  private roundSecret: string | null = null
  private roundCounter = 0
  private history: RoundHistoryEntry[] = []
  private clientSeed = randomClientSeed()
  private next: Seeds | null = null
  private readonly responses = new Map<string, ActionResponse>()
  // Actions run one at a time, like the server's per-player lock.
  private queue: Promise<unknown> = Promise.resolve()

  /** A small artificial delay keeps the pacing close to a real network round trip. */
  private readonly latencyMs: number

  constructor(latencyMs = 120) {
    this.latencyMs = latencyMs
  }

  async connect(events: GameClientEvents): Promise<void> {
    events.onStatus('connecting')
    this.next ??= await newServerSeed()
    events.onStatus('connected')
    events.onSnapshot(this.snapshot())
  }

  async getSnapshot(): Promise<GameSnapshot> {
    this.next ??= await newServerSeed()
    return this.snapshot()
  }

  startRound(request: StartRoundRequest): Promise<ActionResponse> {
    return this.execute(request.actionId, async () => {
      if (this.round?.status === 'active') throw new RuleError('roundAlreadyActive')
      const bet = request.betCents
      if (!Number.isInteger(bet) || bet < LIMITS.minBetCents || bet > LIMITS.maxBetCents || bet % LIMITS.betIncrementCents !== 0) {
        throw new RuleError('invalidBet')
      }
      if (bet > this.balanceCents) throw new RuleError('insufficientBalance')

      const seeds = this.next ?? (await newServerSeed())
      this.next = await newServerSeed()
      this.balanceCents -= bet
      this.roundSecret = seeds.serverSeed
      this.round = this.withOptions({
        roundId: crypto.randomUUID(),
        roundNumber: ++this.roundCounter,
        betCents: bet,
        checkpoint: 0,
        maxCheckpoints: LIMITS.maxCheckpoints,
        multiplierHundredths: 100,
        potentialPayoutCents: bet,
        status: 'active',
        endReason: null,
        canCashOut: false,
        payoutCents: 0,
        pathOptions: [],
        steps: [],
        seeds: { serverSeedHash: seeds.serverSeedHash, clientSeed: this.clientSeed, serverSeed: null },
      })
      return null
    })
  }

  choosePath(request: ChoosePathRequest): Promise<ActionResponse> {
    return this.execute(request.actionId, async () => {
      const round = this.activeRound(request.roundId, request.checkpoint)
      const rule = LIMITS.paths.find((candidate) => candidate.path === request.path)
      if (!rule) throw new RuleError('unknownPath')

      const current = round.multiplierHundredths
      const target = nextMultiplier(current, rule.multiplierFactorBps, LIMITS.maxMultiplierHundredths)
      const { numerator, denominator } = successProbability(round.checkpoint, current, target, LIMITS.targetRtpBps)
      const value = await draw(this.roundSecret!, round.seeds!.clientSeed, round.checkpoint, BigInt(denominator))
      const success = value < BigInt(numerator)

      const passage: PassageResult = { fromCheckpoint: round.checkpoint, path: request.path, success, multiplierHundredths: success ? target : current }
      let next: RoundView = { ...round, steps: [...round.steps, passage] }
      if (!success) {
        next = this.end(next, 'lost', 'pathFailed', 0)
      } else {
        next = { ...next, checkpoint: round.checkpoint + 1, multiplierHundredths: target, potentialPayoutCents: payout(round.betCents, target), canCashOut: true }
        if (target >= LIMITS.maxMultiplierHundredths) next = this.end(next, 'cashedOut', 'maxMultiplier', next.potentialPayoutCents)
        else if (next.checkpoint >= LIMITS.maxCheckpoints) next = this.end(next, 'cashedOut', 'finalCheckpoint', next.potentialPayoutCents)
        else next = this.withOptions(next)
      }
      this.round = next
      return passage
    })
  }

  cashOut(request: CashOutRequest): Promise<ActionResponse> {
    return this.execute(request.actionId, async () => {
      const round = this.activeRound(request.roundId, request.checkpoint)
      if (!round.canCashOut) throw new RuleError('cashOutNotAvailable')
      this.round = this.end(round, 'cashedOut', 'playerCashOut', round.potentialPayoutCents)
      return null
    })
  }

  setClientSeed(request: SetClientSeedRequest): Promise<ActionResponse> {
    return this.execute(request.actionId, async () => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(request.clientSeed)) throw new RuleError('invalidClientSeed')
      this.clientSeed = request.clientSeed
      return null
    })
  }

  private execute(actionId: string, action: () => Promise<PassageResult | null>): Promise<ActionResponse> {
    const run = async (): Promise<ActionResponse> => {
      const previous = this.responses.get(actionId)
      if (previous) return previous
      if (this.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, this.latencyMs))
      let response: ActionResponse
      try {
        const passage = await action()
        response = { accepted: true, error: null, passage, snapshot: this.snapshot() }
      } catch (error) {
        if (!(error instanceof RuleError)) throw error
        response = { accepted: false, error: { code: error.code, message: error.message }, passage: null, snapshot: this.snapshot() }
      }
      this.responses.set(actionId, response)
      return response
    }
    const result = this.queue.then(run, run)
    this.queue = result.catch(() => undefined)
    return result
  }

  private activeRound(roundId: string, checkpoint: number): RoundView {
    const round = this.round
    if (!round || round.roundId !== roundId) throw new RuleError('noActiveRound')
    if (round.status !== 'active') throw new RuleError('roundNotActive')
    if (round.checkpoint !== checkpoint) throw new RuleError('checkpointMismatch')
    return round
  }

  private withOptions(round: RoundView): RoundView {
    const pathOptions = LIMITS.paths.map(({ path, multiplierFactorBps }) => {
      const target = nextMultiplier(round.multiplierHundredths, multiplierFactorBps, LIMITS.maxMultiplierHundredths)
      const { numerator, denominator } = successProbability(round.checkpoint, round.multiplierHundredths, target, LIMITS.targetRtpBps)
      return { path, risk: RISK[path], multiplierOnSuccessHundredths: target, successProbability: numerator / denominator }
    })
    return { ...round, pathOptions }
  }

  private end(round: RoundView, status: RoundView['status'], endReason: NonNullable<RoundView['endReason']>, payoutCents: number): RoundView {
    this.balanceCents += payoutCents
    const ended: RoundView = {
      ...round,
      status,
      endReason,
      payoutCents,
      canCashOut: false,
      pathOptions: [],
      seeds: round.seeds && { ...round.seeds, serverSeed: this.roundSecret },
    }
    this.history = [
      {
        roundNumber: ended.roundNumber,
        betCents: ended.betCents,
        multiplierHundredths: ended.multiplierHundredths,
        payoutCents,
        status,
        endReason,
        endedAt: new Date().toISOString(),
      },
      ...this.history,
    ].slice(0, HISTORY_SIZE)
    return ended
  }

  private snapshot(): GameSnapshot {
    return {
      balanceCents: this.balanceCents,
      round: this.round,
      history: this.history,
      fairness: { clientSeed: this.clientSeed, nextServerSeedHash: this.next?.serverSeedHash ?? '' },
      limits: LIMITS,
    }
  }
}
