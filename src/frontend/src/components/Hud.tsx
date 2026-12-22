import { useSyncExternalStore } from 'react'
import { useSound } from '../audio/gameSounds'
import type { GameView } from '../game/gameState'
import { formatCredits, formatMultiplier } from '../game/format'
import { useReducedMotion } from './useReducedMotion'
import { useTweenedNumber } from './useTweenedNumber'

export function Hud({ view, onFairness }: { view: GameView; onFairness: () => void }) {
  const crossingOut = view.crossing !== null
  const animate = !useReducedMotion()
  const multiplier = useTweenedNumber(view.multiplierHundredths, 650, animate)
  const potential = useTweenedNumber(view.potentialPayoutCents, 650, animate)
  return (
    <header className="hud">
      <div className="hud-progress">
        <span className="hud-region" data-testid="region">{view.region.name}</span>
        <ol className="checkpoints" aria-label={`Bridge ${view.checkpoint} of ${view.maxCheckpoints}`}>
          {Array.from({ length: view.maxCheckpoints }, (_, index) => (
            <li
              key={index}
              className={
                index < view.checkpoint ? 'checkpoint checkpoint--done' : index === view.checkpoint && view.isActive ? 'checkpoint checkpoint--next' : 'checkpoint'
              }
            />
          ))}
        </ol>
      </div>

      <div className="hud-multiplier">
        <span className="sr-only" aria-live="polite">
          {`Multiplier ${formatMultiplier(view.multiplierHundredths)}`}
          {view.isActive && `, potential payout ${formatCredits(view.potentialPayoutCents)}`}
        </span>
        <span key={view.multiplierHundredths} className="multiplier" data-testid="multiplier" aria-hidden="true">
          {formatMultiplier(multiplier)}
        </span>
        <span className="potential" aria-hidden={view.isActive}>
          {view.isActive ? (
            <>
              {view.round?.canCashOut ? 'Cash out now' : 'Win'}{' '}
              <strong data-testid="potential-payout">{formatCredits(potential)}</strong>
              {crossingOut && <span className="crossing-hint"> · crossing…</span>}
            </>
          ) : (
            <>Up to {formatMultiplier(view.limits?.maxMultiplierHundredths ?? 100_000)}</>
          )}
        </span>
      </div>

      <div className="hud-status">
        <button type="button" className="mute-button" data-testid="fairness-open" aria-label="Provably fair" title="Provably fair" onClick={onFairness}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <MuteButton />
        {view.round && <span className="round-number">Round #{view.round.roundNumber}</span>}
        <span className={`connection connection--${view.connection}`} title={view.connection}>
          {view.connection === 'connected' ? (import.meta.env.VITE_DEMO === 'true' ? 'Demo' : 'Live') : view.connection}
        </span>
      </div>
    </header>
  )
}

function MuteButton() {
  const sound = useSound()
  const muted = useSyncExternalStore(sound.subscribe, sound.getMuted)
  return (
    <button
      type="button"
      className="mute-button"
      data-testid="mute"
      aria-pressed={muted}
      aria-label={muted ? 'Unmute sound (M)' : 'Mute sound (M)'}
      title={muted ? 'Unmute (M)' : 'Mute (M)'}
      onClick={() => {
        sound.unlock()
        sound.toggleMuted()
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {muted ? (
          <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        )}
      </svg>
    </button>
  )
}
