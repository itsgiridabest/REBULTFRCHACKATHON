import type { GameMode, Snapshot } from '../sim/types'
import { GAME_MODES, MODE_INFO } from '../sim/types'
import { AI_DIFFICULTY_ORDER, AI_TUNING, type AiDifficulty } from '../sim/ai'
import { ROBOT_SPECS, getRobotSpec } from '../robots/specs'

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
  mode,
  onMode,
  robotId,
  onRobot,
  difficulty,
  onDifficulty,
}: {
  snapshot: Snapshot
  onStart: () => void
  mode: GameMode
  onMode: (mode: GameMode) => void
  robotId: string
  onRobot: (robotId: string) => void
  difficulty: AiDifficulty
  onDifficulty: (difficulty: AiDifficulty) => void
}) {
  const spec = getRobotSpec(robotId)
  const stats = snapshot.stats
  const modeInfo = MODE_INFO[mode]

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
              Play a full 2:40 REBUILT match. Collect FUEL, score in your HUB while it is active,
              and dock at the TOWER before the buzzer.
            </p>
            <ul className="feature-list">
              <li>
                <span className="feature-index">01</span> Physical FUEL, intake and arcing launches
              </li>
              <li>
                <span className="feature-index">02</span> Active / inactive HUB shifts and a live clock
              </li>
              <li>
                <span className="feature-index">03</span> Three selectable robots with real trade-offs
              </li>
              <li>
                <span className="feature-index">04</span> Practice, scoring challenge or an AI match
              </li>
            </ul>

            <div className="select-block">
              <span className="eyebrow">GAME MODE</span>
              <div className="mode-row">
                {GAME_MODES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`mode-btn ${mode === option ? 'is-active' : ''}`}
                    onClick={() => onMode(option)}
                    data-testid={`mode-${option}`}
                  >
                    <strong>{MODE_INFO[option].label}</strong>
                    <small>{MODE_INFO[option].blurb}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="select-block">
              <span className="eyebrow">ROBOT</span>
              <div className="robot-row">
                {ROBOT_SPECS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`robot-btn ${robotId === option.id ? 'is-active' : ''}`}
                    onClick={() => onRobot(option.id)}
                    data-testid={`robot-${option.id}`}
                  >
                    <span className="robot-btn-top">
                      <strong>{option.name}</strong>
                      <span className="badge">{option.drivetrain.toUpperCase()}</span>
                    </span>
                    <small>{option.teamLabel}</small>
                    <span className="robot-meta">
                      {option.maxSpeedMs.toFixed(1)} m/s · {option.fuelCapacity} FUEL ·{' '}
                      {option.massKg} kg
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {modeInfo.needsOpponent ? (
              <div className="select-block">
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
            ) : null}

            <button
              className="btn btn-primary"
              onClick={onStart}
              type="button"
              data-testid="start-match"
            >
              START {modeInfo.label}
              <span aria-hidden="true"> →</span>
            </button>
            <p className="fineprint start-note">
              {modeInfo.blurb} Esc pauses at any time.
            </p>
          </div>

          <aside className="start-side">
            <div className="robot-card">
              <div className="robot-card-top">
                <span className="eyebrow">SELECTED ROBOT</span>
                <span className="badge">{spec.drivetrain.toUpperCase()}</span>
              </div>
              <h3>{spec.name}</h3>
              <p className="muted">{spec.description}</p>
              <div className="spec-grid">
                <div>
                  <span>TOP SPEED</span>
                  <strong>{spec.maxSpeedMs.toFixed(1)} m/s</strong>
                </div>
                <div>
                  <span>MASS</span>
                  <strong>{spec.massKg} kg</strong>
                </div>
                <div>
                  <span>DRIVE</span>
                  <strong>{spec.drivetrain === 'swerve' ? 'Holonomic' : 'Tank'}</strong>
                </div>
                <div>
                  <span>FUEL CAP.</span>
                  <strong>{spec.fuelCapacity}</strong>
                </div>
                <div>
                  <span>ACCEL</span>
                  <strong>{spec.maxAccelMs2.toFixed(1)} m/s²</strong>
                </div>
                <div>
                  <span>ROTATION</span>
                  <strong>{spec.maxOmegaRadS.toFixed(1)} rad/s</strong>
                </div>
              </div>
            </div>

            <div className="robot-card">
              <span className="eyebrow">LOCAL RECORD</span>
              <div className="record-grid">
                <div>
                  <span>MATCHES</span>
                  <strong>{stats?.matchesPlayed ?? 0}</strong>
                </div>
                <div>
                  <span>WINS</span>
                  <strong>{stats?.wins ?? 0}</strong>
                </div>
                <div>
                  <span>LOSSES</span>
                  <strong>{stats?.losses ?? 0}</strong>
                </div>
                <div>
                  <span>BEST SCORE</span>
                  <strong>{stats?.bestScore ?? 0}</strong>
                </div>
                <div>
                  <span>BEST CHALLENGE</span>
                  <strong>{stats?.bestChallengeScore ?? 0}</strong>
                </div>
                <div>
                  <span>TIES</span>
                  <strong>{stats?.ties ?? 0}</strong>
                </div>
              </div>
              <p className="fineprint">Saved in this browser only. Clear site data to reset.</p>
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
  const target = snapshot.scoreLimit
  const targetMet = target > 0 && snapshot.redScore >= target
  const headline =
    snapshot.mode === 'match'
      ? snapshot.outcome === 'win'
        ? 'VICTORY'
        : snapshot.outcome === 'loss'
          ? 'DEFEAT'
          : 'DRAW'
      : snapshot.mode === 'challenge'
        ? targetMet
          ? 'TARGET BEATEN'
          : 'TARGET MISSED'
        : 'PRACTICE COMPLETE'

  return (
    <div className="screen">
      <div className="screen-card results-card">
        <p className="eyebrow">
          {MODE_INFO[snapshot.mode].label} · FINAL RESULT · {snapshot.gameName}
        </p>
        <h2 data-testid="result-headline">{headline}</h2>

        <div className="result-scoreboard">
          <div className="result-team red">
            <span>RED ALLIANCE</span>
            <strong data-testid="results-score">{snapshot.redScore}</strong>
            <small>{snapshot.redFuel} FUEL SCORED</small>
          </div>
          <span className="result-vs">:</span>
          {snapshot.mode === 'match' ? (
            <div className="result-team blue">
              <span>BLUE ALLIANCE</span>
              <strong>{snapshot.blueScore}</strong>
              <small>{snapshot.blueFuel} FUEL SCORED</small>
            </div>
          ) : snapshot.mode === 'challenge' ? (
            <div className="result-team target">
              <span>CHALLENGE TARGET</span>
              <strong>{target}</strong>
              <small>{targetMet ? 'TARGET BEATEN' : 'TARGET MISSED'}</small>
            </div>
          ) : (
            <div className="result-team target">
              <span>FUEL COLLECTED</span>
              <strong>{snapshot.redFuel}</strong>
              <small>FREE PRACTICE</small>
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
            <span>ROBOT</span>
            <strong>{snapshot.robotName}</strong>
          </div>
          <div>
            <span>BEST SCORE</span>
            <strong>{snapshot.stats?.bestScore ?? snapshot.redScore}</strong>
          </div>
          <div>
            <span>MATCHES PLAYED</span>
            <strong>{snapshot.stats?.matchesPlayed ?? 1}</strong>
          </div>
          <div>
            <span>BEST CHALLENGE</span>
            <strong>{snapshot.stats?.bestChallengeScore ?? 0}</strong>
          </div>
        </div>

        <p className="muted">
          {snapshot.mode === 'match'
            ? 'Full REBUILT lifecycle with active/inactive HUB shifts and end-game climbing.'
            : snapshot.mode === 'challenge'
              ? 'Solo timed scoring run. Rack up FUEL in your HUB and dock at the TOWER before the buzzer.'
              : 'Free run of the full 2:40 lifecycle without an opponent or a score target.'}
        </p>

        <div className="button-row">
          <button
            className="btn btn-primary"
            onClick={onRestart}
            type="button"
            data-testid="play-again"
          >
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
