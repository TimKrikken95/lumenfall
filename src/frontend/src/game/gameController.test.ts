import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionResponse, CashOutRequest, ChoosePathRequest, GameSnapshot, SetClientSeedRequest, StartRoundRequest } from '../api/contracts'
import type { GameClient, GameClientEvents } from '../api/gameClient'
import { GameController } from './gameController'
import { accepted, round, snapshot } from './testData'

class FakeClient implements GameClient {
  events!: GameClientEvents
  initial: GameSnapshot = snapshot()
  startRound = vi.fn<(request: StartRoundRequest) => Promise<ActionResponse>>()
  choosePath = vi.fn<(request: ChoosePathRequest) => Promise<ActionResponse>>()
  cashOut = vi.fn<(request: CashOutRequest) => Promise<ActionResponse>>()
  setClientSeed = vi.fn<(request: SetClientSeedRequest) => Promise<ActionResponse>>()
  getSnapshot = vi.fn(async () => this.initial)

  async connect(events: GameClientEvents): Promise<void> {
    this.events = events
    events.onStatus('connected')
    events.onSnapshot(this.initial)
  }
}

const timing = { approachMs: 500, resolveMs: 400 }

describe('GameController', () => {
  let client: FakeClient
  let controller: GameController

  beforeEach(async () => {
    vi.useFakeTimers()
    client = new FakeClient()
    controller = new GameController(client, timing, () => 'action-id')
    await controller.connect()
  })

  afterEach(() => {
    controller.dispose()
    vi.useRealTimers()
  })

  it('sends the selected bet with a fresh action id', async () => {
    client.startRound.mockResolvedValue(accepted(snapshot({ balanceCents: 99_000, round: round() })))
    controller.changeBet(1)

    await controller.startRound()

    expect(client.startRound).toHaveBeenCalledWith({ actionId: 'action-id', betCents: 2_000 })
    expect(controller.getView().isActive).toBe(true)
  })

  it('sends the confirmed round id and checkpoint, and reveals the result only after the animation', async () => {
    client.events.onSnapshot(snapshot({ round: round() }))
    const advanced = snapshot({ round: round({ checkpoint: 1, multiplierHundredths: 135, canCashOut: true }) })
    client.choosePath.mockResolvedValue(
      accepted(advanced, { fromCheckpoint: 0, path: 'balanced', success: true, multiplierHundredths: 135 }),
    )

    await controller.choosePath('balanced')

    expect(client.choosePath).toHaveBeenCalledWith({ actionId: 'action-id', roundId: 'round-1', checkpoint: 0, path: 'balanced' })
    expect(controller.getView().crossing?.result).toBe('success')
    expect(controller.getView().multiplierHundredths).toBe(100)

    vi.advanceTimersByTime(timing.approachMs + timing.resolveMs)

    expect(controller.getView().crossing).toBeNull()
    expect(controller.getView().multiplierHundredths).toBe(135)
  })

  it('ignores a second choice while a crossing is in progress', async () => {
    client.events.onSnapshot(snapshot({ round: round() }))
    client.choosePath.mockReturnValue(new Promise(() => undefined))

    void controller.choosePath('safe')
    await controller.choosePath('risky')

    expect(client.choosePath).toHaveBeenCalledTimes(1)
  })

  it('does not offer cash-out before the first passage', async () => {
    client.events.onSnapshot(snapshot({ round: round() }))

    await controller.cashOut()

    expect(client.cashOut).not.toHaveBeenCalled()
  })

  it('recovers from a transport failure by reloading the server snapshot', async () => {
    client.events.onSnapshot(snapshot({ round: round({ checkpoint: 1, canCashOut: true }) }))
    client.cashOut.mockRejectedValue(new Error('socket closed'))
    client.initial = snapshot({ balanceCents: 101_100, round: round({ status: 'cashedOut', endReason: 'playerCashOut' }) })

    await controller.cashOut()
    await vi.runAllTimersAsync()

    expect(controller.getView().notice).toMatch(/Connection problem/)
    expect(controller.getView().balanceCents).toBe(101_100)
  })
})
