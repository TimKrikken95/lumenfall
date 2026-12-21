import { useEffect, useRef, type RefObject } from 'react'
import type { CrossingTiming } from '../game/gameController'
import type { Crossing } from '../game/gameState'
import { pointOnBridge, restPoint, type Point, type SceneLayout } from '../game/sceneLayout'

export const TRAIL_LENGTH = 7
export const GLIDE_MS = 600
const FALL_DISTANCE = 420

const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

interface Motion {
  key: string
  crossing: Crossing
  startedAt: number
  resolvedAt: number | null
  progressAtResolve: number
  landed: boolean
  broken: boolean
}

/** Moments in the crossing animation that visual effects can hook into. */
export interface CrossingEvents {
  /** Called every frame with the Lumen's position while it is crossing. */
  onMove?(point: Point): void
  /** The Lumen has reached the destination island after a confirmed success. */
  onLand?(point: Point, crossing: Crossing): void
  /** The Lumen has reached the break point of a bridge that the server reported as failed. */
  onBreak?(point: Point, crossing: Crossing): void
}

/**
 * Moves the Lumen along the chosen bridge. The motion only reflects the confirmed server result:
 * while the result is pending it approaches the fixed break point; afterwards it either completes
 * the crossing or falls at that same point.
 */
export function useCrossingMotion(
  lumenRef: RefObject<SVGGElement | null>,
  trailRefs: RefObject<(SVGCircleElement | null)[]>,
  crossing: Crossing | null,
  layout: SceneLayout,
  timing: CrossingTiming,
  events?: RefObject<CrossingEvents>,
): void {
  const motion = useRef<Motion | null>(null)
  const trail = useRef<Point[]>([])
  const fellLast = useRef(false)

  useEffect(() => {
    const lumen = lumenRef.current
    if (!lumen) return

    const place = (point: Point, opacity = 1, scale = 1) => {
      lumen.setAttribute('transform', `translate(${point.x} ${point.y}) scale(${scale})`)
      lumen.style.opacity = String(opacity)
      trail.current = [point, ...trail.current].slice(0, TRAIL_LENGTH * 2)
      trailRefs.current.forEach((circle, index) => {
        const sample = trail.current[Math.min(trail.current.length - 1, (index + 1) * 2)]
        if (!circle || !sample) return
        circle.setAttribute('cx', String(sample.x))
        circle.setAttribute('cy', String(sample.y))
        circle.style.opacity = crossing ? String(opacity * (0.45 - index * 0.06)) : '0'
      })
    }

    const rest = restPoint(layout.origin, layout.originScale, layout)
    if (!crossing) {
      const finished = motion.current
      if (finished && !finished.landed && finished.crossing.result === 'success') {
        finished.landed = true
        events?.current.onLand?.(pointOnBridge(layout, finished.crossing.path, 1), finished.crossing)
      }
      motion.current = null
      const from = fellLast.current ? undefined : trail.current[0]
      fellLast.current = false
      trail.current = []
      if (!from || Math.hypot(from.x - rest.x, from.y - rest.y) < 4) {
        place(rest)
        lumen.style.opacity = ''
        return
      }

      // Glide to the new island while the world pans, instead of jumping.
      let glideFrame = 0
      const glideStart = performance.now()
      const glide = (time: number) => {
        const t = easeInOut(Math.min(1, (time - glideStart) / GLIDE_MS))
        place({ x: from.x + (rest.x - from.x) * t, y: from.y + (rest.y - from.y) * t })
        lumen.style.opacity = ''
        if (t < 1) glideFrame = requestAnimationFrame(glide)
      }
      glideFrame = requestAnimationFrame(glide)
      return () => cancelAnimationFrame(glideFrame)
    }

    const key = `${crossing.fromCheckpoint}:${crossing.path}`
    const now = performance.now()
    if (motion.current?.key !== key) {
      motion.current = { key, crossing, startedAt: now, resolvedAt: null, progressAtResolve: 0, landed: false, broken: false }
    }

    const current = motion.current
    current.crossing = crossing
    const approachProgress = (time: number) =>
      layout.breakAt * easeOut(Math.min(1, (time - current.startedAt) / timing.approachMs))

    if (crossing.result !== 'pending' && current.resolvedAt === null) {
      current.resolvedAt = now
      current.progressAtResolve = approachProgress(now)
    }
    fellLast.current = crossing.result === 'fail'

    let frame = 0
    const tick = (time: number) => {
      if (crossing.result === 'pending' || current.resolvedAt === null) {
        place(pointOnBridge(layout, crossing.path, approachProgress(time)))
      } else {
        const approachLeft = Math.max(0, timing.approachMs - (current.resolvedAt - current.startedAt))
        const total = approachLeft + timing.resolveMs
        const elapsed = time - current.resolvedAt

        if (crossing.result === 'success') {
          const t = Math.min(1, elapsed / total)
          const progress = current.progressAtResolve + (1 - current.progressAtResolve) * easeInOut(t)
          const point = pointOnBridge(layout, crossing.path, progress)
          place(point, 1, 1 + 0.15 * Math.sin(Math.PI * t))
          if (t >= 1 && !current.landed) {
            current.landed = true
            events?.current.onLand?.(point, crossing)
          }
        } else if (elapsed < approachLeft) {
          const t = elapsed / Math.max(1, approachLeft)
          const progress = current.progressAtResolve + (layout.breakAt - current.progressAtResolve) * t
          place(pointOnBridge(layout, crossing.path, progress))
        } else {
          const t = Math.min(1, (elapsed - approachLeft) / timing.resolveMs)
          const breakPoint = pointOnBridge(layout, crossing.path, layout.breakAt)
          if (!current.broken) {
            current.broken = true
            events?.current.onBreak?.(breakPoint, crossing)
          }
          place({ x: breakPoint.x, y: breakPoint.y + FALL_DISTANCE * t * t }, 1 - t, 1 - 0.5 * t)
        }
      }
      if (trail.current[0]) events?.current.onMove?.(trail.current[0])
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [crossing, layout, timing, lumenRef, trailRefs, events])
}
