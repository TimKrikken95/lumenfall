import { useEffect, useRef, type RefObject } from 'react'
import { emitTrail } from '../game/effects'
import { AMBIENT_BY_REGION, particleAlpha, type ParticleSystem } from '../game/particles'
import type { Point, SceneLayout } from '../game/sceneLayout'

interface ParticleLayerProps {
  system: ParticleSystem
  layout: SceneLayout
  regionId: string
  /** Current Lumen position while it is crossing; null otherwise. */
  trail: RefObject<Point | null>
}

const spriteCache = new Map<string, HTMLCanvasElement>()

function glowSprite(color: string): HTMLCanvasElement {
  let sprite = spriteCache.get(color)
  if (sprite) return sprite
  sprite = document.createElement('canvas')
  sprite.width = sprite.height = 64
  const context = sprite.getContext('2d')
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.18, color)
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
  }
  spriteCache.set(color, sprite)
  return sprite
}

/**
 * Draws the particle system on a canvas laid exactly over the scene's SVG, using the same
 * "xMidYMid meet" mapping so particles line up with bridges and islands.
 */
export function ParticleLayer({ system, layout, regionId, trail }: ParticleLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const settings = useRef({ layout, regionId })

  useEffect(() => {
    settings.current = { layout, regionId }
  }, [layout, regionId])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    let frame = 0
    let last = performance.now()
    let carry = 0
    let lastTrail: Point | null = null

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw)
      const dt = Math.min(0.05, (time - last) / 1000)
      last = time

      const { layout: scene, regionId: region } = settings.current
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width === 0 || height === 0) return
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }

      const scale = Math.min(width / scene.width, height / scene.height)
      const offsetX = (width - scene.width * scale) / 2
      const offsetY = (height - scene.height * scale) / 2
      const visible = { x: -offsetX / scale, y: -offsetY / scale, width: width / scale, height: height / scale }

      const ambient = AMBIENT_BY_REGION[region]
      if (ambient) carry = system.spawnAmbient(ambient, visible, dt, carry)

      const lumen = trail.current
      if (lumen && (!lastTrail || Math.hypot(lumen.x - lastTrail.x, lumen.y - lastTrail.y) > 2)) emitTrail(system, lumen)
      lastTrail = lumen

      system.step(dt)

      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY)
      context.globalCompositeOperation = 'lighter'
      context.lineCap = 'round'

      for (const particle of system.particles) {
        const alpha = particleAlpha(particle)
        if (alpha <= 0) continue
        context.globalAlpha = alpha
        if (particle.kind === 'spark') {
          context.strokeStyle = particle.color
          context.lineWidth = particle.size
          context.beginPath()
          context.moveTo(particle.x, particle.y)
          context.lineTo(particle.x - particle.vx * 0.045, particle.y - particle.vy * 0.045)
          context.stroke()
        } else {
          const radius = particle.size * 3
          context.drawImage(glowSprite(particle.color), particle.x - radius, particle.y - radius, radius * 2, radius * 2)
        }
      }
      context.globalAlpha = 1
    }

    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      system.clear()
    }
  }, [system, trail])

  return <canvas ref={canvasRef} className="particle-layer" aria-hidden="true" data-testid="particles" />
}
