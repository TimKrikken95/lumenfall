// Mirrors Lumenfall.Server/Contracts/GameContracts.cs. Money in integer cents, multipliers in hundredths.

export type PathId = 'safe' | 'balanced' | 'risky'
export type RiskLevel = 'low' | 'medium' | 'high'
export type RoundStatus = 'active' | 'lost' | 'cashedOut' | 'voided'
export type RoundEndReason =
  | 'pathFailed'
  | 'playerCashOut'
  | 'finalCheckpoint'
  | 'maxMultiplier'
  | 'autoCashOut'
  | 'voided'

export type GameErrorCode =
  | 'invalidBet'
  | 'insufficientBalance'
  | 'roundAlreadyActive'
  | 'noActiveRound'
  | 'roundNotActive'
  | 'checkpointMismatch'
  | 'cashOutNotAvailable'
  | 'unknownPath'

export interface PathOption {
  path: PathId
  risk: RiskLevel
  multiplierOnSuccessHundredths: number
  successProbability: number
}

export interface PassageResult {
  fromCheckpoint: number
  path: PathId
  success: boolean
  multiplierHundredths: number
}

export interface RoundView {
  roundId: string
  roundNumber: number
  betCents: number
  checkpoint: number
  maxCheckpoints: number
  multiplierHundredths: number
  potentialPayoutCents: number
  status: RoundStatus
  endReason: RoundEndReason | null
  canCashOut: boolean
  payoutCents: number
  pathOptions: PathOption[]
  steps: PassageResult[]
}

export interface RoundHistoryEntry {
  roundNumber: number
  betCents: number
  multiplierHundredths: number
  payoutCents: number
  status: RoundStatus
  endReason: RoundEndReason | null
  endedAt: string
}

export interface GameLimits {
  minBetCents: number
  maxBetCents: number
  betIncrementCents: number
  maxCheckpoints: number
  maxMultiplierHundredths: number
  targetRtpBps: number
}

export interface GameSnapshot {
  balanceCents: number
  round: RoundView | null
  history: RoundHistoryEntry[]
  limits: GameLimits
}

export interface GameError {
  code: GameErrorCode
  message: string
}

export interface ActionResponse {
  accepted: boolean
  error: GameError | null
  passage: PassageResult | null
  snapshot: GameSnapshot
}

export interface StartRoundRequest {
  actionId: string
  betCents: number
}

export interface ChoosePathRequest {
  actionId: string
  roundId: string
  checkpoint: number
  path: PathId
}

export interface CashOutRequest {
  actionId: string
  roundId: string
  checkpoint: number
}
