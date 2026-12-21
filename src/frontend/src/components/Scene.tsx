import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { PathId } from '../api/contracts'
import { useSound } from '../audio/gameSounds'
import type { SoundEngine } from '../audio/soundEngine'
import type { CrossingTiming } from '../game/gameController'
import type { Crossing, GameView } from '../game/gameState'
import { formatMultiplier } from '../game/format'
import { emitCashOut, emitCollapse, emitLanding, emitRegionShimmer, winTier } from '../game/effects'
import { ParticleSystem } from '../game/particles'
import type { Region } from '../game/regions'
import { bridgePathData, layoutFor, PATH_ORDER, pointOnBridge, restPoint, LANDSCAPE, type Point, type SceneLayout } from '../game/sceneLayout'
import { PATH_COLORS } from '../game/pathColors'
import { Island } from './Island'
import { Lumen, type LumenMood } from './Lumen'
import { ParticleLayer } from './ParticleLayer'
import { TRAIL_LENGTH, useCrossingMotion, type CrossingEvents } from './useCrossingMotion'
import { useReducedMotion } from './useReducedMotion'

interface SceneProps {
  view: GameView
  timing: CrossingTiming
  onChoose(path: PathId): void
}

type BridgeState = 'dormant' | 'available' | 'chosen' | 'broken' | 'faded'

const crossingKey = (crossing: Crossing) => `${crossing.fromCheckpoint}:${crossing.path}`

/** A failed bridge only shows as broken once the Lumen has reached the break point. */
function bridgeState(view: GameView, path: PathId, broken: boolean): BridgeState {
  const { crossing } = view
  if (crossing) {
    if (crossing.path !== path) return 'faded'
    return broken ? 'broken' : 'chosen'
  }
  return view.isActive ? 'available' : 'dormant'
}

function lumenMood(view: GameView): LumenMood {
  if (view.crossing) return 'crossing'
  if (view.result) return view.result.outcome === 'voided' ? 'idle' : view.result.outcome
  return 'idle'
}

function useSceneLayout(): [RefObject<HTMLDivElement | null>, SceneLayout] {
  const ref = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<SceneLayout>(LANDSCAPE)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => setLayout(layoutFor(element.clientWidth, element.clientHeight))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, layout]
}

export function Scene({ view, timing, onChoose }: SceneProps) {
  const [containerRef, layout] = useSceneLayout()
  const lumenRef = useRef<SVGGElement>(null)
  const trailRefs = useRef<(SVGCircleElement | null)[]>([])
  const reducedMotion = useReducedMotion()
  const [particles] = useState(() => new ParticleSystem())
  const lumenTrail = useRef<Point | null>(null)
  const [brokenKey, setBrokenKey] = useState<string | null>(null)
  const events = useRef<CrossingEvents>({})
  const sound = useSound()

  useEffect(() => {
    events.current = {
      onMove: (point) => {
        lumenTrail.current = point
      },
      onLand: (point, crossing) => {
        sound.playLand(crossing.fromCheckpoint + 1, crossing.path)
        if (!reducedMotion) emitLanding(particles, point, crossing.path)
      },
      onBreak: (point, crossing) => {
        setBrokenKey(crossingKey(crossing))
        sound.playCollapse(crossing.path)
        if (!reducedMotion) emitCollapse(particles, point, crossing.path)
      },
    }
  }, [particles, reducedMotion, sound])

  useEffect(() => {
    if (!view.crossing) lumenTrail.current = null
  }, [view.crossing])

  useCrossingMotion(lumenRef, trailRefs, view.crossing, layout, timing, events)
  useCelebrations(view, layout, reducedMotion ? null : particles, sound)
  const arrival = useRegionArrival(view, layout, reducedMotion ? null : particles, sound)

  const { region } = view
  const progress = view.maxCheckpoints > 0 ? view.checkpoint / view.maxCheckpoints : 0
  const optionByPath = new Map(view.pathOptions.map((option) => [option.path, option]))
  const worldKey = `${view.round?.roundId ?? 'none'}:${view.checkpoint}`
  const broken = view.crossing?.result === 'fail' && brokenKey === crossingKey(view.crossing)
  const breakPoints = broken && view.crossing ? pointOnBridge(layout, view.crossing.path, layout.breakAt) : null

  return (
    <div ref={containerRef} className={broken ? 'scene scene--impact' : 'scene'} data-region={region.id} data-layout={layout.kind}>
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${region.name}. The Lumen rests on an island${view.isActive ? ' facing three light bridges' : ''}.`}
      >
        <defs>
          <radialGradient id="lumen-core">
            <stop offset="0%" stopColor="#fffbe8" />
            <stop offset="45%" stopColor="#ffe08a" />
            <stop offset="100%" stopColor="#ff9f1c" />
          </radialGradient>
          <radialGradient id="lumen-halo">
            <stop offset="0%" stopColor="#ffd46b" stopOpacity="0.65" />
            <stop offset="40%" stopColor="#ffb627" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#ffb627" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="heart-star">
            <stop offset="0%" stopColor="#fff6cf" stopOpacity="0.9" />
            <stop offset="35%" stopColor={region.horizon} stopOpacity="0.35" />
            <stop offset="100%" stopColor={region.horizon} stopOpacity="0" />
          </radialGradient>
          <filter id="glow-blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="soft-blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="22" />
          </filter>
        </defs>

        <Backdrop layout={layout} progress={progress} />

        <g key={worldKey} className={`world world--enter-${layout.kind}`}>
          {PATH_ORDER.map((path) => {
            const destination = layout.destinations[path]
            const state = bridgeState(view, path, broken)
            const option = optionByPath.get(path)
            const interactive = view.canChoose && option !== undefined
            const labelY = destination.y - layout.hover * layout.destinationScale - 70
            return (
              <g key={path} className={`destination destination--${state}`}>
                <Island
                  x={destination.x}
                  y={destination.y}
                  scale={layout.destinationScale}
                  region={region}
                  rim={PATH_COLORS[path].glow}
                  className={interactive ? 'island island--interactive' : 'island'}
                  onClick={interactive ? () => onChoose(path) : undefined}
                />
                {option && state !== 'faded' && (
                  <text x={destination.x} y={labelY} className={`island-label island-label--${path}`} textAnchor="middle">
                    {formatMultiplier(option.multiplierOnSuccessHundredths)}
                  </text>
                )}
              </g>
            )
          })}

          <Island x={layout.origin.x} y={layout.origin.y} scale={layout.originScale} region={region} className="island island--origin" />

          {PATH_ORDER.map((path) => {
            const state = bridgeState(view, path, broken)
            const d = bridgePathData(layout, path)
            const interactive = view.canChoose && optionByPath.has(path)
            const colors = PATH_COLORS[path]
            return (
              <g key={path} className={`bridge bridge--${path} bridge--${state}`} data-testid={`bridge-${path}`} data-state={state}>
                <path d={d} pathLength={1} stroke={colors.glow} className="bridge-glow" filter="url(#glow-blur)" />
                <path d={d} pathLength={1} stroke={colors.core} className="bridge-core" />
                <path d={d} pathLength={1} stroke="#ffffff" className="bridge-sparkle" />
                {interactive && (
                  <path d={d} className="bridge-hit" onClick={() => onChoose(path)} aria-hidden="true" />
                )}
              </g>
            )
          })}
        </g>

        {breakPoints && view.crossing && (
          <g className="shards" transform={`translate(${breakPoints.x} ${breakPoints.y})`}>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <path
                key={index}
                d="M -6 -3 L 7 -6 L 3 6 Z"
                fill={PATH_COLORS[view.crossing!.path].core}
                className={`shard shard--${index}`}
              />
            ))}
          </g>
        )}

        {Array.from({ length: TRAIL_LENGTH }, (_, index) => (
          <circle
            key={index}
            ref={(element) => {
              trailRefs.current[index] = element
            }}
            r={16 - index * 1.8}
            fill="#ffd46b"
            className="lumen-trail"
            opacity="0"
          />
        ))}
        <Lumen ref={lumenRef} mood={lumenMood(view)} />
      </svg>
      {!reducedMotion && <ParticleLayer system={particles} layout={layout} regionId={region.id} trail={lumenTrail} />}
      <div className="region-flash" key={arrival?.key ?? 'none'} data-active={arrival !== null} aria-hidden="true" />
      {arrival && (
        <div key={arrival.key} className="region-banner" role="status" data-testid="region-banner">
          <span className="region-banner-kicker">Entering</span>
          <span className="region-banner-name">{arrival.region.name}</span>
        </div>
      )}
    </div>
  )
}

/** Celebrates a confirmed cash-out of a round the player watched being played, not one restored on reload. */
function useCelebrations(view: GameView, layout: SceneLayout, particles: ParticleSystem | null, sound: SoundEngine) {
  const lastActiveRound = useRef<string | null>(null)
  const { round, isActive, crossing, result } = view

  useEffect(() => {
    if (!round || crossing) return
    if (isActive) {
      lastActiveRound.current = round.roundId
      return
    }
    if (lastActiveRound.current !== round.roundId) return
    lastActiveRound.current = null
    if (result?.outcome !== 'won') return
    const tier = winTier(result.multiplierHundredths)
    sound.playCashOut(tier)
    if (particles) emitCashOut(particles, restPoint(layout.origin, layout.originScale, layout), tier)
  }, [round, isActive, crossing, result, layout, particles, sound])
}

interface RegionArrival {
  region: Region
  key: number
}

/** Shows a short title card when the Lumen crosses into a new region during a round. */
function useRegionArrival(view: GameView, layout: SceneLayout, particles: ParticleSystem | null, sound: SoundEngine): RegionArrival | null {
  const { region, isActive, checkpoint } = view
  const [trackedRegion, setTrackedRegion] = useState(region.id)
  const [arrival, setArrival] = useState<RegionArrival | null>(null)
  const announced = useRef(0)

  if (region.id !== trackedRegion) {
    setTrackedRegion(region.id)
    if (isActive && checkpoint > 0) setArrival({ region, key: (arrival?.key ?? 0) + 1 })
  }

  useEffect(() => {
    if (!arrival) return
    if (announced.current !== arrival.key) {
      announced.current = arrival.key
      sound.playRegionArrival(arrival.region.id)
      if (particles) {
        emitRegionShimmer(particles, restPoint(layout.origin, layout.originScale, layout), [arrival.region.accent, arrival.region.horizon, '#ffffff'])
      }
    }
    const timer = setTimeout(() => setArrival(null), 2600)
    return () => clearTimeout(timer)
  }, [arrival, layout, particles, sound])

  return arrival
}

const CLOUDS = [
  { x: 0.12, y: 0.82, rx: 0.22, ry: 0.05, delay: 0 },
  { x: 0.55, y: 0.9, rx: 0.3, ry: 0.06, delay: -14 },
  { x: 0.85, y: 0.78, rx: 0.2, ry: 0.045, delay: -26 },
  { x: 0.35, y: 0.18, rx: 0.16, ry: 0.03, delay: -8 },
]

const DISTANT_ISLANDS = [
  { x: 0.07, y: 0.28, s: 0.22 },
  { x: 0.62, y: 0.14, s: 0.16 },
  { x: 0.9, y: 0.5, s: 0.12 },
  { x: 0.48, y: 0.7, s: 0.14 },
]

function Backdrop({ layout, progress }: { layout: SceneLayout; progress: number }) {
  const { width: w, height: h } = layout
  // Far layers drift opposite to the direction of travel so progress is felt as depth.
  const shift = (depth: number) =>
    layout.kind === 'landscape' ? `translateX(${-progress * w * depth}px)` : `translateY(${progress * h * depth}px)`
  return (
    <g className="backdrop" aria-hidden="true">
      <circle cx={w * 0.78} cy={h * 0.12} r={120 + progress * 260} fill="url(#heart-star)" className="heart-star" />
      <g className="parallax" style={{ transform: shift(0.14) }}>
        {DISTANT_ISLANDS.map((island, index) => (
          <g key={index} className="distant-island" style={{ animationDelay: `${index * -3}s` }}>
            <path
              transform={`translate(${island.x * w} ${island.y * h}) scale(${island.s * (w / 1600) * 3})`}
              d="M -150 0 C -120 40 -80 100 -10 170 C 30 110 110 50 150 0 C 80 -20 -80 -20 -150 0 Z"
            />
          </g>
        ))}
      </g>
      <g className="parallax" style={{ transform: shift(0.06) }}>
        {CLOUDS.map((cloud, index) => (
          <ellipse
            key={index}
            cx={cloud.x * w}
            cy={cloud.y * h}
            rx={cloud.rx * w}
            ry={cloud.ry * h}
            className="cloud"
            filter="url(#soft-blur)"
            style={{ animationDelay: `${cloud.delay}s` }}
          />
        ))}
      </g>
    </g>
  )
}
