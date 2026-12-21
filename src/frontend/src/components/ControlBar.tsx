import { roundOutcome, type GameView } from '../game/gameState'
import { formatCredits, formatMultiplier } from '../game/format'

interface ControlBarProps {
  view: GameView
  onStart(): void
  onCashOut(): void
  onBet(direction: 1 | -1): void
}

export function ControlBar({ view, onStart, onCashOut, onBet }: ControlBarProps) {
  return (
    <footer className="controls">
      <div className="balance">
        <span className="label">Balance</span>
        <strong data-testid="balance">{formatCredits(view.balanceCents)}</strong>
      </div>

      <div className="bet">
        <span className="label">Bet</span>
        <div className="bet-stepper">
          <button type="button" aria-label="Decrease bet" disabled={!view.canDecreaseBet} onClick={() => onBet(-1)}>
            −
          </button>
          <strong data-testid="bet">{formatCredits(view.betCents)}</strong>
          <button type="button" aria-label="Increase bet" disabled={!view.canIncreaseBet} onClick={() => onBet(1)}>
            +
          </button>
        </div>
      </div>

      <MainAction view={view} onStart={onStart} onCashOut={onCashOut} />

      <ol className="history" aria-label="Recent rounds">
        {view.history.slice(0, 8).map((entry) => {
          const outcome = roundOutcome(entry.status)
          return (
            <li
              key={entry.roundNumber}
              className={`history-chip history-chip--${outcome}`}
              title={`Round #${entry.roundNumber}: ${outcome === 'won' ? `won ${formatCredits(entry.payoutCents)}` : outcome === 'voided' ? 'expired, bet refunded' : 'lost'}`}
            >
              {outcome === 'won' ? formatMultiplier(entry.multiplierHundredths) : outcome === 'voided' ? '↺' : '✕'}
            </li>
          )
        })}
      </ol>
    </footer>
  )
}

function MainAction({ view, onStart, onCashOut }: Omit<ControlBarProps, 'onBet'>) {
  if (view.isActive) {
    const locked = !view.round?.canCashOut
    return (
      <button type="button" className="main-action main-action--cashout" disabled={!view.canCashOut} onClick={onCashOut} data-testid="cash-out">
        <span className="main-action-title">Cash out</span>
        <span className="main-action-sub">{locked ? 'after the first bridge' : formatCredits(view.potentialPayoutCents)}</span>
      </button>
    )
  }

  const insufficient = view.ready && view.betCents > view.balanceCents
  return (
    <button type="button" className="main-action main-action--play" disabled={!view.canStart} onClick={onStart} data-testid="play">
      <span className="main-action-title">Play</span>
      <span className="main-action-sub">{insufficient ? 'not enough credits' : `bet ${formatCredits(view.betCents)}`}</span>
    </button>
  )
}
