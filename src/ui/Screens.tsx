import type { Snapshot } from '../sim/types'
import {
  AI_DIFFICULTY_ORDER,
  AI_TUNING,
  type AiDifficulty,
} from '../sim/ai'

const CONTROL_ROWS: Array<[string, string]> = [
  ['W / S', 'Drive forward / reverse'],
  ['A / D', 'Strafe left / right'],
  ['Q / E', 'Rotate counter-clockwise / clockwise'],
  ['F', 'Launch a held FUEL'],
  ['R', 'Reset robot to the starting line'],
  ['Space', 'Emergency stop'],
  ['Esc', 'Pause / resume'],
  ['G', 'Toggle development grid'],
]

export function LoadingScreen() {
  return (
    <div className="screen">
      <div className="screen-card loading-card">
        <div className="spinner" />
        <h2>SPINNING UP THE FIELD</h2>
        <p className="muted">Loading Rapier physics and the REBUILT arena…</p>
      </div>
    </div>
  )
}

export function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="screen">
      <div className="screen-card">
        <p className="eyebrow danger">SIMULATION OFFLINE</p>
        <h2>Could not start the field</h2>
        <p className="muted">{message}</p>
        <p className="fineprint">
          WebGL and WebAssembly are required. Try a current version of Chrome, Edge, Firefox or
          Safari with hardware acceleration enabled.
        </p>
      </div>
    </div>
  )
}

export function StartScreen({
  snapshot,
  onStart,
  difficulty,
  onDifficulty,
}: {
  snapshot: Snapshot
  onStart: () => void
  difficulty: AiDifficulty
  onDifficulty: (difficulty: AiDifficulty) => void
}) {
  return (
    <div className="screen">
      <div className="screen-card start-card">
        <div className="start-grid">
          <div>
            <p className="eyebrow">
              FRC {snapshot.game.season} · {snapshot.game.name} · UNOFFICIAL SIMULATOR
            </p>
            <h1>
              REBUILT
              <span className="title-accent">FIELD</span>
            </h1>
            <p className="lead">
              Play a full 2:40 REBUILT match against an autonomous blue robot. Collect FUEL,
              score in your HUB while it is active, and dock at the TOWER before the buzzer.
            </p>
            <ul className="feature-list">
              <li>
                <span className="feature-index">01</span> Physical FUEL, intake and arcing launches
              </li>
              <li>
                <span className="feature-index">02</span> Active / inactive HUB shifts and a live clock
              </li>
              <li>
                <span className="feature-index">03</span> Deterministic AI opponent with three difficulties
              </li>
              <li>
                <span className="feature-index">04</span> {snapshot.game.field.lengthM.toFixed(2)} m ×{' '}
                {snapshot.game.field.widthM.toFixed(2)} m field, built from the 2026 manual
              </li>
            </ul>

            <div className="difficulty-block">
              <span className="eyebrow">AI OPPONENT · DIFFICULTY</span>
              <div className="difficulty-row">
                {AI_DIFFICULTY_ORDER.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`difficulty-btn ${difficulty === option ? 'is-active' : ''}`}
                    onClick={() => onDifficulty(option)}
                    data-testid={`difficulty-${option}`}
                  >
                    <strong>{AI_TUNING[option].label}</strong>
                    <small>{AI_TUNING[option].blurb}</small>
                  </button>
                ))}
              </div>
            </div>

            <button
              className="btn btn-primary"
              onClick={onStart}
              type="button"
              data-testid="start-match"
            >
              START MATCH
              <span aria-hidden="true"> →</span>
            </button>
            <p className="fineprint start-note">
              1v1 against Blue Vector (AI). Beat its score before the buzzer. Press Esc at any time
              to pause.
            </p>
          </div>

          <aside className="start-side">
            <div className="robot-card">
              <div className="robot-card-top">
                <span className="eyebrow">SELECTED ROBOT</span>
                <span className="badge">SWERVE</span>
              </div>
              <h3>{snapshot.robotName}</h3>
              <p className="muted">Development swerve bot · placeholder model</p>
              <div className="spec-grid">
                <div>
                  <span>TOP SPEED</span>
                  <strong>4.6 m/s</strong>
                </div>
                <div>
                  <span>MASS</span>
                  <strong>60 kg</strong>
                </div>
                <div>
                  <span>DRIVE</span>
                  <strong>Holonomic</strong>
                </div>
                <div>
                  <span>FUEL CAP.</span>
                  <strong>{snapshot.capacity}</strong>
                </div>
                <div>
                  <span>MATCH</span>
                  <strong>2:40</strong>
                </div>
                <div>
                  <span>OPPONENT</span>
                  <strong>{snapshot.aiCount > 0 ? 'Blue AI' : 'None'}</strong>
                </div>
              </div>
            </div>

            <div className="controls-help">
              <span className="eyebrow">CONTROLS</span>
              <dl>
                {CONTROL_ROWS.map(([key, action]) => (
                  <div className="controls-row" key={key}>
                    <dt className="key">{key}</dt>
                    <dd>{action}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </aside>
        </div>

        <p className="fineprint">
          Fan-made, unofficial approximation of the 2026 FIRST Robotics Competition game REBUILT.
          Not affiliated with FIRST. Not competition-accurate. Rules and dimensions are simplified
          for playable browser simulation.
        </p>
      </div>
    </div>
  )
}

export function ResultsScreen({
  snapshot,
  onRestart,
  onMenu,
}: {
  snapshot: Snapshot
  onRestart: () => void
  onMenu: () => void
}) {
  const targetMet = snapshot.redScore >= snapshot.scoreLimit
  const headline = snapshot.opponentPresent
    ? snapshot.outcome === 'win'
      ? 'VICTORY'
      : snapshot.outcome === 'loss'
        ? 'DEFEAT'
        : 'DRAW'
    : targetMet
      ? 'TARGET MET'
      : 'MATCH COMPLETE'

  return (
    <div className="screen">
      <div className="screen-card results-card">
        <p className="eyebrow">FINAL RESULT · {snapshot.gameName}</p>
        <h2 data-testid="result-headline">{headline}</h2>

        <div className="result-scoreboard">
          <div className="result-team red">
            <span>RED ALLIANCE</span>
            <strong data-testid="results-score">{snapshot.redScore}</strong>
            <small>{snapshot.redFuel} FUEL SCORED</small>
          </div>
          <span className="result-vs">:</span>
          {snapshot.opponentPresent ? (
            <div className="result-team blue">
              <span>BLUE ALLIANCE</span>
              <strong>{snapshot.blueScore}</strong>
              <small>{snapshot.blueFuel} FUEL SCORED</small>
            </div>
          ) : (
            <div className="result-team target">
              <span>PRACTICE TARGET</span>
              <strong>{snapshot.scoreLimit}</strong>
              <small>{targetMet ? 'TARGET REACHED' : 'TARGET MISSED'}</small>
            </div>
          )}
        </div>

        <div className="result-stats">
          <div>
            <span>FUEL SCORED</span>
            <strong>{snapshot.redFuel}</strong>
          </div>
          <div>
            <span>TOWER POINTS</span>
            <strong>{snapshot.towerPoints.red}</strong>
          </div>
          <div>
            <span>FUEL CAPACITY</span>
            <strong>{snapshot.capacity}</strong>
          </div>
          <div>
            <span>ROBOT</span>
            <strong>{snapshot.robotName}</strong>
          </div>
        </div>

        <p className="muted">
          {snapshot.opponentPresent
            ? 'Full REBUILT lifecycle with active/inactive HUB shifts and end-game climbing.'
            : 'Solo timed match. AI opponents arrive in the next milestone.'}
        </p>

        <div className="button-row">
          <button className="btn btn-primary" onClick={onRestart} type="button" data-testid="play-again">
            PLAY AGAIN
          </button>
          <button className="btn" onClick={onMenu} type="button">
            RETURN TO MENU
          </button>
        </div>
        <p className="fineprint">
          Unofficial approximation of FRC REBUILT. Not competition-accurate.
        </p>
      </div>
    </div>
  )
}

export function PauseScreen({
  onResume,
  onReset,
}: {
  onResume: () => void
  onReset: () => void
}) {
  return (
    <div className="screen screen-dim">
      <div className="screen-card pause-card">
        <p className="eyebrow">SIMULATION HELD</p>
        <h2>PAUSED</h2>
        <p className="muted">Physics is frozen. Resume to keep driving.</p>
        <div className="button-row">
          <button className="btn btn-primary" onClick={onResume} type="button">
            RESUME
          </button>
          <button className="btn" onClick={onReset} type="button">
            RESET ROBOT
          </button>
        </div>
        <p className="fineprint">Press Esc to resume.</p>
      </div>
    </div>
  )
}
