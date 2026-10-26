import type { TeamPenalties } from '../game/penalties'
import { hubStatusLabel, type HubLightState } from '../sim/presentation'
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
  close: 'CLOSE RANGE',
  good: 'IN RANGE',
  far: 'TOO FAR',
}

const CAMERA_LABEL: Record<CameraMode, string> = {
  chase: 'CHASE',
  strategic: 'STRATEGIC',
  onboard: 'ONBOARD',
  driver: 'DRIVER STN',
}


/** Every shortcut the simulation listens for, in one reference sheet. */
const CONTROL_ROWS: Array<[string, string]> = [
  ['W / S', 'Drive forward / reverse'],
  ['A / D', 'Strafe left / right'],
  ['Q / E', 'Rotate the chassis'],
  ['F', 'Spin the flywheel and launch FUEL'],
  ['C', 'Chase / strategic / onboard / driver station camera'],
  ['H', 'This controls sheet'],
  ['R', 'Reset to the starting line'],
  ['Space', 'Emergency stop'],
  ['G', 'Development grid'],
  ['M', 'Arena audio'],
  ['Esc', 'Pause, or close this sheet'],
]

function clockLabel(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/**
 * The one line a driver needs next to the clock: how long is left in the current
 * period and what happens when it ends.
 */
function periodCountdown(snapshot: Snapshot): { label: string; value: string } {
  const segment = snapshot.timeline[snapshot.timelineProgress.segmentIndex]
  if (!segment) return { label: '', value: '' }
  const remaining = segment.seconds - snapshot.timelineProgress.elapsed
  const value = clockLabel(remaining)
  switch (segment.kind) {
    case 'auto':
      return { label: 'TELEOP IN', value }
    case 'transition':
      return { label: 'SHIFT 1 IN', value }
    case 'shift':
      return { label: 'SHIFT CHANGE IN', value }
    case 'endgame':
      return { label: 'MATCH ENDS IN', value }
    default:
      return { label: 'CLOCK', value }
  }
}

/**
 * G407 is the one rule a driver trips over the most: a launch only counts as a
 * legal attempt while the bumpers are in the ALLIANCE ZONE, so the trigger
 * readout says so before the referee does.
 */
function shooterReadout(shooter: ShotStatus): string {
  if (!shooter.legalZone) return 'OUTSIDE ALLIANCE ZONE'
  if (shooter.zone === 'far') return 'FIRE LOCKED · OUT OF RANGE'
  if (shooter.rpm < 0.8) return `SPIN UP ${Math.round(shooter.rpm * 100)}%`
  return shooter.aligned
    ? `${Math.round(shooter.rpm * 100)}% · ON TARGET`
    : `TURN TO HUB · ${Math.round(shooter.rpm * 100)}%`
}

/**
 * Fouls committed by one alliance, with the penalty points it handed over. The
 * manual's terms are MINOR FOUL and MAJOR FOUL (§6.6) — never "tech foul".
 */
function FoulLine({
  team,
  penalties,
  foulPoints,
}: {
  team: TeamId
  penalties: TeamPenalties
  foulPoints: number
}) {
  return (
    <span className="score-fouls" data-testid={`fouls-${team}`}>
      <span>
        {penalties.minor} MIN · {penalties.major} MAJ
      </span>
      {foulPoints > 0 ? <span className="foul-points">{foulPoints} FOUL PTS</span> : null}
      {penalties.redCards > 0 ? (
        <span className="card-chip is-red">RED CARD</span>
      ) : penalties.yellowCards > 0 ? (
        <span className="card-chip is-yellow">YELLOW CARD</span>
      ) : null}
    </span>
  )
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
      <span className="hub-lamp-state">{hubStatusLabel(state)}</span>
      <span className="hub-lamp-meta">
        {fuel} FUEL · {tower} TOWER · {score} PTS
      </span>
    </div>
  )
}

export function Hud({
  snapshot,
  onCloseControls,
}: {
  snapshot: Snapshot
  onCloseControls?: () => void
}) {
  const currentSegment = snapshot.timelineProgress.segmentIndex
  const redActive = snapshot.hubActive.red
  const blueActive = snapshot.hubActive.blue
  const countdown = snapshot.introRemaining > 0 ? Math.ceil(snapshot.introRemaining) : 0
  const myHub = snapshot.team
  const myHubActive = snapshot.hubActive[myHub]
  const myHubState = hubStatusLabel(snapshot.hubLights[myHub])
  const full = snapshot.held >= snapshot.capacity
  const period = periodCountdown(snapshot)
  const shooterReady = snapshot.shooter.zone === 'good' && snapshot.shooter.aligned
  // Only nag during a live match: before the countdown ends both HUBs are off.
  const live = snapshot.status === 'running' && snapshot.introRemaining === 0
  const hint = !live
    ? ''
    : !snapshot.shooter.legalZone && snapshot.held > 0
      ? 'OUTSIDE YOUR ALLIANCE ZONE — A SHOT HERE IS A MAJOR FOUL'
      : !myHubActive
        ? 'YOUR HUB IS DARK — HOLD FUEL UNTIL THE SHIFT FLIPS'
        : snapshot.shooter.zone === 'far' && snapshot.held > 0
          ? 'FIRE LOCKED — DRIVE INSIDE THE PAINTED BAND'
          : full
            ? 'HOPPER FULL — LINE UP ON YOUR HUB'
            : ''
  const toasts =
    snapshot.toasts && snapshot.toasts.length > 0
      ? snapshot.toasts
      : snapshot.message
        ? [{ id: 0, text: snapshot.message, tone: snapshot.messageTone }]
        : []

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
              <span className="muted">{snapshot.drivetrain.toUpperCase()}</span>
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
              <FoulLine
                team="red"
                penalties={snapshot.penalties.red}
                foulPoints={snapshot.foulPoints.red}
              />
            </div>

            <div className="clock-stack">
              <div className="phase-badge">{snapshot.phaseLabel}</div>
              {snapshot.reviewing ? (
                <div className="review-block" data-testid="match-review">
                  <span className="review-icon" aria-hidden="true">
                    !
                  </span>
                  MATCH UNDER REVIEW
                </div>
              ) : (
                <span className="clock" data-testid="clock">
                  {snapshot.timeLabel}
                </span>
              )}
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
                <FoulLine
                  team="blue"
                  penalties={snapshot.penalties.blue}
                  foulPoints={snapshot.foulPoints.blue}
                />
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
          <span
            className={`fps quality-${snapshot.quality ?? 0}`}
            data-testid="fps"
            title={`Graphics level ${(snapshot.quality ?? 0) + 1} of 3`}
          >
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

      <div className="toast-slot" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`}>
            {toast.text}
          </div>
        ))}
      </div>

      {/* The four things a driver should never have to hunt for. */}
      <div className="pilot-strip" aria-label="Driver readout">
        <div className={`pilot-cell hopper ${full ? 'is-full' : ''}`}>
          <span className="pilot-label">HOPPER</span>
          <div
            className="hopper-meter"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={snapshot.capacity}
            aria-valuenow={snapshot.held}
            aria-label="FUEL in hopper"
          >
            <div
              className="hopper-fill"
              style={{ width: `${Math.round((snapshot.held / Math.max(1, snapshot.capacity)) * 100)}%` }}
            />
          </div>
          <strong className="pilot-value">
            {snapshot.held}
            <small>/{snapshot.capacity}</small>
          </strong>
          {full ? <span className="pilot-flag">FULL</span> : null}
        </div>
        <div className={`pilot-cell your-hub ${myHubActive ? 'is-active' : 'is-dark'}`}>
          <span className="pilot-label">YOUR HUB</span>
          <strong className="pilot-value">{myHubState}</strong>
        </div>
        <div className="pilot-cell period">
          <span className="pilot-label">{period.label}</span>
          <strong className="pilot-value">{period.value}</strong>
        </div>
        <div className={`pilot-cell shooter ${shooterReady ? 'is-ready' : ''}`}>
          <span className="pilot-label">SHOOTER</span>
          <strong className="pilot-value">{shooterReadout(snapshot.shooter)}</strong>
        </div>
        {hint ? <p className="pilot-hint">{hint}</p> : null}
      </div>

      {snapshot.controlsOpen ? (
        <div className="controls-overlay" role="dialog" aria-label="Controls reference">
          <div className="controls-card">
            <header>
              <span className="eyebrow">CONTROL REFERENCE</span>
              <button
                type="button"
                className="btn btn-ghost controls-close"
                onClick={onCloseControls}
                data-testid="close-controls"
              >
                CLOSE <span className="key">ESC</span>
              </button>
            </header>
            <dl className="controls-overlay-grid">
              {CONTROL_ROWS.map(([key, action]) => (
                <div className="controls-overlay-row" key={key}>
                  <dt className="key">{key}</dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
            <div className="controls-penalties" data-testid="penalty-reference">
              <span className="eyebrow">PENALTIES · §6.6</span>
              <p className="penalty-values">
                MINOR FOUL <strong>5 PTS</strong> · MAJOR FOUL <strong>15 PTS</strong> — every
                penalty point goes to the other alliance.
              </p>
              <ul className="penalty-rules">
                <li>
                  <span className="key">G403</span> No complete CENTER LINE crossing in AUTO.
                </li>
                <li>
                  <span className="key">G407</span> Shoot only while your bumpers are in your
                  ALLIANCE ZONE.
                </li>
                <li>
                  <span className="key">G418</span> No pinning an opponent for more than 3 s.
                </li>
                <li>
                  <span className="key">G420</span> No contact with a TOWER-protected robot in the
                  final 30 s.
                </li>
                <li>
                  <span className="key">G416</span> No deliberate ramming: a MAJOR FOUL plus a
                  YELLOW CARD.
                </li>
              </ul>
            </div>
            <p className="controls-footnote">
              AUTO locks driver input for the first 20 seconds; control returns at TRANSITION.
              The match keeps running while this sheet is open.
            </p>
          </div>
        </div>
      ) : null}

      <footer className="hud-bottom">
        <section className="panel controls-panel" aria-label="Controls">
          <h2>CONTROLS · H</h2>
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
                {snapshot.shooter.zone === 'far'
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
