import { describe, expect, it } from 'vitest'
import { draw, nextMultiplier, sha256Hex, successProbability, verifyRound } from './fairness'
import { limits, round } from './testData'

// Same vectors as ProvablyFairTests.cs, so both implementations are pinned to one specification.
const serverSeed = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
const clientSeed = 'player-seed'
const serverSeedHash = '6c86c6aac5fb24bcf5d9939cb7d7d5645ce39418f449e03b262dd4fa14b4b92b'

describe('provably fair verifier', () => {
  it('hashes the server seed like the server does', async () => {
    expect(await sha256Hex(serverSeed)).toBe(serverSeedHash)
  })

  it.each([
    [0, 2176n],
    [1, 6262n],
    [2, 8643n],
    [7, 5055n],
  ])('draws checkpoint %i like the server does', async (checkpoint, expected) => {
    expect(await draw(serverSeed, clientSeed, checkpoint, 11_000n)).toBe(expected)
  })

  it.each([
    [0, 3692592164345907320n],
    [3, 3113258013331539851n],
    [10, 5392604063303618798n],
  ])('applies rejection sampling at checkpoint %i', async (checkpoint, expected) => {
    expect(await draw(serverSeed, clientSeed, checkpoint, 3n * 2n ** 61n)).toBe(expected)
  })

  it('mirrors the progression rules', () => {
    expect(nextMultiplier(100, 11_000, 100_000)).toBe(110)
    expect(nextMultiplier(100, 10_050, 100_000)).toBe(101)
    expect(nextMultiplier(90_000, 20_000, 100_000)).toBe(100_000)
    expect(successProbability(0, 100, 110, 9_700)).toEqual({ numerator: 9_700, denominator: 11_000 })
    expect(successProbability(1, 110, 121, 9_700)).toEqual({ numerator: 11_000, denominator: 12_100 })
  })

  // Checkpoint 0 on the safe path: draw 2176 < 9700 out of 11000, so the passage succeeds at 1.10x.
  const ended = (success: boolean, hash = serverSeedHash) =>
    round({
      status: success ? 'cashedOut' : 'lost',
      seeds: { serverSeedHash: hash, clientSeed, serverSeed },
      steps: [{ fromCheckpoint: 0, path: 'safe', success, multiplierHundredths: success ? 110 : 100 }],
    })

  it('verifies an honestly recorded round', async () => {
    const result = await verifyRound(ended(true), limits)
    expect(result).toMatchObject({ hashMatches: true, verified: true })
    expect(result?.steps[0]).toMatchObject({ draw: 2176n, numerator: 9_700, denominator: 11_000, expectedSuccess: true })
  })

  it('rejects a round whose recorded outcome differs from the draw', async () => {
    const result = await verifyRound(ended(false), limits)
    expect(result?.verified).toBe(false)
    expect(result?.steps[0].ok).toBe(false)
  })

  it('rejects a server seed that does not match the commitment', async () => {
    const result = await verifyRound(ended(true, '00'.repeat(32)), limits)
    expect(result).toMatchObject({ hashMatches: false, verified: false })
  })

  it('cannot verify while the server seed is still secret', async () => {
    expect(await verifyRound(round(), limits)).toBeNull()
  })
})
