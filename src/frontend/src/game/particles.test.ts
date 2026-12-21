import { describe, expect, it } from 'vitest'
import { winTier } from './effects'
import { AMBIENT_BY_REGION, particleAlpha, ParticleSystem, type ParticleSpec } from './particles'
import { REGIONS } from './regions'

const spec: ParticleSpec = { x: 0, y: 0, vx: 10, vy: 0, life: 1, size: 2, color: '#fff', kind: 'glow' }

describe('particle system', () => {
  it('moves particles and removes them when their life ends', () => {
    const system = new ParticleSystem(10, () => 0.5)
    system.emit({ ...spec, gravity: 20 })
    system.emit({ ...spec, life: 0.3 })

    system.step(0.5)

    expect(system.count).toBe(1)
    const [particle] = system.particles
    expect(particle.x).toBeCloseTo(5)
    expect(particle.vy).toBeCloseTo(10)
  })

  it('never exceeds its capacity', () => {
    const system = new ParticleSystem(5)
    system.burst(0, 0, { count: 20, speed: [1, 2], life: [1, 2], size: [1, 2], colors: ['#fff'], kind: 'spark' })
    expect(system.count).toBe(5)
  })

  it('spawns ambient particles at the configured rate inside the area, carrying fractions over', () => {
    const system = new ParticleSystem(100, () => 0.25)
    const area = { x: 100, y: 200, width: 40, height: 80 }

    const carry = system.spawnAmbient({ ...AMBIENT_BY_REGION['crystal-valley'], rate: 10 }, area, 0.35, 0)

    expect(system.count).toBe(3)
    expect(carry).toBeCloseTo(0.5)
    for (const particle of system.particles) {
      expect(particle.x).toBe(110)
      expect(particle.y).toBe(220)
    }
  })

  it('fades particles in and out instead of popping', () => {
    expect(particleAlpha({ age: 0, life: 1 })).toBe(0)
    expect(particleAlpha({ age: 0.4, life: 1 })).toBe(1)
    expect(particleAlpha({ age: 1, life: 1 })).toBe(0)
  })

  it('has an ambient atmosphere for every region', () => {
    for (const region of REGIONS) expect(AMBIENT_BY_REGION[region.id]).toBeDefined()
  })
})

describe('win tiers', () => {
  it('scales the celebration with the confirmed multiplier', () => {
    expect(winTier(110)).toBe('normal')
    expect(winTier(499)).toBe('normal')
    expect(winTier(500)).toBe('great')
    expect(winTier(2_499)).toBe('great')
    expect(winTier(2_500)).toBe('epic')
  })
})
