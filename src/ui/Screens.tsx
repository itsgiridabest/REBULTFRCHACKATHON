import type { Snapshot } from '../sim/types'

const CONTROL_ROWS: Array<[string, string]> = [
  ['W / S', 'Drive forward / reverse'],
  ['A / D', 'Strafe left / right'],
  ['Q / E', 'Rotate counter-clockwise / clockwise'],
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
}: {
  snapshot: Snapshot
  onStart: () => void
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
              Drive a swerve robot on a browser-scale REBUILT field. Collect FUEL, score in the
              HUB, and climb the TOWER before the clock runs out.
            </p>
            <ul className="feature-list">
              <li>
                <span className="feature-index">01</span> Fixed-step physics with real collisions
              </li>
              <li>
                <span className="feature-index">02</span> Acceleration-limited swerve drivetrain
              </li>
              <li>
                <span className="feature-index">03</span> {snapshot.game.field.lengthM.toFixed(2)} m ×{' '}
                {snapshot.game.field.widthM.toFixed(2)} m field, built from the 2026 manual
              </li>
            </ul>
            <button className="btn btn-primary" onClick={onStart} type="button">
              ENTER THE FIELD
              <span aria-hidden="true"> →</span>
            </button>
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
