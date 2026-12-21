import { describe, expect, it } from 'vitest'
import { formatCredits, formatMultiplier, formatProbability } from './format'
import { regionFor, REGIONS } from './regions'
import { bridgeEndpoints, LANDSCAPE, layoutFor, pointOnBridge, PORTRAIT } from './sceneLayout'

describe('regions', () => {
  it('progresses through every region as the Lumen advances', () => {
    const visited = Array.from({ length: 11 }, (_, checkpoint) => regionFor(checkpoint, 10).id)
    expect(new Set(visited)).toEqual(new Set(REGIONS.map((region) => region.id)))
    expect(visited[0]).toBe('crystal-valley')
    expect(visited[10]).toBe('heart-star')
  })

  it('scales with the configured number of checkpoints', () => {
    expect(regionFor(3, 5).id).toBe('violet-storm')
  })
})

describe('format', () => {
  it('formats cents, multipliers and probabilities', () => {
    expect(formatCredits(123_456)).toBe('1,234.56')
    expect(formatMultiplier(135)).toBe('1.35x')
    expect(formatProbability(97 / 135)).toBe('71.9%')
  })
})

describe('scene layout', () => {
  it('uses the portrait layout on tall screens', () => {
    expect(layoutFor(390, 600)).toBe(PORTRAIT)
    expect(layoutFor(1280, 600)).toBe(LANDSCAPE)
  })

  it('bridges start at the Lumen and end above the destination island', () => {
    for (const layout of [LANDSCAPE, PORTRAIT]) {
      const { start, end } = bridgeEndpoints(layout, 'risky')
      expect(pointOnBridge(layout, 'risky', 0)).toEqual(start)
      expect(pointOnBridge(layout, 'risky', 1)).toEqual(end)
      expect(end.x).toBeCloseTo(layout.destinations.risky.x)
    }
  })
})
