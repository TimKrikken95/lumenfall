import { describe, expect, it } from 'vitest'
import type { ActionResponse } from './contracts'
import { LocalGameClient } from './localGameClient'
import { verifyRound } from '../game/fairness'

async function connected() {
  const client = new LocalGameClient(0)
  await client.connect({ onStatus: () => {}, onSnapshot: () => {} })
  return client
}

let ids = 0
const id = () => `action-${++ids}`

async function playUntilEnd(client: LocalGameClient): Promise<ActionResponse> {
  let response = await client.startRound({ actionId: id(), betCents: 1_000 })
  while (response.snapshot.round?.status === 'active') {
    const round = response.snapshot.round
    response = round.checkpoint >= 3
      ? await client.cashOut({ actionId: id(), roundId: round.roundId, checkpoint: round.checkpoint })
      : await client.choosePath({ actionId: id(), roundId: round.roundId, checkpoint: round.checkpoint, path: 'balanced' })
  }
  return response
}

describe('LocalGameClient (static demo)', () => {
  it('plays rounds that the independent verifier accepts', async () => {
    const client = await connected()
    for (let i = 0; i < 20; i++) {
      const { snapshot } = await playUntilEnd(client)
      const round = snapshot.round!
      expect(round.seeds?.serverSeed).toMatch(/^[0-9a-f]{64}$/)
      expect((await verifyRound(round, snapshot.limits))?.verified).toBe(true)
    }
  })

  it('settles the balance and commits to the next server seed', async () => {
    const client = await connected()
    const before = await client.getSnapshot()
    const { snapshot } = await playUntilEnd(client)
    expect(snapshot.balanceCents).toBe(before.balanceCents - 1_000 + snapshot.round!.payoutCents)
    expect(snapshot.round!.seeds!.serverSeedHash).toBe(before.fairness.nextServerSeedHash)
    expect(snapshot.fairness.nextServerSeedHash).not.toBe(before.fairness.nextServerSeedHash)
  })

  it('applies the server rules and idempotency', async () => {
    const client = await connected()
    expect((await client.startRound({ actionId: id(), betCents: 150 })).error?.code).toBe('invalidBet')

    const start = { actionId: id(), betCents: 1_000 }
    const first = await client.startRound(start)
    const retry = await client.startRound(start)
    expect(retry).toBe(first)
    expect(retry.snapshot.balanceCents).toBe(99_000)

    const round = first.snapshot.round!
    expect((await client.cashOut({ actionId: id(), roundId: round.roundId, checkpoint: 0 })).error?.code).toBe('cashOutNotAvailable')
    expect((await client.choosePath({ actionId: id(), roundId: round.roundId, checkpoint: 2, path: 'safe' })).error?.code).toBe('checkpointMismatch')
    expect(round.seeds?.serverSeed).toBeNull()
  })
})
