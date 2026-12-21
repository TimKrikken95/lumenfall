import type { GameView } from '../game/gameState'
import { winTier } from '../game/effects'
import { formatCredits, formatMultiplier } from '../game/format'

const TIER_LABELS = { great: 'Great win', epic: 'Epic win' } as const

export function ResultBanner({ view }: { view: GameView }) {
  const { result } = view
  if (!result || view.crossing) return null
  const tier = result.outcome === 'won' ? winTier(result.multiplierHundredths) : 'normal'

  return (
    <div className={`result-banner result-banner--${result.outcome} result-banner--tier-${tier}`} role="status" data-testid="result">
      {tier !== 'normal' && <span className="result-tier">{TIER_LABELS[tier]}</span>}
      <span className="result-title">{titleFor(result)}</span>
      {result.outcome === 'won' ? (
        <span className="result-amount">
          {formatMultiplier(result.multiplierHundredths)} · +{formatCredits(result.payoutCents)}
        </span>
      ) : result.outcome === 'voided' ? (
        <span className="result-amount">Bet refunded · {formatCredits(result.payoutCents)}</span>
      ) : (
        <span className="result-amount">−{formatCredits(result.betCents)}</span>
      )}
    </div>
  )
}

function titleFor(result: NonNullable<GameView['result']>): string {
  switch (result.reason) {
    case 'pathFailed':
      return 'The bridge collapsed'
    case 'finalCheckpoint':
      return 'Heart Star reached!'
    case 'maxMultiplier':
      return 'Maximum win!'
    case 'autoCashOut':
      return 'Round expired · auto cash-out'
    case 'voided':
      return 'Round expired'
    default:
      return 'Cashed out!'
  }
}
