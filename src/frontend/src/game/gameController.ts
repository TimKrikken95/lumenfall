import type { ActionResponse, PathId } from '../api/contracts'
import type { GameClient } from '../api/gameClient'
import { gameReducer, initialState, nextBet, selectView, type GameEvent, type GameState, type GameView } from './gameState'

export interface CrossingTiming {
  /** Minimum time the Lumen spends approaching the bridge midpoint while the server resolves the passage. */
  approachMs: number
  /** Time to finish the crossing (or the collapse) after the server result is known. */
  resolveMs: number
}

export const DEFAULT_TIMING: CrossingTiming = { approachMs: 750, resolveMs: 900 }
export const REDUCED_MOTION_TIMING: CrossingTiming = { approachMs: 150, resolveMs: 250 }

/**
 * Owns client-side game state outside React. It sends player intent to the server and
 * sequences animations after confirmed results; it never decides outcomes itself.
 */
export class GameController {
  private state: GameState = initialState
  private view: GameView = selectView(initialState)
  private readonly listeners = new Set<() => void>()
  private finishTimer: ReturnType<typeof setTimeout> | undefined

  private readonly client: GameClient
  readonly timing: CrossingTiming
  private readonly newActionId: () => string

  constructor(client: GameClient, timing: CrossingTiming = DEFAULT_TIMING, newActionId: () => string = () => crypto.randomUUID()) {
    this.client = client
    this.timing = timing
    this.newActionId = newActionId
  }

  getView = (): GameView => this.view

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async connect(): Promise<void> {
    try {
      await this.client.connect({
        onStatus: (status) => this.dispatch({ type: 'connection', status }),
        onSnapshot: (snapshot) => this.dispatch({ type: 'snapshot', snapshot }),
      })
    } catch {
      this.dispatch({ type: 'connection', status: 'disconnected' })
    }
  }

  async startRound(): Promise<void> {
    if (!this.view.canStart) return
    this.dispatch({ type: 'actionStarted', action: 'start' })
    await this.run(() => this.client.startRound({ actionId: this.newActionId(), betCents: this.state.betCents }))
  }

  async choosePath(path: PathId): Promise<void> {
    const round = this.view.round
    if (!this.view.canChoose || !round) return
    const startedAt = Date.now()
    this.dispatch({ type: 'actionStarted', action: 'choose', path, fromCheckpoint: round.checkpoint })

    const response = await this.run(() =>
      this.client.choosePath({ actionId: this.newActionId(), roundId: round.roundId, checkpoint: round.checkpoint, path }),
    )
    if (!this.state.crossing || this.state.crossing.result === 'pending' || !response) return

    const remainingApproach = Math.max(0, this.timing.approachMs - (Date.now() - startedAt))
    clearTimeout(this.finishTimer)
    this.finishTimer = setTimeout(() => this.dispatch({ type: 'crossingFinished' }), remainingApproach + this.timing.resolveMs)
  }

  async cashOut(): Promise<void> {
    const round = this.view.round
    if (!this.view.canCashOut || !round) return
    this.dispatch({ type: 'actionStarted', action: 'cashOut' })
    await this.run(() => this.client.cashOut({ actionId: this.newActionId(), roundId: round.roundId, checkpoint: round.checkpoint }))
  }

  /** Changes the client seed for future rounds. Resolves to whether the server accepted it. */
  async setClientSeed(clientSeed: string): Promise<boolean> {
    if (this.state.busy || this.state.crossing || this.state.connection !== 'connected') return false
    const response = await this.run(() => this.client.setClientSeed({ actionId: this.newActionId(), clientSeed }))
    return response?.accepted ?? false
  }

  changeBet(direction: 1 | -1): void {
    if (!this.view.limits || this.view.isActive) return
    this.dispatch({ type: 'betChanged', betCents: nextBet(this.state.betCents, direction, this.view.limits) })
  }

  dismissNotice(): void {
    this.dispatch({ type: 'noticeDismissed' })
  }

  dispose(): void {
    clearTimeout(this.finishTimer)
    this.listeners.clear()
  }

  private async run(action: () => Promise<ActionResponse>): Promise<ActionResponse | null> {
    try {
      const response = await action()
      this.dispatch({ type: 'actionCompleted', response })
      return response
    } catch {
      this.dispatch({ type: 'actionFailed', message: 'Connection problem. Your game state will be restored automatically.' })
      void this.client.getSnapshot().then(
        (snapshot) => this.dispatch({ type: 'snapshot', snapshot }),
        () => undefined,
      )
      return null
    }
  }

  private dispatch(event: GameEvent): void {
    this.state = gameReducer(this.state, event)
    this.view = selectView(this.state)
    for (const listener of this.listeners) listener()
  }
}
