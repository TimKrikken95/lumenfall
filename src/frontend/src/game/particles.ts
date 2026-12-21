/**
 * A small particle simulation for visual effects. It is pure presentation: it only ever reacts to
 * events that have already been confirmed by the server and never influences game state.
 * Coordinates are scene (SVG viewBox) units; time is in seconds.
 */

export type ParticleKind = 'glow' | 'spark'

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
  color: string
  kind: ParticleKind
  /** Downward acceleration in units/s². Negative values make particles rise. */
  gravity: number
  /** Fraction of velocity lost per second (0 = none). */
  drag: number
  /** Amplitude of a sideways sine sway in units/s, for drifting motes and fireflies. */
  wobble: number
  phase: number
}

export type ParticleSpec = Pick<Particle, 'x' | 'y' | 'vx' | 'vy' | 'life' | 'size' | 'color' | 'kind'> &
  Partial<Pick<Particle, 'gravity' | 'drag' | 'wobble'>>

export type Range = readonly [min: number, max: number]

export interface BurstOptions {
  count: number
  speed: Range
  life: Range
  size: Range
  colors: readonly string[]
  kind: ParticleKind
  gravity?: number
  drag?: number
  /** Centre direction in radians (0 = right, -π/2 = up). Defaults to a full circle. */
  direction?: number
  /** Total angular spread in radians around `direction`. */
  spread?: number
}

export interface AmbientSpec {
  /** Particles spawned per second across the visible area. */
  rate: number
  life: Range
  size: Range
  vx: Range
  vy: Range
  colors: readonly string[]
  kind: ParticleKind
  wobble?: number
}

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export class ParticleSystem {
  private items: Particle[] = []
  private readonly capacity: number
  private readonly random: () => number

  constructor(capacity = 700, random: () => number = Math.random) {
    this.capacity = capacity
    this.random = random
  }

  get count(): number {
    return this.items.length
  }

  get particles(): readonly Particle[] {
    return this.items
  }

  emit(spec: ParticleSpec): void {
    if (this.items.length >= this.capacity) return
    this.items.push({ gravity: 0, drag: 0, wobble: 0, ...spec, age: 0, phase: this.random() * Math.PI * 2 })
  }

  burst(x: number, y: number, options: BurstOptions): void {
    const spread = options.spread ?? Math.PI * 2
    const direction = options.direction ?? 0
    for (let index = 0; index < options.count; index++) {
      const angle = direction + (this.random() - 0.5) * spread
      const speed = this.between(options.speed)
      this.emit({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: this.between(options.life),
        size: this.between(options.size),
        color: this.pick(options.colors),
        kind: options.kind,
        gravity: options.gravity,
        drag: options.drag,
      })
    }
  }

  /** Spawns ambient particles for `dt` seconds and returns the fractional remainder to carry over. */
  spawnAmbient(spec: AmbientSpec, area: Area, dt: number, carry: number): number {
    let pending = carry + spec.rate * dt
    while (pending >= 1) {
      pending -= 1
      this.emit({
        x: area.x + this.random() * area.width,
        y: area.y + this.random() * area.height,
        vx: this.between(spec.vx),
        vy: this.between(spec.vy),
        life: this.between(spec.life),
        size: this.between(spec.size),
        color: this.pick(spec.colors),
        kind: spec.kind,
        wobble: spec.wobble,
      })
    }
    return pending
  }

  step(dt: number): void {
    let alive = 0
    for (const particle of this.items) {
      particle.age += dt
      if (particle.age >= particle.life) continue
      const damping = Math.max(0, 1 - particle.drag * dt)
      particle.vx *= damping
      particle.vy = particle.vy * damping + particle.gravity * dt
      particle.x += (particle.vx + Math.sin(particle.age * 2.4 + particle.phase) * particle.wobble) * dt
      particle.y += particle.vy * dt
      this.items[alive++] = particle
    }
    this.items.length = alive
  }

  clear(): void {
    this.items.length = 0
  }

  private between([min, max]: Range): number {
    return min + (max - min) * this.random()
  }

  private pick(colors: readonly string[]): string {
    return colors[Math.min(colors.length - 1, Math.floor(this.random() * colors.length))]
  }
}

/** Opacity over a particle's lifetime: fades in quickly and out slowly, so nothing pops. */
export function particleAlpha(particle: Pick<Particle, 'age' | 'life'>): number {
  const t = particle.age / particle.life
  if (t <= 0 || t >= 1) return 0
  return Math.min(1, t / 0.15) * Math.min(1, (1 - t) / 0.45)
}

/** Ambient atmosphere per region; every region in `regions.ts` should have an entry. */
export const AMBIENT_BY_REGION: Record<string, AmbientSpec> = {
  'crystal-valley': {
    rate: 9,
    life: [4, 7],
    size: [2, 5],
    vx: [-6, 6],
    vy: [-26, -12],
    colors: ['#9be7ff', '#d6f6ff', '#7fd8ff'],
    kind: 'glow',
    wobble: 8,
  },
  'floating-gardens': {
    rate: 8,
    life: [4, 8],
    size: [2.5, 6],
    vx: [8, 22],
    vy: [-10, 6],
    colors: ['#ffe08a', '#c9f59a', '#fff3c4'],
    kind: 'glow',
    wobble: 22,
  },
  'celestial-ruins': {
    rate: 10,
    life: [5, 8],
    size: [1.5, 4],
    vx: [-4, 4],
    vy: [8, 20],
    colors: ['#ffcf6e', '#ffe7b0', '#ffb86b'],
    kind: 'glow',
    wobble: 6,
  },
  'violet-storm': {
    rate: 22,
    life: [0.7, 1.3],
    size: [1, 2.2],
    vx: [-260, -180],
    vy: [320, 420],
    colors: ['#e0a8ff', '#c77dff', '#f6e3ff'],
    kind: 'spark',
  },
  'heart-star': {
    rate: 14,
    life: [3, 6],
    size: [2, 5.5],
    vx: [-14, 14],
    vy: [-40, -18],
    colors: ['#fff6cf', '#ffd46b', '#ffb3a1'],
    kind: 'glow',
    wobble: 12,
  },
}
