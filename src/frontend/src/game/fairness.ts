import type { GameLimits, PathId, RoundView } from '../api/contracts'

/**
 * Independent, client-side implementation of the provably fair algorithm (docs/fairness.md).
 * It only uses public data: the revealed seeds, the recorded path choices and the published rules.
 */

const encoder = new TextEncoder()
const UINT64_MAX = (1n << 64n) - 1n

const toHex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

/** Exactly uniform integer in [0, denominator) for one checkpoint, via HMAC-SHA256 and rejection sampling. */
export async function draw(serverSeed: string, clientSeed: string, checkpoint: number, denominator: bigint): Promise<bigint> {
  if (denominator <= 0n) throw new RangeError('denominator must be positive')
  const key = await crypto.subtle.importKey('raw', encoder.encode(serverSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const acceptMax = UINT64_MAX - (((UINT64_MAX % denominator) + 1n) % denominator)

  for (let attempt = 0; ; attempt++) {
    const mac = new DataView(await crypto.subtle.sign('HMAC', key, encoder.encode(`${clientSeed}:${checkpoint}:${attempt}`)))
    for (let offset = 0; offset < mac.byteLength; offset += 8) {
      const word = mac.getBigUint64(offset, false)
      if (word <= acceptMax) return word % denominator
    }
  }
}

/** Mirrors ProgressionMath.NextMultiplier on the server. */
export function nextMultiplier(currentHundredths: number, factorBps: number, maxHundredths: number): number {
  const next = Math.max(Math.floor((currentHundredths * factorBps) / 10_000), currentHundredths + 1)
  return Math.min(next, maxHundredths)
}

/** Mirrors ProgressionMath.SuccessProbability: the first passage carries the house edge. */
export function successProbability(checkpoint: number, currentHundredths: number, nextHundredths: number, targetRtpBps: number) {
  return { numerator: checkpoint === 0 ? targetRtpBps : currentHundredths * 100, denominator: nextHundredths * 100 }
}

export interface VerifiedStep {
  checkpoint: number
  path: PathId
  draw: bigint
  numerator: number
  denominator: number
  expectedSuccess: boolean
  recordedSuccess: boolean
  ok: boolean
}

export interface Verification {
  hashMatches: boolean
  steps: VerifiedStep[]
  verified: boolean
}

/** Re-derives every passage of an ended round and compares it with what the server recorded. */
export async function verifyRound(round: RoundView, limits: GameLimits): Promise<Verification | null> {
  const seeds = round.seeds
  if (!seeds?.serverSeed) return null

  const hashMatches = (await sha256Hex(seeds.serverSeed)) === seeds.serverSeedHash
  const steps: VerifiedStep[] = []
  let multiplier = 100

  for (const [checkpoint, step] of round.steps.entries()) {
    const rule = limits.paths.find((candidate) => candidate.path === step.path)
    if (!rule || step.fromCheckpoint !== checkpoint) {
      steps.push({ checkpoint, path: step.path, draw: -1n, numerator: 0, denominator: 0, expectedSuccess: false, recordedSuccess: step.success, ok: false })
      break
    }

    const next = nextMultiplier(multiplier, rule.multiplierFactorBps, limits.maxMultiplierHundredths)
    const { numerator, denominator } = successProbability(checkpoint, multiplier, next, limits.targetRtpBps)
    const value = await draw(seeds.serverSeed, seeds.clientSeed, checkpoint, BigInt(denominator))
    const expectedSuccess = value < BigInt(numerator)
    if (expectedSuccess) multiplier = next

    const ok = expectedSuccess === step.success && step.multiplierHundredths === multiplier
    steps.push({ checkpoint, path: step.path, draw: value, numerator, denominator, expectedSuccess, recordedSuccess: step.success, ok })
  }

  return { hashMatches, steps, verified: hashMatches && steps.every((step) => step.ok) }
}

export function randomClientSeed(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(8)).buffer)
}
