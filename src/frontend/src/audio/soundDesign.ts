import type { PathId } from '../api/contracts'
import type { WinTier } from '../game/effects'

/**
 * Pure sound design data. All sounds are synthesised at runtime from these parameters, so the
 * game ships without audio files or third-party samples. Like visuals, audio only follows
 * outcomes that the server has already confirmed.
 */

export const midiToHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12)

export interface AmbientPreset {
  /** Chord tones of the pad, as MIDI notes. */
  notes: readonly number[]
  wave: OscillatorType
  /** Base lowpass cutoff of the pad in Hz. */
  cutoff: number
  /** Speed of the slow filter sweep in Hz. */
  lfoRate: number
  /** Adds a filtered noise bed (wind, storm rumble) at this level; 0 disables it. */
  noise: number
  noiseCutoff: number
}

export const AMBIENT_PRESETS: Record<string, AmbientPreset> = {
  'crystal-valley': { notes: [57, 64, 71, 76], wave: 'sine', cutoff: 1400, lfoRate: 0.07, noise: 0.25, noiseCutoff: 900 },
  'floating-gardens': { notes: [53, 60, 64, 69, 72], wave: 'triangle', cutoff: 1100, lfoRate: 0.09, noise: 0.18, noiseCutoff: 1400 },
  'celestial-ruins': { notes: [50, 57, 62, 65, 72], wave: 'triangle', cutoff: 950, lfoRate: 0.05, noise: 0.15, noiseCutoff: 700 },
  'violet-storm': { notes: [49, 56, 61, 64, 68], wave: 'sawtooth', cutoff: 520, lfoRate: 0.16, noise: 0.6, noiseCutoff: 260 },
  'heart-star': { notes: [52, 59, 64, 68, 71, 76], wave: 'sine', cutoff: 1800, lfoRate: 0.06, noise: 0.1, noiseCutoff: 2400 },
}

/** Major pentatonic ladder: every successful bridge climbs one step, so progress is audible. */
const LANDING_LADDER = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96] as const

export function landingNotes(checkpoint: number): [root: number, sparkle: number] {
  const step = Math.min(Math.max(checkpoint - 1, 0), LANDING_LADDER.length - 1)
  const root = LANDING_LADDER[step]
  return [root, root + 12]
}

export interface PathVoice {
  wave: OscillatorType
  midi: number
  cutoff: number
}

/** Each path has its own timbre, matching its colour: crystalline, warm, or edgy. */
export const PATH_VOICES: Record<PathId, PathVoice> = {
  safe: { wave: 'sine', midi: 79, cutoff: 4000 },
  balanced: { wave: 'triangle', midi: 74, cutoff: 3000 },
  risky: { wave: 'sawtooth', midi: 67, cutoff: 1600 },
}

/** Rising arpeggio for a confirmed cash-out; bigger wins get a longer, higher run. */
export function cashOutArpeggio(tier: WinTier): number[] {
  const base = [72, 76, 79, 84]
  if (tier === 'great') return [...base, 88, 91]
  if (tier === 'epic') return [...base, 88, 91, 96, 100, 103]
  return base
}

const MUTED_KEY = 'lumenfall.muted'

export interface PreferenceStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function loadMuted(storage: PreferenceStore | undefined): boolean {
  try {
    return storage?.getItem(MUTED_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveMuted(storage: PreferenceStore | undefined, muted: boolean): void {
  try {
    storage?.setItem(MUTED_KEY, String(muted))
  } catch {
    // Storage can be unavailable (private mode); the preference then lasts for this session only.
  }
}
