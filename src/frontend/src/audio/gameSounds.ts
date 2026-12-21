import { createContext, useContext, useEffect, useRef } from 'react'
import type { GameView } from '../game/gameState'
import { SoundEngine } from './soundEngine'

export const SoundContext = createContext<SoundEngine>(new SoundEngine())

export const useSound = (): SoundEngine => useContext(SoundContext)

/**
 * Sounds that follow plain state transitions: the ambient region, round start, path choice and
 * notices. Moments that depend on animation timing (landing, collapse, cash-out, region
 * arrival) are triggered by the scene.
 */
export function useGameSounds(view: GameView, sound: SoundEngine): void {
  const startedRound = useRef<string | null>(null)
  const announcedCrossing = useRef<string | null>(null)
  const { region, isActive, round, crossing, notice } = view

  useEffect(() => {
    sound.setRegion(region.id)
  }, [sound, region.id])

  useEffect(() => {
    if (!isActive || !round || round.checkpoint !== 0 || startedRound.current === round.roundId) return
    startedRound.current = round.roundId
    sound.playRoundStart()
  }, [sound, isActive, round])

  useEffect(() => {
    if (!crossing) {
      announcedCrossing.current = null
      return
    }
    const key = `${crossing.fromCheckpoint}:${crossing.path}`
    if (announcedCrossing.current === key) return
    announcedCrossing.current = key
    sound.playChoose(crossing.path)
  }, [sound, crossing])

  useEffect(() => {
    if (notice) sound.playNotice()
  }, [sound, notice])
}
