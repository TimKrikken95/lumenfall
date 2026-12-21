import { describe, expect, it } from 'vitest'
import { clampBet, gameReducer, initialState, nextBet, selectView, type GameState } from './gameState'
import { accepted, limits, round, snapshot } from './testData'

const connected: GameState = { ...initialState, connection: 'connected', snapshot: snapshot() }

describe('gameReducer', () => {
  it('holds back server snapshots until the crossing animation has finished', () => {
    const active = { ...connected, snapshot: snapshot({ round: round() }) }
    const crossing = gameReducer(active, { type: 'actionStarted', action: 'choose', path: 'risky', fromCheckpoint: 0 })
    const advanced = snapshot({ round: round({ checkpoint: 1, multiplierHundredths: 200, canCashOut: true }) })

    const resolved = gameReducer(crossing, {
      type: 'actionCompleted',
      response: accepted(advanced, { fromCheckpoint: 0, path: 'risky', success: true, multiplierHundredths: 200 }),
    })

    expect(resolved.crossing?.result).toBe('success')
    expect(selectView(resolved).multiplierHundredths).toBe(100)
    expect(selectView(resolved).canCashOut).toBe(false)

    const finished = gameReducer(resolved, { type: 'crossingFinished' })
    expect(finished.crossing).toBeNull()
    expect(selectView(finished).multiplierHundredths).toBe(200)
    expect(selectView(finished).canCashOut).toBe(true)
  })

  it('marks a failed passage so the bridge can collapse before the loss is shown', () => {
    const active = { ...connected, snapshot: snapshot({ round: round() }) }
    const crossing = gameReducer(active, { type: 'actionStarted', action: 'choose', path: 'safe', fromCheckpoint: 0 })
    const lost = snapshot({ balanceCents: 99_000, round: round({ status: 'lost', endReason: 'pathFailed' }) })

    const resolved = gameReducer(crossing, {
      type: 'actionCompleted',
      response: accepted(lost, { fromCheckpoint: 0, path: 'safe', success: false, multiplierHundredths: 100 }),
    })

    expect(resolved.crossing?.result).toBe('fail')
    expect(selectView(resolved).result).toBeNull()
    expect(selectView(gameReducer(resolved, { type: 'crossingFinished' })).result?.outcome).toBe('lost')
  })

  it('shows a voided round as neither a win nor a loss', () => {
    const voided = { ...connected, snapshot: snapshot({ round: round({ status: 'voided', endReason: 'voided', payoutCents: 1_000 }) }) }

    expect(selectView(voided).result?.outcome).toBe('voided')
    expect(selectView(voided).canStart).toBe(true)
  })

  it('shows a rejected action as a notice and adopts the server snapshot', () => {
    const active = { ...connected, snapshot: snapshot({ round: round() }) }
    const crossing = gameReducer(active, { type: 'actionStarted', action: 'choose', path: 'safe', fromCheckpoint: 0 })
    const server = snapshot({ round: round({ checkpoint: 1 }) })

    const rejected = gameReducer(crossing, {
      type: 'actionCompleted',
      response: { accepted: false, error: { code: 'checkpointMismatch', message: 'x' }, passage: null, snapshot: server },
    })

    expect(rejected.crossing).toBeNull()
    expect(rejected.snapshot).toBe(server)
    expect(rejected.notice).toMatch(/refreshed/)
  })

  it('disables every action while a request is in flight', () => {
    const active = { ...connected, snapshot: snapshot({ round: round({ checkpoint: 1, canCashOut: true }) }) }
    const busy = gameReducer(active, { type: 'actionStarted', action: 'cashOut' })

    const view = selectView(busy)
    expect(view.canCashOut).toBe(false)
    expect(view.canChoose).toBe(false)
    expect(view.canStart).toBe(false)
  })

  it('cannot start a round with a bet above the balance', () => {
    const poor = { ...connected, betCents: 5_000, snapshot: snapshot({ balanceCents: 1_000 }) }
    expect(selectView(poor).canStart).toBe(false)
  })
})

describe('bets', () => {
  it('clamps to limits and whole credits', () => {
    expect(clampBet(50, limits)).toBe(100)
    expect(clampBet(1_249, limits)).toBe(1_200)
    expect(clampBet(10_000_000, limits)).toBe(100_000)
  })

  it('steps along the bet ladder within limits', () => {
    expect(nextBet(1_000, 1, limits)).toBe(2_000)
    expect(nextBet(1_000, -1, limits)).toBe(500)
    expect(nextBet(100, -1, limits)).toBe(100)
    expect(nextBet(100_000, 1, limits)).toBe(100_000)
    expect(nextBet(1_200, 1, limits)).toBe(2_000)
  })
})
