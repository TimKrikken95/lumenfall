import type { Ref } from 'react'

export type LumenMood = 'idle' | 'crossing' | 'won' | 'lost'

/** The Lumen: a small living light with a warm core. Position is driven externally via the ref. */
export function Lumen({ mood, ref }: { mood: LumenMood; ref?: Ref<SVGGElement> }) {
  return (
    <g ref={ref} className={`lumen lumen--${mood}`} data-testid="lumen" data-mood={mood}>
      <circle r="70" fill="url(#lumen-halo)" className="lumen-halo" />
      <g className="lumen-body">
        <g className="lumen-orbit">
          <circle cx="34" cy="0" r="3" fill="#fff3c4" />
          <circle cx="-24" cy="22" r="2.2" fill="#ffe08a" />
          <circle cx="-14" cy="-30" r="1.8" fill="#ffffff" />
        </g>
        <circle r="24" fill="url(#lumen-core)" />
        <circle r="24" fill="none" stroke="#fff6d8" strokeOpacity="0.6" strokeWidth="1.5" />
        <ellipse cx="-8" cy="-9" rx="7" ry="5" fill="#ffffff" opacity="0.75" />
        <g className="lumen-face" fill="#5a3410">
          <ellipse cx="-7" cy="3" rx="2.4" ry="3.4" className="lumen-eye" />
          <ellipse cx="7" cy="3" rx="2.4" ry="3.4" className="lumen-eye" />
        </g>
      </g>
    </g>
  )
}
