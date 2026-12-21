import { useEffect, useRef, useState } from 'react'
import type { Fairness, GameLimits, RoundView } from '../api/contracts'
import { randomClientSeed, verifyRound, type Verification } from '../game/fairness'
import type { GameView } from '../game/gameState'
import { formatMultiplier } from '../game/format'

const CLIENT_SEED_PATTERN = '[A-Za-z0-9_\\-]{1,64}'

interface Props {
  view: GameView
  open: boolean
  onClose: () => void
  onSetClientSeed: (seed: string) => Promise<boolean>
}

export function FairnessPanel({ view, open, onClose, onSetClientSeed }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const lastEnded = useLastEndedRound(view.round)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  return (
    <dialog ref={dialog} className="fairness" aria-labelledby="fairness-title" data-testid="fairness-panel" onClose={onClose}>
      <header className="fairness-header">
        <h2 id="fairness-title">Provably fair</h2>
        <button type="button" className="fairness-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <p className="fairness-intro">
        Every passage is decided by HMAC-SHA256 of the server seed and your client seed. The server commits to its seed before the round
        and reveals it afterwards, so you can recompute every outcome yourself.
      </p>

      {view.fairness && <NextRound key={view.fairness.clientSeed} fairness={view.fairness} onSave={onSetClientSeed} disabled={view.connection !== 'connected'} />}

      <section className="fairness-section">
        <h3>Last round</h3>
        {lastEnded && view.limits ? <LastRound round={lastEnded} limits={view.limits} /> : <p className="fairness-muted">Finish a round to verify it here.</p>}
      </section>
    </dialog>
  )
}

/** Keeps the most recently ended round available while the next one is already being played. */
function useLastEndedRound(round: RoundView | null): RoundView | null {
  const [lastEnded, setLastEnded] = useState<RoundView | null>(null)
  if (round && round.status !== 'active' && round !== lastEnded) setLastEnded(round)
  return lastEnded
}

function NextRound({ fairness, onSave, disabled }: { fairness: Fairness; onSave: (seed: string) => Promise<boolean>; disabled: boolean }) {
  const [draft, setDraft] = useState(fairness.clientSeed)
  const [saving, setSaving] = useState(false)
  const changed = draft !== fairness.clientSeed

  return (
    <section className="fairness-section">
      <h3>Next round</h3>
      <Field label="Server seed hash (commitment)" value={fairness.nextServerSeedHash} testId="next-server-seed-hash" />
      <form
        className="seed-form"
        onSubmit={(event) => {
          event.preventDefault()
          setSaving(true)
          void onSave(draft).finally(() => setSaving(false))
        }}
      >
        <label htmlFor="client-seed">Client seed</label>
        <div className="seed-row">
          <input
            id="client-seed"
            data-testid="client-seed"
            value={draft}
            maxLength={64}
            pattern={CLIENT_SEED_PATTERN}
            required
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="button" className="seed-button" onClick={() => setDraft(randomClientSeed())}>
            Randomize
          </button>
          <button type="submit" className="seed-button seed-button--primary" data-testid="client-seed-save" disabled={!changed || saving || disabled}>
            Save
          </button>
        </div>
        <small className="fairness-muted">Applies from the next round you start.</small>
      </form>
    </section>
  )
}

function LastRound({ round, limits }: { round: RoundView; limits: GameLimits }) {
  const [verification, setVerification] = useState<{ round: RoundView; result: Verification | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    void verifyRound(round, limits).then((result) => {
      if (!cancelled) setVerification({ round, result })
    })
    return () => {
      cancelled = true
    }
  }, [round, limits])

  const seeds = round.seeds
  if (!seeds?.serverSeed) return <p className="fairness-muted">Round #{round.roundNumber} was played before provably fair outcomes and cannot be verified.</p>
  const result = verification?.round === round ? verification.result : null

  return (
    <>
      <p className="fairness-round">
        Round #{round.roundNumber}
        <span className={`fairness-badge ${result ? (result.verified ? 'fairness-badge--ok' : 'fairness-badge--bad') : ''}`} data-testid="fairness-verdict">
          {result ? (result.verified ? 'Verified' : 'Mismatch') : 'Verifying…'}
        </span>
      </p>
      <Field label="Server seed hash" value={seeds.serverSeedHash} ok={result?.hashMatches} testId="round-server-seed-hash" />
      <Field label="Revealed server seed" value={seeds.serverSeed} testId="round-server-seed" />
      <Field label="Client seed" value={seeds.clientSeed} />
      {result && result.steps.length > 0 && (
        <table className="fairness-steps">
          <thead>
            <tr>
              <th scope="col">Bridge</th>
              <th scope="col">Path</th>
              <th scope="col">Draw</th>
              <th scope="col">Needed</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {result.steps.map((step, index) => (
              <tr key={step.checkpoint} className={step.ok ? undefined : 'fairness-step--bad'}>
                <td>{step.checkpoint + 1}</td>
                <td>{step.path}</td>
                <td>
                  {step.draw.toString()} / {step.denominator}
                </td>
                <td>&lt; {step.numerator}</td>
                <td>
                  {step.ok ? '✓' : '✗'} {step.recordedSuccess ? formatMultiplier(round.steps[index].multiplierHundredths) : 'fell'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

function Field({ label, value, ok, testId }: { label: string; value: string; ok?: boolean; testId?: string }) {
  return (
    <div className="fairness-field">
      <span className="fairness-label">
        {label}
        {ok !== undefined && <span className={ok ? 'fairness-ok' : 'fairness-bad'}>{ok ? ' ✓ matches' : ' ✗ does not match'}</span>}
      </span>
      <code data-testid={testId}>{value}</code>
    </div>
  )
}
