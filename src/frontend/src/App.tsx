import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { PathId } from './api/contracts'
import { getOrCreatePlayerId, SignalRGameClient } from './api/gameClient'
import { LocalGameClient } from './api/localGameClient'
import { ControlBar } from './components/ControlBar'
import { FairnessPanel } from './components/FairnessPanel'
import { Hud } from './components/Hud'
import { PathChoices } from './components/PathChoices'
import { ResultBanner } from './components/ResultBanner'
import { Scene } from './components/Scene'
import { DEFAULT_TIMING, GameController, REDUCED_MOTION_TIMING } from './game/gameController'
import { PATH_ORDER } from './game/sceneLayout'
import { SoundContext, useGameSounds } from './audio/gameSounds'
import { SoundEngine } from './audio/soundEngine'

/** Static demo build (GitHub Pages): the game rules run in the browser instead of on the server. */
const IS_DEMO = import.meta.env.VITE_DEMO === 'true'

function createController(): GameController {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const client = IS_DEMO ? new LocalGameClient() : new SignalRGameClient(getOrCreatePlayerId())
  return new GameController(client, reducedMotion ? REDUCED_MOTION_TIMING : DEFAULT_TIMING)
}

export default function App() {
  const [controller] = useState(createController)
  const [sound] = useState(() => new SoundEngine(window.localStorage))
  const view = useSyncExternalStore(controller.subscribe, controller.getView)
  const [fairnessOpen, setFairnessOpen] = useState(false)
  useGameSounds(view, sound)

  useEffect(() => {
    void controller.connect()
  }, [controller])

  useEffect(() => {
    const unlock = () => sound.unlock()
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      sound.dispose()
    }
  }, [sound])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (event.repeat || target?.closest('button, input, textarea, select, dialog')) return
      if (event.key === 'm' || event.key === 'M') {
        sound.toggleMuted()
        return
      }
      const path = PATH_ORDER[Number(event.key) - 1]
      if (path) void controller.choosePath(path)
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        void (view.isActive ? controller.cashOut() : controller.startRound())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [controller, sound, view.isActive])

  const choose = (path: PathId) => void controller.choosePath(path)
  const { region } = view
  const theme = {
    '--sky-top': region.skyTop,
    '--sky-bottom': region.skyBottom,
    '--horizon': region.horizon,
    '--accent': region.accent,
  } as CSSProperties

  return (
    <SoundContext value={sound}>
      <main className="app" style={theme}>
        <div className="stars" aria-hidden="true" />
        <Hud view={view} onFairness={() => setFairnessOpen(true)} />
        <section className="stage">
          <Scene view={view} timing={controller.timing} onChoose={choose} />
          <ResultBanner view={view} />
          {view.connection !== 'connected' && (
            <div className="connection-overlay" role="status">
              {view.connection === 'disconnected' ? 'Connection lost. Refresh to reconnect.' : 'Connecting to the game server…'}
            </div>
          )}
        </section>
        <PathChoices view={view} onChoose={choose} />
        <ControlBar
          view={view}
          onStart={() => void controller.startRound()}
          onCashOut={() => void controller.cashOut()}
          onBet={(direction) => {
            controller.changeBet(direction)
            sound.playTick()
          }}
        />
        <FairnessPanel view={view} open={fairnessOpen} onClose={() => setFairnessOpen(false)} onSetClientSeed={(seed) => controller.setClientSeed(seed)} />
        {view.notice && (
          <button type="button" className="notice" role="alert" onClick={() => controller.dismissNotice()}>
            {view.notice}
          </button>
        )}
      </main>
    </SoundContext>
  )
}

