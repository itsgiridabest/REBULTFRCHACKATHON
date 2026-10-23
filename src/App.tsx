import { useEffect, useRef, useState } from 'react'
import { Simulation } from './sim/Simulation'
import type { Snapshot } from './sim/types'
import type { AiDifficulty } from './sim/ai'
import { Hud } from './ui/Hud'
import {
  ErrorScreen,
  LoadingScreen,
  PauseScreen,
  ResultsScreen,
  StartScreen,
} from './ui/Screens'

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const simulationRef = useRef<Simulation | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [difficulty, setDifficulty] = useState<AiDifficulty>('normal')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let simulation: Simulation | null = null

    Simulation.create(canvas, {
      onSnapshot: (next) => {
        if (!cancelled) setSnapshot(next)
      },
      onReady: () => {
        /* snapshots drive the UI */
      },
    })
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        simulation = created
        simulationRef.current = created
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause)
        setError(message)
      })

    return () => {
      cancelled = true
      simulationRef.current = null
      simulation?.dispose()
    }
  }, [])

  const start = () => {
    simulationRef.current?.start()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const resume = () => {
    simulationRef.current?.resume()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const reset = () => {
    simulationRef.current?.resetRobot()
  }

  const restart = () => {
    simulationRef.current?.restartMatch()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const menu = () => {
    simulationRef.current?.returnToMenu()
  }

  const changeDifficulty = (next: AiDifficulty) => {
    setDifficulty(next)
    simulationRef.current?.setDifficulty(next)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const showStart = snapshot?.status === 'ready'
  const showPause = snapshot?.status === 'paused'
  const showResults = snapshot?.status === 'finished'

  return (
    <div className="app">
      <canvas ref={canvasRef} className="scene-canvas" aria-label="FRC simulation field" />
      <div className="vignette" aria-hidden="true" />

      {snapshot && (
        <Hud snapshot={snapshot} />
      )}

      {!snapshot && !error && <LoadingScreen />}
      {error && <ErrorScreen message={error} />}
      {snapshot && showStart && (
        <StartScreen
          snapshot={snapshot}
          onStart={start}
          difficulty={difficulty}
          onDifficulty={changeDifficulty}
        />
      )}
      {snapshot && showPause && (
        <PauseScreen onResume={resume} onReset={reset} />
      )}
      {snapshot && showResults && (
        <ResultsScreen snapshot={snapshot} onRestart={restart} onMenu={menu} />
      )}
    </div>
  )
}
