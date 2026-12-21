import type { PathId } from '../api/contracts'

export interface Point {
  x: number
  y: number
}

export interface SceneLayout {
  kind: 'landscape' | 'portrait'
  width: number
  height: number
  origin: Point
  originScale: number
  destinations: Record<PathId, Point>
  destinationScale: number
  /** Height of the Lumen's resting position above an island centre, before scaling. */
  hover: number
  /** Fraction of the bridge at which a failed passage collapses. Fixed, so a failure never looks like a near-miss. */
  breakAt: number
}

export const PATH_ORDER: readonly PathId[] = ['safe', 'balanced', 'risky']

export const LANDSCAPE: SceneLayout = {
  kind: 'landscape',
  width: 1600,
  height: 900,
  origin: { x: 340, y: 560 },
  originScale: 1,
  destinations: {
    safe: { x: 1240, y: 230 },
    balanced: { x: 1290, y: 475 },
    risky: { x: 1240, y: 720 },
  },
  destinationScale: 0.7,
  hover: 78,
  breakAt: 0.42,
}

export const PORTRAIT: SceneLayout = {
  kind: 'portrait',
  width: 900,
  height: 1200,
  origin: { x: 450, y: 960 },
  originScale: 1,
  destinations: {
    safe: { x: 165, y: 330 },
    balanced: { x: 450, y: 210 },
    risky: { x: 735, y: 330 },
  },
  destinationScale: 0.62,
  hover: 78,
  breakAt: 0.42,
}

export function layoutFor(width: number, height: number): SceneLayout {
  return height > 0 && width / height < 1 ? PORTRAIT : LANDSCAPE
}

export function restPoint(center: Point, scale: number, layout: SceneLayout): Point {
  return { x: center.x, y: center.y - layout.hover * scale }
}

/** Bridges are projected by the Lumen: they start at its resting point and end where it would land. */
export function bridgeEndpoints(layout: SceneLayout, path: PathId): { start: Point; end: Point; control: Point } {
  const start = restPoint(layout.origin, layout.originScale, layout)
  const end = restPoint(layout.destinations[path], layout.destinationScale, layout)
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy) || 1
  let normal = { x: dy / length, y: -dx / length }
  if (normal.y > 0) normal = { x: -normal.x, y: -normal.y }
  const arch = Math.min(140, length * 0.18)
  return { start, end, control: { x: mid.x + normal.x * arch, y: mid.y + normal.y * arch } }
}

export function bridgePathData(layout: SceneLayout, path: PathId): string {
  const { start, end, control } = bridgeEndpoints(layout, path)
  return `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`
}

/** Point on the quadratic bridge curve, t in [0, 1]. */
export function pointOnBridge(layout: SceneLayout, path: PathId, t: number): Point {
  const { start, end, control } = bridgeEndpoints(layout, path)
  const u = 1 - t
  return {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  }
}
