import type { ActionResponse, Fairness, GameErrorCode, GameLimits, GameSnapshot, PathId, PathOption, RoundEndReason, RoundHistoryEntry, RoundStatus, RoundView } from '../api/contracts'
import type { ConnectionStatus } from '../api/gameClient'
import { regionFor, type Region } from './regions'

export type CrossingResult = 'pending' | 'success' | 'fail'

export interface Crossing {
  path: PathId
  fromCheckpoint: number
  result: CrossingResult
}

export interface GameState {
  connection: ConnectionStatus
  /** Snapshot currently shown to the player. */
  snapshot: GameSnapshot | null
  /** Newer server snapshot held back until the crossing animation has finished. */
  heldSnapshot: GameSnapshot | null
  crossing: Crossing | null
  busy: boolean
  betCents: number
  notice: string | null
}

export type GameEvent =
  | { type: 'connection'; status: ConnectionStatus }
  | { type: 'snapshot'; snapshot: GameSnapshot }
  | { type: 'actionStarted'; action: 'start' | 'cashOut' }
  | { type: 'actionStarted'; action: 'choose'; path: PathId; fromCheckpoint: number }
  | { type: 'actionCompleted'; response: ActionResponse }
  | { type: 'actionFailed'; message: string }
  | { type: 'crossingFinished' }
  | { type: 'betChanged'; betCents: number }
  | { type: 'noticeDismissed' }

export const initialState: GameState = {
  connection: 'connecting',
  snapshot: null,
  heldSnapshot: null,
  crossing: null,
  busy: false,
  betCents: 1_000,
  notice: null,
}

const ERROR_MESSAGES: Record<GameErrorCode, string> = {
  invalidBet: 'That bet is not allowed.',
  insufficientBalance: 'Not enough credits for this bet.',
  roundAlreadyActive: 'A round is already in progress.',
  noActiveRound: 'There is no active round.',
  roundNotActive: 'This round has already ended.',
  checkpointMismatch: 'The game moved on. Your view has been refreshed.',
  cashOutNotAvailable: 'Cash out unlocks after the first bridge.',
  unknownPath: 'Unknown path.',
  invalidClientSeed: 'Client seed: use 1–64 letters, digits, - or _.',
}

export function gameReducer(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'connection':
      return { ...state, connection: event.status }

    case 'snapshot':
      if (state.crossing) return { ...state, heldSnapshot: event.snapshot }
      return { ...state, snapshot: event.snapshot, betCents: clampBet(state.betCents, event.snapshot.limits) }

    case 'actionStarted':
      return {
        ...state,
        busy: true,
        notice: null,
        crossing: event.action === 'choose' ? { path: event.path, fromCheckpoint: event.fromCheckpoint, result: 'pending' } : null,
      }

    case 'actionCompleted': {
      const { response } = event
      const notice = response.error ? ERROR_MESSAGES[response.error.code] ?? response.error.message : null
      if (state.crossing && response.accepted && response.passage) {
        return {
          ...state,
          busy: false,
          notice,
          heldSnapshot: response.snapshot,
          crossing: { ...state.crossing, result: response.passage.success ? 'success' : 'fail' },
        }
      }
      return { ...state, busy: false, notice, crossing: null, heldSnapshot: null, snapshot: response.snapshot }
    }

    case 'actionFailed':
      return {
        ...state,
        busy: false,
        crossing: null,
        snapshot: state.heldSnapshot ?? state.snapshot,
        heldSnapshot: null,
        notice: event.message,
      }

    case 'crossingFinished':
      return { ...state, crossing: null, snapshot: state.heldSnapshot ?? state.snapshot, heldSnapshot: null }

    case 'betChanged':
      return { ...state, betCents: state.snapshot ? clampBet(event.betCents, state.snapshot.limits) : event.betCents }

    case 'noticeDismissed':
      return { ...state, notice: null }
  }
}

const BET_LADDER_CREDITS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1_000]

export function clampBet(betCents: number, limits: GameLimits): number {
  const step = limits.betIncrementCents
  const rounded = Math.round(betCents / step) * step
  return Math.min(Math.max(rounded, limits.minBetCents), limits.maxBetCents)
}

export function nextBet(betCents: number, direction: 1 | -1, limits: GameLimits): number {
  const ladder = BET_LADDER_CREDITS.map((credits) => credits * 100).filter(
    (cents) => cents >= limits.minBetCents && cents <= limits.maxBetCents && cents % limits.betIncrementCents === 0,
  )
  const candidate = direction > 0 ? ladder.find((cents) => cents > betCents) : [...ladder].reverse().find((cents) => cents < betCents)
  return clampBet(candidate ?? betCents, limits)
}

export type RoundOutcome = 'won' | 'lost' | 'voided'

export function roundOutcome(status: RoundStatus): RoundOutcome {
  return status === 'cashedOut' ? 'won' : status === 'voided' ? 'voided' : 'lost'
}

export interface RoundResult {
  outcome: RoundOutcome
  reason: RoundEndReason | null
  multiplierHundredths: number
  payoutCents: number
  betCents: number
}

export interface GameView {
  ready: boolean
  connection: ConnectionStatus
  balanceCents: number
  betCents: number
  limits: GameLimits | null
  round: RoundView | null
  isActive: boolean
  checkpoint: number
  maxCheckpoints: number
  multiplierHundredths: number
  potentialPayoutCents: number
  pathOptions: PathOption[]
  region: Region
  crossing: Crossing | null
  result: RoundResult | null
  history: RoundHistoryEntry[]
  fairness: Fairness | null
  canStart: boolean
  canChoose: boolean
  canCashOut: boolean
  canDecreaseBet: boolean
  canIncreaseBet: boolean
  notice: string | null
}

export function selectView(state: GameState): GameView {
  const snapshot = state.snapshot
  const round = snapshot?.round ?? null
  const limits = snapshot?.limits ?? null
  const isActive = round?.status === 'active'
  const idle = state.connection === 'connected' && !state.busy && !state.crossing
  const maxCheckpoints = round?.maxCheckpoints ?? limits?.maxCheckpoints ?? 10
  const checkpoint = round?.checkpoint ?? 0
  const balanceCents = snapshot?.balanceCents ?? 0

  return {
    ready: snapshot !== null,
    connection: state.connection,
    balanceCents,
    betCents: state.betCents,
    limits,
    round,
    isActive,
    checkpoint,
    maxCheckpoints,
    multiplierHundredths: round?.multiplierHundredths ?? 100,
    potentialPayoutCents: isActive ? round.potentialPayoutCents : state.betCents,
    pathOptions: isActive ? round.pathOptions : [],
    region: regionFor(checkpoint, maxCheckpoints),
    crossing: state.crossing,
    result:
      round && !isActive
        ? {
            outcome: roundOutcome(round.status),
            reason: round.endReason,
            multiplierHundredths: round.multiplierHundredths,
            payoutCents: round.payoutCents,
            betCents: round.betCents,
          }
        : null,
    history: snapshot?.history ?? [],
    fairness: snapshot?.fairness ?? null,
    canStart: idle && !isActive && snapshot !== null && state.betCents <= balanceCents,
    canChoose: idle && isActive,
    canCashOut: idle && isActive && round.canCashOut,
    canDecreaseBet: !isActive && limits !== null && state.betCents > limits.minBetCents,
    canIncreaseBet: !isActive && limits !== null && state.betCents < limits.maxBetCents,
    notice: state.notice,
  }
}
