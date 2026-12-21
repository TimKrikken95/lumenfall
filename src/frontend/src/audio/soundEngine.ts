import type { PathId } from '../api/contracts'
import type { WinTier } from '../game/effects'
import {
  AMBIENT_PRESETS,
  cashOutArpeggio,
  landingNotes,
  loadMuted,
  midiToHz,
  PATH_VOICES,
  saveMuted,
  type PreferenceStore,
} from './soundDesign'

interface ToneOptions {
  freq: number
  wave?: OscillatorType
  /** Delay from now, in seconds. */
  at?: number
  attack?: number
  decay: number
  gain: number
  glideTo?: number
  cutoff?: number
  detune?: number
  /** Amount sent to the shared reverb. */
  reverb?: number
}

interface NoiseOptions {
  at?: number
  attack?: number
  duration: number
  filter: BiquadFilterType
  freq: number
  freqTo?: number
  q?: number
  gain: number
  reverb?: number
}

interface Pad {
  out: GainNode
  sources: AudioScheduledSourceNode[]
}

interface Graph {
  context: AudioContext
  master: GainNode
  sfx: GainNode
  ambient: GainNode
  reverb: ConvolverNode
  noise: AudioBuffer
}

const MASTER_LEVEL = 0.8
const AMBIENT_LEVEL = 0.09
const PAD_FADE_SECONDS = 2.5

/**
 * Procedural audio for the game, built on the Web Audio API. The audio context is only created
 * after a user gesture (browser autoplay rules); before that, and when Web Audio is unavailable,
 * every call is a no-op. Sound is presentation only and never affects game state.
 */
export class SoundEngine {
  private graph: Graph | null = null
  private pad: Pad | null = null
  private region: string | null = null
  private muted: boolean
  private readonly storage: PreferenceStore | undefined
  private readonly listeners = new Set<() => void>()

  constructor(storage?: PreferenceStore) {
    this.storage = storage
    this.muted = loadMuted(storage)
  }

  getMuted = (): boolean => this.muted

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setMuted(muted: boolean): void {
    if (muted === this.muted) return
    this.muted = muted
    saveMuted(this.storage, muted)
    const graph = this.graph
    if (graph) {
      const now = graph.context.currentTime
      graph.master.gain.cancelScheduledValues(now)
      graph.master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, now, 0.08)
      if (!muted) void graph.context.resume()
    }
    for (const listener of this.listeners) listener()
  }

  toggleMuted(): void {
    this.setMuted(!this.muted)
  }

  /** Creates or resumes the audio context. Call from a user gesture. */
  unlock(): void {
    if (this.graph) {
      if (this.graph.context.state === 'suspended' && document.visibilityState === 'visible') void this.graph.context.resume()
      return
    }
    const Context = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return

    const context = new Context()
    const compressor = context.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.ratio.value = 4
    compressor.connect(context.destination)

    const master = context.createGain()
    master.gain.value = this.muted ? 0 : MASTER_LEVEL
    master.connect(compressor)

    const sfx = context.createGain()
    sfx.connect(master)
    const ambient = context.createGain()
    ambient.gain.value = AMBIENT_LEVEL
    ambient.connect(master)

    const reverb = context.createConvolver()
    reverb.buffer = impulseResponse(context, 2.4)
    const reverbReturn = context.createGain()
    reverbReturn.gain.value = 0.55
    reverb.connect(reverbReturn).connect(master)

    this.graph = { context, master, sfx, ambient, reverb, noise: whiteNoise(context, 2) }
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    this.startPad()
  }

  /** Crossfades the ambient bed to the given region. */
  setRegion(regionId: string): void {
    if (regionId === this.region) return
    this.region = regionId
    if (!this.graph) return
    this.stopPad()
    this.startPad()
  }

  playRoundStart(): void {
    this.tone({ freq: midiToHz(60), glideTo: midiToHz(67), wave: 'triangle', attack: 0.08, decay: 0.55, gain: 0.12, cutoff: 2200, reverb: 0.3 })
    this.tone({ freq: midiToHz(79), at: 0.14, decay: 0.7, gain: 0.06, reverb: 0.5 })
    this.noise({ duration: 0.5, attack: 0.25, filter: 'bandpass', freq: 600, freqTo: 2400, q: 1.2, gain: 0.05 })
  }

  playChoose(path: PathId): void {
    const voice = PATH_VOICES[path]
    this.tone({ freq: midiToHz(voice.midi), wave: voice.wave, decay: 0.35, gain: 0.12, cutoff: voice.cutoff, reverb: 0.25 })
    this.tone({ freq: midiToHz(voice.midi + 7), wave: voice.wave, at: 0.06, decay: 0.3, gain: 0.06, cutoff: voice.cutoff, reverb: 0.3 })
    this.noise({ duration: 0.75, attack: 0.3, filter: 'bandpass', freq: 300, freqTo: 2200, q: 0.9, gain: 0.06 })
  }

  playLand(checkpoint: number, path: PathId): void {
    const [root, sparkle] = landingNotes(checkpoint)
    this.tone({ freq: midiToHz(root), decay: 1.1, gain: 0.15, reverb: 0.45 })
    this.tone({ freq: midiToHz(root), wave: PATH_VOICES[path].wave, decay: 0.4, gain: 0.04, cutoff: 3000 })
    this.tone({ freq: midiToHz(sparkle), at: 0.05, decay: 0.8, gain: 0.06, reverb: 0.5 })
    this.noise({ duration: 0.08, filter: 'highpass', freq: 5000, gain: 0.05 })
  }

  playCollapse(path: PathId): void {
    const voice = PATH_VOICES[path]
    this.noise({ duration: 0.2, filter: 'highpass', freq: 2500, gain: 0.2, reverb: 0.3 })
    for (let index = 0; index < 6; index++) {
      this.tone({ freq: 2500 + Math.random() * 2500, at: Math.random() * 0.25, decay: 0.25, gain: 0.035, reverb: 0.4 })
    }
    this.tone({ freq: 110, glideTo: 45, decay: 0.4, gain: 0.25 })
    this.tone({ freq: midiToHz(voice.midi - 12), glideTo: midiToHz(voice.midi - 24), wave: voice.wave, attack: 0.02, decay: 0.9, gain: 0.05, cutoff: 900 })
  }

  playCashOut(tier: WinTier): void {
    const notes = cashOutArpeggio(tier)
    notes.forEach((note, index) => {
      const at = index * 0.07
      this.tone({ freq: midiToHz(note), wave: 'triangle', at, decay: 0.5, gain: 0.11, cutoff: 5000, reverb: 0.35 })
      this.tone({ freq: midiToHz(note + 12), at, decay: 0.35, gain: 0.03 })
    })
    const end = notes.length * 0.07
    for (const note of notes.slice(-3)) this.tone({ freq: midiToHz(note), at: end, attack: 0.02, decay: 1.4, gain: 0.06, reverb: 0.6 })
    this.noise({ duration: 0.4 + end, attack: 0.05, filter: 'highpass', freq: 6000, gain: 0.04 })
    if (tier !== 'normal') this.tone({ freq: midiToHz(notes[0] - 24), wave: 'triangle', attack: 0.02, decay: 1.2 + end, gain: 0.14 })
  }

  playRegionArrival(regionId: string): void {
    const preset = AMBIENT_PRESETS[regionId]
    if (!preset) return
    preset.notes.forEach((note, index) => {
      this.tone({ freq: midiToHz(note + 12), at: 0.1 + index * 0.12, attack: 0.03, decay: 1.6, gain: 0.05, reverb: 0.6 })
    })
  }

  playTick(): void {
    this.tone({ freq: 1500, decay: 0.04, gain: 0.04 })
  }

  playNotice(): void {
    this.tone({ freq: 440, wave: 'triangle', decay: 0.15, gain: 0.06, cutoff: 2000 })
    this.tone({ freq: 330, wave: 'triangle', at: 0.1, decay: 0.2, gain: 0.06, cutoff: 2000 })
  }

  dispose(): void {
    if (!this.graph) return
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    void this.graph.context.close()
    this.graph = null
    this.pad = null
    this.listeners.clear()
  }

  private readonly onVisibilityChange = (): void => {
    const context = this.graph?.context
    if (!context) return
    if (document.visibilityState === 'hidden') void context.suspend()
    else void context.resume()
  }

  private startPad(): void {
    const graph = this.graph
    const preset = this.region ? AMBIENT_PRESETS[this.region] : undefined
    if (!graph || !preset) return
    const { context } = graph
    const now = context.currentTime

    const out = context.createGain()
    out.gain.setValueAtTime(0, now)
    out.gain.linearRampToValueAtTime(1, now + PAD_FADE_SECONDS)
    out.connect(graph.ambient)
    const send = context.createGain()
    send.gain.value = 0.4
    out.connect(send).connect(graph.reverb)

    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = preset.cutoff
    filter.Q.value = 0.7
    filter.connect(out)

    const lfo = context.createOscillator()
    lfo.frequency.value = preset.lfoRate
    const depth = context.createGain()
    depth.gain.value = preset.cutoff * 0.45
    lfo.connect(depth).connect(filter.frequency)

    const sources: AudioScheduledSourceNode[] = [lfo]
    const level = (preset.wave === 'sawtooth' ? 0.18 : 0.5) / preset.notes.length
    for (const note of preset.notes) {
      for (const detune of [-7, 7]) {
        const oscillator = context.createOscillator()
        oscillator.type = preset.wave
        oscillator.frequency.value = midiToHz(note)
        oscillator.detune.value = detune
        const gain = context.createGain()
        gain.gain.value = level
        oscillator.connect(gain).connect(filter)
        sources.push(oscillator)
      }
    }

    if (preset.noise > 0) {
      const noise = context.createBufferSource()
      noise.buffer = graph.noise
      noise.loop = true
      const noiseFilter = context.createBiquadFilter()
      noiseFilter.type = 'lowpass'
      noiseFilter.frequency.value = preset.noiseCutoff
      const noiseGain = context.createGain()
      noiseGain.gain.value = preset.noise * 0.3
      noise.connect(noiseFilter).connect(noiseGain).connect(out)
      sources.push(noise)
    }

    for (const source of sources) source.start(now)
    this.pad = { out, sources }
  }

  private stopPad(): void {
    const pad = this.pad
    const graph = this.graph
    if (!pad || !graph) return
    const now = graph.context.currentTime
    pad.out.gain.cancelScheduledValues(now)
    pad.out.gain.setValueAtTime(pad.out.gain.value, now)
    pad.out.gain.linearRampToValueAtTime(0, now + PAD_FADE_SECONDS)
    for (const source of pad.sources) source.stop(now + PAD_FADE_SECONDS + 0.1)
    this.pad = null
  }

  private tone(options: ToneOptions): void {
    const graph = this.graph
    if (!graph || this.muted) return
    const { context } = graph
    const start = context.currentTime + (options.at ?? 0)
    const attack = options.attack ?? 0.005
    const end = start + attack + options.decay

    const oscillator = context.createOscillator()
    oscillator.type = options.wave ?? 'sine'
    oscillator.frequency.setValueAtTime(options.freq, start)
    if (options.glideTo) oscillator.frequency.exponentialRampToValueAtTime(options.glideTo, end)
    if (options.detune) oscillator.detune.value = options.detune

    const envelope = envelopeGain(context, start, attack, end, options.gain)
    let source: AudioNode = oscillator
    if (options.cutoff) {
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = options.cutoff
      source = oscillator.connect(filter)
    }
    source.connect(envelope)
    this.route(envelope, options.reverb)
    oscillator.start(start)
    oscillator.stop(end + 0.05)
  }

  private noise(options: NoiseOptions): void {
    const graph = this.graph
    if (!graph || this.muted) return
    const { context } = graph
    const start = context.currentTime + (options.at ?? 0)
    const attack = options.attack ?? 0.005
    const end = start + options.duration

    const source = context.createBufferSource()
    source.buffer = graph.noise
    const filter = context.createBiquadFilter()
    filter.type = options.filter
    filter.Q.value = options.q ?? 0.7
    filter.frequency.setValueAtTime(options.freq, start)
    if (options.freqTo) filter.frequency.exponentialRampToValueAtTime(options.freqTo, end)

    const envelope = envelopeGain(context, start, Math.min(attack, options.duration / 2), end, options.gain)
    source.connect(filter).connect(envelope)
    this.route(envelope, options.reverb)
    source.start(start, Math.random() * Math.max(0, graph.noise.duration - options.duration - 0.1))
    source.stop(end + 0.05)
  }

  private route(node: AudioNode, reverb: number | undefined): void {
    const graph = this.graph
    if (!graph) return
    node.connect(graph.sfx)
    if (reverb) {
      const send = graph.context.createGain()
      send.gain.value = reverb
      node.connect(send).connect(graph.reverb)
    }
  }
}

function envelopeGain(context: AudioContext, start: number, attack: number, end: number, peak: number): GainNode {
  const gain = context.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peak, start + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  return gain
}

function whiteNoise(context: AudioContext, seconds: number): AudioBuffer {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * seconds), context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1
  return buffer
}

/** A synthetic room: decaying stereo noise used as the convolution reverb's impulse response. */
function impulseResponse(context: AudioContext, seconds: number): AudioBuffer {
  const length = Math.round(context.sampleRate * seconds)
  const buffer = context.createBuffer(2, length, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    for (let index = 0; index < length; index++) data[index] = (Math.random() * 2 - 1) * (1 - index / length) ** 3
  }
  return buffer
}
