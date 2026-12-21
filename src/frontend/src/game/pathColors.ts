import type { PathId } from '../api/contracts'

export const PATH_COLORS: Record<PathId, { core: string; glow: string }> = {
  safe: { core: '#bff1ff', glow: '#38b6ff' },
  balanced: { core: '#fff4c2', glow: '#ffb627' },
  risky: { core: '#f3d6ff', glow: '#b14dff' },
}
