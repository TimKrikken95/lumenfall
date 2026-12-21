import type { PathId } from '../api/contracts'
import { PATH_COLORS } from './pathColors'
import type { ParticleSystem } from './particles'
import type { Point } from './sceneLayout'

export type WinTier = 'normal' | 'great' | 'epic'

/** Celebration intensity for a confirmed win; purely cosmetic and based only on the final multiplier. */
export function winTier(multiplierHundredths: number): WinTier {
  if (multiplierHundredths >= 2_500) return 'epic'
  if (multiplierHundredths >= 500) return 'great'
  return 'normal'
}

const GOLD = ['#fff6cf', '#ffd46b', '#ffb627', '#ffe9a8'] as const

export function emitTrail(system: ParticleSystem, at: Point): void {
  system.burst(at.x, at.y, {
    count: 2,
    speed: [10, 50],
    life: [0.35, 0.7],
    size: [2, 4.5],
    colors: GOLD,
    kind: 'glow',
    gravity: 40,
    drag: 1.5,
  })
}

/** The Lumen lands safely on the next island. */
export function emitLanding(system: ParticleSystem, at: Point, path: PathId): void {
  const colors = [PATH_COLORS[path].core, PATH_COLORS[path].glow, '#ffffff']
  system.burst(at.x, at.y, { count: 34, speed: [140, 320], life: [0.4, 0.8], size: [1.2, 2.4], colors, kind: 'spark', drag: 3.5 })
  system.burst(at.x, at.y, { count: 14, speed: [30, 110], life: [0.6, 1.1], size: [4, 8], colors, kind: 'glow', drag: 2, gravity: -30 })
}

/** The bridge collapses at its fixed break point. */
export function emitCollapse(system: ParticleSystem, at: Point, path: PathId): void {
  const colors = [PATH_COLORS[path].core, PATH_COLORS[path].glow]
  system.burst(at.x, at.y, { count: 40, speed: [60, 260], life: [0.7, 1.3], size: [1.2, 2.6], colors, kind: 'spark', gravity: 520, drag: 0.8 })
  system.burst(at.x, at.y, { count: 10, speed: [20, 80], life: [0.8, 1.4], size: [3, 7], colors, kind: 'glow', gravity: 160, drag: 1 })
}

/** A confirmed cash-out: a fountain of light whose size grows with the win tier. */
export function emitCashOut(system: ParticleSystem, at: Point, tier: WinTier): void {
  const scale = tier === 'epic' ? 2.4 : tier === 'great' ? 1.6 : 1
  system.burst(at.x, at.y, {
    count: Math.round(60 * scale),
    speed: [260, 520 * Math.sqrt(scale)],
    life: [1, 1.8],
    size: [2.5, 6],
    colors: GOLD,
    kind: 'glow',
    gravity: 420,
    drag: 0.6,
    direction: -Math.PI / 2,
    spread: Math.PI * 0.75,
  })
  system.burst(at.x, at.y, { count: Math.round(40 * scale), speed: [180, 420], life: [0.5, 0.9], size: [1.2, 2.4], colors: GOLD, kind: 'spark', drag: 3 })
}

/** A short shimmer across the scene when the Lumen enters a new region. */
export function emitRegionShimmer(system: ParticleSystem, at: Point, colors: readonly string[]): void {
  system.burst(at.x, at.y, { count: 70, speed: [80, 520], life: [0.9, 1.6], size: [2, 5], colors, kind: 'glow', drag: 1.4 })
}
