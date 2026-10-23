import type { Snapshot } from '../sim/types'
import { formatSpeed } from '../lib/format'

function statusLabel(snapshot: Snapshot): string {
  if (snapshot.estop) return 'E-STOP'
  switch (snapshot.status) {
    case 'ready':
      return 'READY'
    case 'running':
      return 'LIVE'
    case 'paused':
      return 'PAUSED'
    case 'finished':
      return 'COMPLETE'
    default:
      return 'LOADING'
  }
}

function statusClass(snapshot: Snapshot): string {
  if (snapshot.estop) return 'status-pill is-estop'
  if (snapshot.status === 'paused') return 'status-pill is-paused'
  if (snapshot.status === 'running') return 'status-pill is-live'
  return 'status-pill'
}

export function Hud({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="hud">
      <header className="hud-top">
        <div className="alliance-block">
          <div className="alliance-chip">
            <span className="alliance-dot" />
            RED ALLIANCE
          </div>
          <div className="robot-line">
            <strong>{snapshot.robotName}</strong>
            <span className="muted"> · {snapshot.robotId.includes('tank') ? 'TANK' : 'SWERVE'}</span>
          </div>
          <div className="opponent-line">
            {snapshot.aiCount > 0
              ? `VS ${snapshot.aiCount} AI · ${snapshot.difficulty}`
              : `${snapshot.modeLabel} · SOLO`}
          </div>
        </div>

        <div className="score-block">
          <div className="score-team red">
            <span className="score-label">RED</span>
            <span className="score-value" data-testid="red-score">
              {snapshot.redScore}
            </span>
          </div>
          <div className="clock-block">
            <span className="clock" data-testid="clock">
              {snapshot.timeLabel}
            </span>
            <span className="phase">{snapshot.phaseLabel}</span>
          </div>
          {snapshot.opponentPresent ? (
            <div className="score-team blue">
              <span className="score-value" data-testid="blue-score">
                {snapshot.blueScore}
              </span>
              <span className="score-label">BLUE</span>
            </div>
          ) : snapshot.mode === 'challenge' ? (
            <div className="score-team target">
              <span className="score-label">TARGET</span>
              <span className="score-value target-value">{snapshot.scoreLimit}</span>
            </div>
          ) : null}
        </div>

        <div className="status-block">
          <span className={statusClass(snapshot)} data-testid="status">
            {statusLabel(snapshot)}
          </span>
          <span className="fps" data-testid="fps">
            {snapshot.fps} FPS
          </span>
        </div>
      </header>

      <div className="toast-slot">
        {snapshot.message ? (
          <div className={`toast toast-${snapshot.messageTone}`}>{snapshot.message}</div>
        ) : null}
      </div>

      <div className="hud-bottom">
        <section className="panel controls-panel" aria-label="Controls">
          <h2>CONTROLS</h2>
          <div className="control-grid">
            <span className="key">W</span>
            <span>Forward</span>
            <span className="key">S</span>
            <span>Reverse</span>
            <span className="key">A</span>
            <span>Strafe left</span>
            <span className="key">D</span>
            <span>Strafe right</span>
            <span className="key">Q</span>
            <span>Rotate CCW</span>
            <span className="key">E</span>
            <span>Rotate CW</span>
            <span className="key">F</span>
            <span>Launch FUEL</span>
            <span className="key">R</span>
            <span>Reset robot</span>
            <span className="key">Space</span>
            <span>E-stop</span>
            <span className="key">Esc</span>
            <span>Pause</span>
            <span className="key">G</span>
            <span>Grid</span>
          </div>
        </section>

        <section className="panel telemetry-panel" aria-label="Telemetry">
          <h2>TELEMETRY</h2>
          <div className="telemetry-row">
            <span>SPEED</span>
            <strong data-testid="speed">{formatSpeed(snapshot.speedMs)} m/s</strong>
          </div>
          <div className="telemetry-row">
            <span>HEADING</span>
            <strong data-testid="heading">{snapshot.headingDeg}°</strong>
          </div>
          <div className="telemetry-row">
            <span>POSITION</span>
            <strong data-testid="position">
              {snapshot.x.toFixed(2)}, {snapshot.z.toFixed(2)} m
            </strong>
          </div>
          <div className="telemetry-row">
            <span>FUEL HELD</span>
            <strong data-testid="fuel">
              {snapshot.held} / {snapshot.capacity}
            </strong>
          </div>
          <div className="telemetry-row">
            <span>FUEL SCORED</span>
            <strong data-testid="fuel-scored">{snapshot.redFuel}</strong>
          </div>
          <div className="hub-status">
            <span className={`hub-dot ${snapshot.hubActive.red ? 'active' : ''}`} /> RED HUB
            <span className={`hub-dot ${snapshot.hubActive.blue ? 'active' : ''}`} /> BLUE HUB
          </div>
          {snapshot.climbProgress > 0 ? (
            <div className="climb-meter">
              <span>CLIMB</span>
              <div className="climb-track">
                <div
                  className="climb-fill"
                  style={{ width: `${Math.round(snapshot.climbProgress * 100)}%` }}
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
