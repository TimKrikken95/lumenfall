/**
 * Visual regions are pure presentation: they are derived from progress and never influence outcomes.
 * Adding a region only requires a new entry here.
 */
export interface Region {
  id: string
  name: string
  /** Lower bound of progress (checkpoint / maxCheckpoints) at which the region starts. */
  from: number
  skyTop: string
  skyBottom: string
  horizon: string
  island: string
  islandEdge: string
  accent: string
}

export const REGIONS: readonly Region[] = [
  {
    id: 'crystal-valley',
    name: 'Crystal Valley',
    from: 0,
    skyTop: '#0b1640',
    skyBottom: '#2b5fa8',
    horizon: '#8fd3ff',
    island: '#1d3358',
    islandEdge: '#7fd8ff',
    accent: '#9be7ff',
  },
  {
    id: 'floating-gardens',
    name: 'Floating Gardens',
    from: 0.2,
    skyTop: '#0d2238',
    skyBottom: '#2f6d63',
    horizon: '#f3d98a',
    island: '#1f3d2f',
    islandEdge: '#9fe39a',
    accent: '#ffe08a',
  },
  {
    id: 'celestial-ruins',
    name: 'Celestial Ruins',
    from: 0.4,
    skyTop: '#160f3a',
    skyBottom: '#7a4a7f',
    horizon: '#ffc477',
    island: '#2f2544',
    islandEdge: '#ffd28f',
    accent: '#ffcf6e',
  },
  {
    id: 'violet-storm',
    name: 'Violet Storm',
    from: 0.6,
    skyTop: '#0c0620',
    skyBottom: '#4b1d6e',
    horizon: '#c77dff',
    island: '#24143a',
    islandEdge: '#d59cff',
    accent: '#e0a8ff',
  },
  {
    id: 'heart-star',
    name: 'Heart Star',
    from: 0.9,
    skyTop: '#1a0b2e',
    skyBottom: '#b0563b',
    horizon: '#fff1b8',
    island: '#3b2433',
    islandEdge: '#fff0a8',
    accent: '#fff6cf',
  },
]

export function regionFor(checkpoint: number, maxCheckpoints: number, regions: readonly Region[] = REGIONS): Region {
  const progress = maxCheckpoints > 0 ? Math.min(Math.max(checkpoint / maxCheckpoints, 0), 1) : 0
  let current = regions[0]
  for (const region of regions) {
    if (progress >= region.from) current = region
  }
  return current
}
