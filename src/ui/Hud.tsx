import type { HubLightState } from '../sim/presentation'
import type { CameraMode, ShotStatus, Snapshot, TeamId } from '../sim/types'
import { formatSpeed } from '../lib/format'

function statusLabel(snapshot: Snapshot): string {
  if (snapshot.estop) return 'E-STOP'
  switch (snapshot.status) {
    case 'ready':
      return 'READY'
    case 'running':
      return snapshot.introRemaining > 0 ? 'STAGING' : 'LIVE'
    case 'paused':
      return 'PAUSED'
    case 'finished':
      return 'FINAL'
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

const ZONE_LABEL: Record<ShotStatus['zone'], string> = {
  close: 'TOO CLOSE',
  good: 'IN RANGE',
  far: 'TOO FAR',
}

const CAMERA_LABEL: Record<CameraMode, string> = {
  chase: 'CHASE',
  driver: 'DRIVER STN',
  onboard: 'ONBOARD',
}

const LIGHT_LABEL: Record<HubLightState, string> = {
  active: 'ACTIVE',
  warning: 'CLOSING',
  chase: 'SHIFT 1 OFF',
  off: 'OFF',
}

function HubLamp({
  team,
  state,
  active,
  score,
  fuel,
  tower,
}: {
  team: TeamId
  state: HubLightState
  active: boolean
  score: number
  fuel: number
  tower: number
}) {
  return (
    <div className={`hub-lamp hub-${team} lamp-${state} ${active ? 'is-active' : ''}`}>
      <span className="hub-lamp-dot" aria-hidden="true" />
      <span className="hub-lamp-team">{team.toUpperCase()} HUB</span>
      <span className="hub-lamp-state">{LIGHT_LABEL[state]}</span>
      <span className="hub-lamp-meta">
        {fuel} FUEL · {tower} TOWER · {score} PTS
      </span>
    </div>
  )
}

export function Hud({ snapshot }: { snapshot: Snapshot }) {
  const currentSegment = snapshot.timelineProgress.segmentIndex
  const redActive = snapshot.hubActive.red
  const blueActive = snapshot.hubActive.blue
  const countdown = snapshot.introRemaining > 0 ? Math.ceil(snapshot.introRemaining) : 0

  return (
    <div className="hud">
      <header className="hud-top">
        <div className="hud-left">
          <div className="alliance-panel">
            <div className="alliance-chip">
              <span className="alliance-dot" aria-hidden="true" />
              RED ALLIANCE
            </div>
            <div className="robot-line">
              <strong>{snapshot.robotName}</strong>
              <span className="role-chip">{snapshot.robotRole}</span>
              <span className="muted">
                {snapshot.robotId.includes('tank') ? 'TANK' : 'SWERVE'}
              </span>
            </div>
            <div className="opponent-line">
              {snapshot.aiCount > 0
                ? `VS BLUE VECTOR · ${snapshot.difficulty}`
                : `${snapshot.modeLabel} · SOLO`}
            </div>
          </div>
        </div>

        <div className="broadcast">
          <div className="scoreboard">
            <div className={`team-score red ${redActive ? 'is-live' : ''}`}>
              <span className="team-tag">RED</span>
              <span key={snapshot.redScore} className="score-value score-pop" data-testid="red-score">
                {snapshot.redScore}
              </span>
              <span className="score-sub">
                {snapshot.redFuel} FUEL · {snapshot.towerPoints.red} TWR
              </span>
            </div>

            <div className="clock-stack">
              <div className="phase-badge">{snapshot.phaseLabel}</div>
              <span className="clock" data-testid="clock">
                {snapshot.timeLabel}
              </span>
              <div className="clock-caption">
                {snapshot.modeLabel} · {snapshot.gameName}
              </div>
            </div>

            {snapshot.opponentPresent ? (
              <div className={`team-score blue ${blueActive ? 'is-live' : ''}`}>
                <span className="team-tag">BLUE</span>
                <span key={snapshot.blueScore} className="score-value score-pop" data-testid="blue-score">
                  {snapshot.blueScore}
                </span>
                <span className="score-sub">
                  {snapshot.blueFuel} FUEL · {snapshot.towerPoints.blue} TWR
                </span>
              </div>
            ) : (
              <div className="team-score target">
                <span className="team-tag">TARGET</span>
                <span className="score-value target-value">
                  {snapshot.mode === 'challenge' ? snapshot.scoreLimit : '∞'}
                </span>
                <span className="score-sub">
                  {snapshot.mode === 'challenge'
                    ? snapshot.redScore >= snapshot.scoreLimit
                      ? 'BEATEN'
                      : `${Math.max(0, snapshot.scoreLimit - snapshot.redScore)} TO GO`
                    : 'FREE RUN'}
                </span>
              </div>
            )}
          </div>

          <div className="shift-rail" aria-label="Match timeline">
            {snapshot.timeline.map((segment, index) => {
              const state =
                index < currentSegment ? 'is-done' : index === currentSegment ? 'is-current' : ''
              const fill =
                index < currentSegment
                  ? 100
                  : index === currentSegment
                    ? Math.round(snapshot.timelineProgress.segmentFraction * 100)
                    : 0
              return (
                <div
                  key={segment.id}
                  className={`shift-segment ${state} hub-${segment.active}`}
                  style={{ flexGrow: segment.seconds }}
                  title={`${segment.label} · ${segment.seconds}s`}
                >
                  <span className="shift-segment-fill" style={{ width: `${fill}%` }} />
                  <span className="shift-segment-label">{segment.short}</span>
                  {segment.warning ? <span className="shift-segment-warning" /> : null}
                </div>
              )
            })}
          </div>
        </div>

        <div className="hud-right">
          <span className={statusClass(snapshot)} data-testid="status">
            {statusLabel(snapshot)}
          </span>
          <span className="fps" data-testid="fps">
            {snapshot.fps} FPS
          </span>              {snapshot.autoDriving ? (
                <span className="camera-chip is-auto" data-testid="auto-run">
                  AUTO RUN · INPUT LOCKED
                </span>
              ) : null}
              <span className="camera-chip">CAM {CAMERA_LABEL[snapshot.cameraMode]} · C</span>
          <span className={`audio-chip ${snapshot.muted ? 'is-muted' : ''}`}>
            {snapshot.muted ? 'AUDIO OFF' : 'AUDIO ON'} · M
          </span>
        </div>
      </header>

      {countdown > 0 ? (
        <div className="countdown-overlay" aria-live="assertive">
          <span className="countdown-eyebrow">FIELD READY</span>
          <span key={countdown} className="countdown-number" data-testid="countdown">
            {countdown}
          </span>
          <span className="countdown-caption">
            {snapshot.robotName} · {snapshot.modeLabel} · 2:40 MATCH
          </span>
        </div>
      ) : null}

      <div className="toast-slot">
        {snapshot.message ? (
          <div className={`toast toast-${snapshot.messageTone}`}>{snapshot.message}</div>
        ) : null}
      </div>

      <footer className="hud-bottom">
        <section className="panel controls-panel" aria-label="Controls">
          <h2>CONTROLS</h2>
          <div className="control-grid">
            <span className="key">W / S</span>
            <span>Drive</span>
            <span className="key">A / D</span>
            <span>Strafe</span>
            <span className="key">Q / E</span>
            <span>Rotate</span><span className="key">F</span><span>Launch (in band)</span>
            <span className="key">Space</span>
            <span>E-stop</span>
            <span className="key">R</span>
            <span>Reset</span>
            <span className="key">Esc</span>
            <span>Pause</span>
            <span className="key">C / G / M</span>
            <span>Camera / grid / audio</span>
          </div>
        </section>

        <section className="panel hub-panel" aria-label="HUB lights">
          <h2>HUB LIGHTS</h2>
          <div className="hub-lamp-row">
            <HubLamp
              team="red"
              state={snapshot.hubLights.red}
              active={redActive}
              score={snapshot.redScore}
              fuel={snapshot.redFuel}
              tower={snapshot.towerPoints.red}
            />
            <HubLamp
              team="blue"
              state={snapshot.hubLights.blue}
              active={blueActive}
              score={snapshot.blueScore}
              fuel={snapshot.blueFuel}
              tower={snapshot.towerPoints.blue}
            />
          </div>
          <p className="hub-hint">
            {snapshot.phase === 'transition'
              ? `${snapshot.autoWinner.toUpperCase()} won AUTO — its HUB goes inactive in Shift 1.`
              : snapshot.hubLights.red === 'warning' || snapshot.hubLights.blue === 'warning'
                ? 'HUB closing warning — 3 seconds before deactivation.'
                : snapshot.phase === 'endgame'
                  ? 'Both HUBs active. Dock at your TOWER to climb.'
                  : 'Only FUEL in a lit HUB scores. Lights pulse before a shift change.'}
          </p>
        </section>

        <section className="panel telemetry-panel" aria-label="Telemetry">
          <h2>TELEMETRY</h2>
          <div className="shooter-block" data-testid="shooter">
            <div className="shooter-head">
              <span>SHOOTER</span>
              <strong className={`shot-zone zone-${snapshot.shooter.zone}`}>
                {ZONE_LABEL[snapshot.shooter.zone]}
              </strong>
            </div>
            <div className="shooter-track">
              <div
                className={`shooter-fill ${snapshot.shooter.aligned ? 'is-aligned' : ''}`}
                style={{ width: `${Math.round(snapshot.shooter.rpm * 100)}%` }}
                data-testid="shooter-rpm"
              />
            </div>
            <div className="range-meter" aria-hidden="true">
              <span
                className="range-band"
                style={{
                  left: `${Math.min(100, (snapshot.shooter.minRangeM / 10) * 100)}%`,
                  width: `${Math.max(
                    0,
                    Math.min(100, (snapshot.shooter.maxRangeM / 10) * 100) -
                      Math.min(100, (snapshot.shooter.minRangeM / 10) * 100),
                  )}%`,
                }}
              />
              <span
                className={`range-marker ${snapshot.shooter.zone === 'good' ? 'is-good' : ''}`}
                style={{ left: `${Math.min(100, (snapshot.shooter.distanceM / 10) * 100)}%` }}
              />
            </div>
            <div className="shooter-meta">
              <span>{Math.round(snapshot.shooter.rpm * 100)}% FLYWHEEL</span>
              <span>
                {snapshot.shooter.distanceM.toFixed(1)} m · {Math.round(snapshot.shooter.angleDeg)}°
              </span>
              <span data-testid="shot-band">
                BAND {snapshot.shooter.minRangeM.toFixed(1)}–{snapshot.shooter.maxRangeM.toFixed(1)} m
              </span>
              <span data-testid="shot-feed">
                {snapshot.hasTurret ? `TURRET ${snapshot.turretDeg}°` : 'FIXED LAUNCHER'}
              </span>
              {snapshot.volley > 1 ? (
                <span data-testid="shot-volley">VOLLEY {snapshot.volley}</span>
              ) : null}
              <span
                className={
                  snapshot.shooter.zone === 'good' && snapshot.shooter.aligned
                    ? 'is-aligned'
                    : 'is-off'
                }
                data-testid="shot-align"
              >
                {snapshot.shooter.zone !== 'good'
                  ? 'FIRE LOCKED'
                  : snapshot.shooter.aligned
                    ? 'ON TARGET'
                    : 'TURN TO HUB'}
              </span>
            </div>
          </div>
          <div className="speed-row">
            <div className="telemetry-row">
              <span>SPEED</span>
              <strong data-testid="speed">{formatSpeed(snapshot.speedMs)} m/s</strong>
            </div>
            <div className="speed-track">
              <div
                className="speed-fill"
                style={{ width: `${Math.min(100, (snapshot.speedMs / 5.4) * 100)}%` }}
              />
            </div>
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
          <div className="held-bar" aria-hidden="true">
            <div
              className="held-fill"
              style={{ width: `${Math.round((snapshot.held / Math.max(1, snapshot.capacity)) * 100)}%` }}
            />
          </div>
          <div className="telemetry-row">
            <span>FUEL ON FIELD</span>
            <strong>{snapshot.fuelOnField}</strong>
          </div>
          <div className="telemetry-row">
            <span>FUEL SCORED</span>
            <strong data-testid="fuel-scored">{snapshot.redFuel}</strong>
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
      </footer>
    </div>
  )
}
