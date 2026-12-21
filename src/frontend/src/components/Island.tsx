import type { Region } from '../game/regions'


interface IslandProps {
  x: number
  y: number
  scale: number
  region: Region
  rim?: string
  className?: string
  onClick?: () => void
}

/** A floating island; decorations change with the region, so new regions get a distinct silhouette. */
export function Island({ x, y, scale, region, rim, className, onClick }: IslandProps) {
  const edge = rim ?? region.islandEdge
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} className={className} onClick={onClick}>
      <ellipse cx="0" cy="70" rx="170" ry="90" fill={edge} opacity="0.12" filter="url(#soft-blur)" />
      <path
        d="M -150 0 C -135 45 -95 105 -40 175 C -20 205 -8 240 0 262 C 12 220 30 190 60 150 C 100 100 135 45 150 0 Z"
        fill={region.island}
      />
      <path d="M -120 34 C -60 52 40 56 118 30" stroke={edge} strokeOpacity="0.18" strokeWidth="3" fill="none" />
      <path d="M -82 96 C -30 112 30 112 72 92" stroke={edge} strokeOpacity="0.12" strokeWidth="3" fill="none" />
      <ellipse cx="0" cy="0" rx="150" ry="36" fill={region.island} />
      <ellipse cx="0" cy="-3" rx="146" ry="32" fill="none" stroke={edge} strokeWidth="3" strokeOpacity="0.85" />
      <ellipse cx="0" cy="-5" rx="120" ry="22" fill={edge} opacity="0.08" />
      <Decoration region={region} edge={edge} />
    </g>
  )
}

function Decoration({ region, edge }: { region: Region; edge: string }) {
  switch (region.id) {
    case 'floating-gardens':
      return (
        <g>
          {[-95, -60, 70, 104].map((cx, index) => (
            <g key={cx} transform={`translate(${cx} ${-8 - (index % 2) * 4})`}>
              <rect x="-3" y="-34" width="6" height="34" fill="#3b2a1d" />
              <circle cx="0" cy="-42" r={16 + (index % 2) * 5} fill="#3f8f5a" />
              <circle cx="-6" cy="-48" r="9" fill="#7fd48d" opacity="0.7" />
            </g>
          ))}
          <circle cx="30" cy="-14" r="4" fill={edge} className="firefly" />
          <circle cx="-30" cy="-26" r="3" fill={edge} className="firefly firefly--late" />
        </g>
      )
    case 'celestial-ruins':
      return (
        <g fill={region.island} stroke={edge} strokeOpacity="0.6" strokeWidth="2">
          <rect x="-110" y="-78" width="18" height="70" />
          <rect x="-116" y="-86" width="30" height="10" />
          <rect x="84" y="-58" width="18" height="50" />
          <rect x="78" y="-66" width="30" height="10" />
          <path d="M 56 -10 L 66 -40 L 76 -10 Z" />
        </g>
      )
    case 'violet-storm':
      return (
        <g>
          {[-100, -70, 80, 108].map((cx, index) => (
            <path
              key={cx}
              d={`M ${cx} -6 L ${cx + 9} ${-48 - index * 6} L ${cx + 18} -6 Z`}
              fill={edge}
              opacity="0.75"
              className="crystal-pulse"
            />
          ))}
        </g>
      )
    case 'heart-star':
      return (
        <g>
          <circle cx="0" cy="-12" r="12" fill={edge} opacity="0.35" filter="url(#glow-blur)" />
          {[-90, 90].map((cx) => (
            <path key={cx} d={`M ${cx} -6 L ${cx + 8} -60 L ${cx + 16} -6 Z`} fill={edge} opacity="0.8" />
          ))}
        </g>
      )
    default:
      return (
        <g>
          {[-104, -80, 72, 96].map((cx, index) => (
            <path
              key={cx}
              d={`M ${cx} -6 L ${cx + 8} ${-36 - (index % 2) * 14} L ${cx + 16} -6 Z`}
              fill={edge}
              opacity="0.7"
            />
          ))}
        </g>
      )
  }
}
