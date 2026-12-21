import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import type {
  ActionResponse,
  CashOutRequest,
  ChoosePathRequest,
  GameSnapshot,
  SetClientSeedRequest,
  StartRoundRequest,
} from './contracts'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected'

export interface GameClientEvents {
  onStatus(status: ConnectionStatus): void
  onSnapshot(snapshot: GameSnapshot): void
}

/** Transport abstraction so the controller can be tested without SignalR. */
export interface GameClient {
  connect(events: GameClientEvents): Promise<void>
  getSnapshot(): Promise<GameSnapshot>
  startRound(request: StartRoundRequest): Promise<ActionResponse>
  choosePath(request: ChoosePathRequest): Promise<ActionResponse>
  cashOut(request: CashOutRequest): Promise<ActionResponse>
  setClientSeed(request: SetClientSeedRequest): Promise<ActionResponse>
}

const PLAYER_ID_KEY = 'lumenfall.playerId'

/** Prototype identity: a random id persisted per browser. Replaced by real authentication later. */
export function getOrCreatePlayerId(storage: Storage = localStorage): string {
  const existing = storage.getItem(PLAYER_ID_KEY)
  if (existing) return existing
  const id = crypto.randomUUID()
  storage.setItem(PLAYER_ID_KEY, id)
  return id
}

export class SignalRGameClient implements GameClient {
  private readonly connection: HubConnection
  private connecting: Promise<void> | null = null

  constructor(playerId: string, hubUrl = '/hubs/game') {
    this.connection = new HubConnectionBuilder()
      .withUrl(`${hubUrl}?playerId=${encodeURIComponent(playerId)}`)
      .withAutomaticReconnect([0, 1000, 2000, 5000, 10000])
      .configureLogging(LogLevel.Warning)
      .build()
  }

  /** Idempotent: React StrictMode runs effects twice in development. */
  connect(events: GameClientEvents): Promise<void> {
    this.connecting ??= this.start(events)
    return this.connecting
  }

  private async start(events: GameClientEvents): Promise<void> {
    this.connection.on('SnapshotUpdated', (snapshot: GameSnapshot) => events.onSnapshot(snapshot))
    this.connection.onreconnecting(() => events.onStatus('reconnecting'))
    this.connection.onreconnected(async () => {
      events.onStatus('connected')
      events.onSnapshot(await this.getSnapshot())
    })
    this.connection.onclose(() => events.onStatus('disconnected'))

    events.onStatus('connecting')
    await this.connection.start()
    events.onStatus('connected')
    events.onSnapshot(await this.getSnapshot())
  }

  getSnapshot(): Promise<GameSnapshot> {
    return this.connection.invoke<GameSnapshot>('GetSnapshot')
  }

  startRound(request: StartRoundRequest): Promise<ActionResponse> {
    return this.connection.invoke<ActionResponse>('StartRound', request)
  }

  choosePath(request: ChoosePathRequest): Promise<ActionResponse> {
    return this.connection.invoke<ActionResponse>('ChoosePath', request)
  }

  cashOut(request: CashOutRequest): Promise<ActionResponse> {
    return this.connection.invoke<ActionResponse>('CashOut', request)
  }

  setClientSeed(request: SetClientSeedRequest): Promise<ActionResponse> {
    return this.connection.invoke<ActionResponse>('SetClientSeed', request)
  }
}
