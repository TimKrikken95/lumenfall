import { describe, expect, it, vi } from 'vitest'
import { REGIONS } from '../game/regions'
import { AMBIENT_PRESETS, cashOutArpeggio, landingNotes, loadMuted, midiToHz, saveMuted, type PreferenceStore } from './soundDesign'
import { SoundEngine } from './soundEngine'

function memoryStore(): PreferenceStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

const throwingStore: PreferenceStore = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
}

describe('sound design', () => {
  it('converts MIDI notes to frequencies', () => {
    expect(midiToHz(69)).toBeCloseTo(440)
    expect(midiToHz(81)).toBeCloseTo(880)
  })

  it('climbs with every landed bridge and stays within the ladder', () => {
    const roots = Array.from({ length: 12 }, (_, index) => landingNotes(index + 1)[0])
    for (let i = 1; i < 11; i++) expect(roots[i]).toBeGreaterThan(roots[i - 1])
    expect(landingNotes(50)).toEqual(landingNotes(11))
    expect(landingNotes(0)).toEqual(landingNotes(1))
  })

  it('has an ambient preset for every region', () => {
    for (const region of REGIONS) expect(AMBIENT_PRESETS[region.id], region.id).toBeDefined()
  })

  it('celebrates bigger wins with longer arpeggios', () => {
    expect(cashOutArpeggio('great').length).toBeGreaterThan(cashOutArpeggio('normal').length)
    expect(cashOutArpeggio('epic').length).toBeGreaterThan(cashOutArpeggio('great').length)
  })

  it('persists the mute preference and tolerates blocked storage', () => {
    const store = memoryStore()
    expect(loadMuted(store)).toBe(false)
    saveMuted(store, true)
    expect(loadMuted(store)).toBe(true)
    expect(loadMuted(throwingStore)).toBe(false)
    expect(() => saveMuted(throwingStore, true)).not.toThrow()
  })
})

describe('SoundEngine', () => {
  it('is silent and safe before audio is unlocked', () => {
    const engine = new SoundEngine()
    expect(() => {
      engine.setRegion('violet-storm')
      engine.playRoundStart()
      engine.playChoose('risky')
      engine.playLand(3, 'balanced')
      engine.playCollapse('risky')
      engine.playCashOut('epic')
      engine.playRegionArrival('heart-star')
      engine.playTick()
      engine.playNotice()
      engine.dispose()
    }).not.toThrow()
  })

  it('remembers mute state and notifies subscribers', () => {
    const store = memoryStore()
    const engine = new SoundEngine(store)
    const listener = vi.fn()
    const unsubscribe = engine.subscribe(listener)

    engine.toggleMuted()
    expect(engine.getMuted()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(new SoundEngine(store).getMuted()).toBe(true)

    unsubscribe()
    engine.toggleMuted()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
