import type { PathId, RiskLevel } from '../api/contracts'
import type { GameView } from '../game/gameState'
import { formatMultiplier, formatProbability } from '../game/format'

const PATH_NAMES: Record<PathId, string> = { safe: 'Safe', balanced: 'Balanced', risky: 'Risky' }
const RISK_NAMES: Record<RiskLevel, string> = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' }

interface PathChoicesProps {
  view: GameView
  onChoose(path: PathId): void
}

export function PathChoices({ view, onChoose }: PathChoicesProps) {
  if (!view.isActive) {
    return (
      <div className="path-choices path-choices--hint">
        {view.ready ? 'Set your bet and press Play to send the Lumen across.' : 'Waking the Lumen…'}
      </div>
    )
  }

  return (
    <div className="path-choices" role="group" aria-label="Choose a light bridge">
      {view.pathOptions.map((option, index) => {
        const chosen = view.crossing?.path === option.path
        return (
          <button
            key={option.path}
            type="button"
            className={`path-card path-card--${option.path}${chosen ? ' path-card--chosen' : ''}`}
            disabled={!view.canChoose}
            onClick={() => onChoose(option.path)}
            data-testid={`path-${option.path}`}
            aria-keyshortcuts={String(index + 1)}
          >
            <span className="path-name">
              {PATH_NAMES[option.path]} <kbd>{index + 1}</kbd>
            </span>
            <span className="path-multiplier">{formatMultiplier(option.multiplierOnSuccessHundredths)}</span>
            <span className="path-meta">
              {RISK_NAMES[option.risk]} · {formatProbability(option.successProbability)} chance
            </span>
          </button>
        )
      })}
    </div>
  )
}
