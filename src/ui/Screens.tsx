import type { TeamPenalties } from '../game/penalties'
import type { GameMode, Snapshot, TeamId } from '../sim/types'
import { GAME_MODES, MODE_INFO } from '../sim/types'
import { AI_DIFFICULTY_ORDER, AI_TUNING, type AiDifficulty } from '../sim/ai'
import { ROBOT_SPECS, getRobotSpec } from '../robots/specs'
import { RANKING_POINTS, type RankingPointStatus, type ScoreBreakdown } from '../sim/presentation'
import { openingRise, shootingBand } from '../sim/ballistics'

const CONTROL_ROWS: Array<[string, string]> = [
  ['W / S', 'Drive forward / reverse'],
  ['A / D', 'Strafe left / right'],
  ['Q / E', 'Rotate counter-clockwise / clockwise'],
  ['F', 'Spin up the flywheel and fire'],
  ['C', 'Cycle chase / strategic / onboard / driver station'],
  ['H', 'Controls reference sheet'],
  ['R', 'Reset to the starting line'],
  ['Space', 'Emergency stop'],
  ['Esc', 'Pause / resume'],
  ['G / M', 'Grid / arena audio'],
]

function BreakdownRow({
  label,
  detail,
  value,
}: {
  label: string
  detail: string
  value: number
}) {
  return (
    <div className="breakdown-row">
      <span>{label}</span>
      <small>{detail}</small>
      <strong>{value}</strong>
    </div>
  )
}

function AllianceBreakdown({
  team,
  breakdown,
  fouls,
}: {
  team: TeamId
  breakdown: ScoreBreakdown
  fouls: TeamPenalties
}) {
  return (
    <div className={`breakdown-card breakdown-${team}`}>
      <header>
        <span className="breakdown-dot" aria-hidden="true" />
        {team.toUpperCase()} ALLIANCE
      </header>
      <BreakdownRow
        label="AUTO FUEL"
        detail={`${breakdown.autoFuel} × 1 pt`}
        value={breakdown.autoPoints}
      />
      <BreakdownRow
        label="TELEOP FUEL"
        detail={`${breakdown.teleopFuel} × 1 pt`}
        value={breakdown.teleopPoints}
      />
      <BreakdownRow label="TOWER" detail="climb award" value={breakdown.towerPoints} />
      <BreakdownRow
        label="PENALTY POINTS"
        detail={`${fouls.minor} MIN · ${fouls.major} MAJ by the opponent`}
        value={breakdown.foulPoints}
      />
      <div className="breakdown-fouls">
        <span>
          FOULS COMMITTED {fouls.minor} MIN · {fouls.major} MAJ
        </span>
        <span>{fouls.pointsAgainst} PTS HANDED OVER</span>
        {fouls.yellowCards > 0 ? (
          <span className="card-chip is-yellow">YELLOW CARD</span>
        ) : null}
        {fouls.redCards > 0 ? <span className="card-chip is-red">RED CARD</span> : null}
      </div>
      <div className="breakdown-total">
        <span>TOTAL</span>
        <strong>{breakdown.total}</strong>
      </div>
    </div>
  )
}

function RankingChip({
  id,
  label,
  achieved,
  value,
}: {
  id: string
  label: string
  achieved: boolean
  value: string
}) {
  return (
    <span
      className={`rank-chip ${achieved ? 'is-earned' : ''}`}
      data-testid={`rank-${id}`}
      title={`${label} ranking point`}
    >
      <strong>{label}</strong>
      <small>{value}</small>
    </span>
  )
}

/** ENERGIZED / SUPERCHARGED / TRAVERSAL progress, per Table 6-4. */
function RankingStrip({ team, ranking }: { team: TeamId; ranking: RankingPointStatus }) {
  return (
    <div className={`ranking-card ranking-${team}`}>
      <header>
        <span className="breakdown-dot" aria-hidden="true" />
        {team.toUpperCase()} RANKING POINTS
      </header>
      <div className="ranking-chips">
        <RankingChip
          id={`energized-${team}`}
          label="ENERGIZED"
          achieved={ranking.energized}
          value={
            ranking.energized
              ? `${RANKING_POINTS.energizedFuel} FUEL`
              : `${Math.max(0, RANKING_POINTS.energizedFuel - ranking.fuel)} FUEL TO GO`
          }
        />
        <RankingChip
          id={`supercharged-${team}`}
          label="SUPERCHARGED"
          achieved={ranking.supercharged}
          value={
            ranking.supercharged
              ? `${RANKING_POINTS.superchargedFuel} FUEL`
              : `${Math.max(0, RANKING_POINTS.superchargedFuel - ranking.fuel)} FUEL TO GO`
          }
        />
        <RankingChip
          id={`traversal-${team}`}
          label="TRAVERSAL"
          achieved={ranking.traversal}
          value={
            ranking.traversal
              ? `${RANKING_POINTS.traversalTowerPoints} TWR`
              : `${Math.max(0, RANKING_POINTS.traversalTowerPoints - ranking.towerPoints)} TWR TO GO`
          }
        />
      </div>
    </div>
  )
}

export function LoadingScreen() {
  return (
    <div className="screen">
      <div className="screen-card loading-card">
        <div className="spinner" />
        <p className="eyebrow">BUILDING THE FIELD</p>
        <h2>SPINNING UP THE ARENA</h2>
        <p className="muted">Loading Rapier physics, the REBUILT field and 240 FUEL…</p>
        <div className="loading-bar">
          <span />
        </div>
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
  const timing = snapshot.game.timing
  const schedule = snapshot.shiftSchedule
  const autoLabel = (team: TeamId) => (team === 'red' ? 'RED' : 'BLUE')
  const band = shootingBand(
    spec.shooterExitSpeedMs,
    openingRise(snapshot.game.hub.openingHeightM),
    spec.muzzleOffsetM,
  )

  return (
    <div className="screen">
      <div className="screen-card start-card">
        <div className="start-grid">
          <div className="hero-main">
            <p className="eyebrow">
              FRC {snapshot.game.season} · {snapshot.game.name} · UNOFFICIAL SIMULATOR
            </p>
            <h1>
              REBUILT
              <span className="title-accent">FIELD</span>
            </h1>
            <p className="lead">
              A full 2:40 REBUILT match in your browser. Pick a role — a 50-FUEL dumper, a
              30-FUEL turret bot or a fast 15-FUEL cycler — collect yellow FUEL, score it through
              the HUB opening while your lights are on, and dock at the TOWER before the buzzer.
            </p>

            <div className="hero-facts">
              <div>
                <span>MATCH</span>
                <strong>2:40</strong>
              </div>
              <div>
                <span>AUTO</span>
                <strong>0:{String(timing.autoS).padStart(2, '0')}</strong>
              </div>
              <div>
                <span>SHIFTS</span>
                <strong>
                  {timing.shifts} × 0:{timing.shiftS}
                </strong>
              </div>
              <div>
                <span>END GAME</span>
                <strong>0:{timing.endgameS}</strong>
              </div>
            </div>

            <div className="scoring-strip">
              <span className="score-chip fuel">FUEL 1 PT</span>
              <span className="score-chip">AUTO TOWER 15</span>
              <span className="score-chip">TOWER 10 / 20 / 30</span>
              <span className="score-chip dim">INACTIVE HUB 0</span>
            </div>

            <p className="shoot-note">
              <strong>AUTO:</strong> the first 20 seconds are a scripted autonomous run — the robot
              drives itself, scores its preloaded FUEL and starts collecting while driver input is
              locked. Control passes to you at TRANSITION.
            </p>
            <p className="shoot-note">
              <strong>SHOOTING:</strong> hold F to spin the flywheel up. The launcher fires
              anywhere inside the painted band around your own HUB —{' '}
              <strong>
                {band.minM.toFixed(1)}–{band.maxM.toFixed(1)} m
              </strong>{' '}
              for this robot — and the hood has to be pointed at the opening. The HUB only takes FUEL
              launched from your own ALLIANCE ZONE: from the middle of the field the rim glass turns
              the piece away and the launch still costs a MAJOR FOUL. Close to the HUB the wheel
              throttles down so the ball still drops through the opening instead of sailing over it;
              only a shot from beyond the band is locked out. A drum dumper keeps throwing
              four-FUEL volleys on its own cycle for as long as you hold the trigger, so you can
              empty a 50-FUEL hopper while the swerve modules keep you lined up.
            </p>
            <p className="shoot-note staging-note">
              <strong>STAGING:</strong> 24 FUEL start in each DEPOT, 24 in each OUTPOST chute and 192
              in the neutral-zone corral, with 8 of those preloaded in your hopper — scaled from
              the official 504-piece field. Every FUEL you score drops into the HUB, is counted,
              then falls out of one of its four neutral-zone exits and rolls back into play.
            </p>

            <div className="match-flow">
              <div className="match-flow-head">
                <span className="eyebrow">HOW A MATCH RUNS</span>
                <p>
                  HUBs do not all stay lit. The alliance that scored more FUEL in AUTO has its HUB
                  go dark first, then the lights alternate every 25-second shift.
                </p>
              </div>
              <div className="flow-grid">
                <article className="flow-card flow-auto">
                  <span className="flow-time">0:00 — 0:{String(timing.autoS).padStart(2, '0')}</span>
                  <strong>AUTONOMOUS</strong>
                  <p>Both HUBs lit. AUTO FUEL decides who goes dark first: the higher AUTO total loses Shift 1.</p>
                  <span className="flow-hub hub-both">BOTH HUBS</span>
                </article>
                <article className="flow-card flow-transition">
                  <span className="flow-time">
                    AUTO END → 0:{timing.transitionS} TRANSITION
                  </span>
                  <strong>TRANSITION</strong>
                  <p>Three bells. Both HUBs stay lit while a white chase marks the HUB that goes dark in Shift 1.</p>
                  <span className={`flow-hub hub-${snapshot.autoWinner}`}>
                    {snapshot.status === 'ready'
                      ? 'SET BY AUTO FUEL'
                      : `${autoLabel(snapshot.autoWinner)} HUB DARK NEXT`}
                  </span>
                </article>
                <article className="flow-card flow-shifts">
                  <span className="flow-time">
                    {timing.shifts} × 0:{timing.shiftS} = 1:40
                  </span>
                  <strong>ALLIANCE SHIFTS</strong>
                  <p>One HUB lit, one dark. Lights pulse for 3 seconds before each change. Dark HUB scores nothing.</p>
                  <span className="flow-hub hub-alternate">
                    {schedule.map((team) => autoLabel(team).slice(0, 1)).join(' → ')}
                  </span>
                </article>
                <article className="flow-card flow-endgame">
                  <span className="flow-time">FINAL 0:{timing.endgameS}</span>
                  <strong>END GAME</strong>
                  <p>Steam whistle. Both HUBs lit. Hold still in your TOWER zone to score the mid-rung climb.</p>
                  <span className="flow-hub hub-both">BOTH + CLIMB</span>
                </article>
              </div>
            </div>
          </div>

          <aside className="start-side">
            <div className="robot-card selected-robot">
              <div className="robot-card-top">
                <span className="eyebrow">SELECTED ROBOT</span>
                <span className="badge">{spec.drivetrain.toUpperCase()}</span>
                <span className="badge role">{spec.role}</span>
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
                  <span>SHOT SPEED</span>
                  <strong>{spec.shooterExitSpeedMs.toFixed(1)} m/s</strong>
                </div>
                <div>
                  <span>SPIN-UP</span>
                  <strong>{spec.shooterSpinUpS.toFixed(2)} s</strong>
                </div>
                <div>
                  <span>FEED RATE</span>
                  <strong>
                    {(spec.volley / spec.shotIntervalS).toFixed(1)}/s
                  </strong>
                </div>
                <div>
                  <span>VOLLEY</span>
                  <strong>{spec.volley} FUEL</strong>
                </div>
                <div>
                  <span>TURRET</span>
                  <strong>
                    {spec.turret
                      ? `±${Math.round((spec.turretHalfRangeRad * 180) / Math.PI)}°`
                      : 'Fixed'}
                  </strong>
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
                  <span>BEST SCORE</span>
                  <strong>{stats?.bestScore ?? 0}</strong>
                </div>
                <div>
                  <span>BEST CHALLENGE</span>
                  <strong>{stats?.bestChallengeScore ?? 0}</strong>
                </div>
              </div>
              <p className="fineprint-inline">Saved in this browser only.</p>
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

        <section className="setup">
          <div className="setup-left">
          <div className="select-block mode-block">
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

          <div className="select-block robot-block">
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

          {modeInfo.needsOpponent ? (              <div className="select-block ai-block">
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
          </div>

          <div className="start-actions">
            <button
              className="btn btn-primary btn-start"
              onClick={onStart}
              type="button"
              data-testid="start-match"
            >
              START {modeInfo.label}
              <span aria-hidden="true"> →</span>
            </button>
            <p className="start-note">
              {modeInfo.blurb} A 3-second field-ready countdown starts every match.
            </p>
          </div>
        </section>

        <p className="fineprint">
          Fan-made, unofficial approximation of the 2026 FIRST Robotics Competition game REBUILT.
          Not affiliated with FIRST. Field dimensions follow the 2026 Game Manual (arena §5, game
          details §6), but scoring, FUEL quantity, climbing and the AI are simplified for playable
          browser simulation.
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

  const red = snapshot.breakdown.red
  const blue = snapshot.breakdown.blue
  const margin = Math.abs(red.total - blue.total)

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
            <small>
              {red.autoFuel} AUTO FUEL · {red.teleopFuel} TELEOP · {red.towerPoints} TOWER
            </small>
          </div>
          <span className="result-vs">:</span>
          {snapshot.mode === 'match' ? (
            <div className="result-team blue">
              <span>BLUE ALLIANCE</span>
              <strong>{snapshot.blueScore}</strong>
              <small>
                {blue.autoFuel} AUTO FUEL · {blue.teleopFuel} TELEOP · {blue.towerPoints} TOWER
              </small>
            </div>
          ) : snapshot.mode === 'challenge' ? (
            <div className="result-team target">
              <span>CHALLENGE TARGET</span>
              <strong>{target}</strong>
              <small>{targetMet ? 'TARGET BEATEN' : 'TARGET MISSED'}</small>
            </div>
          ) : (
            <div className="result-team target">
              <span>FUEL SCORED</span>
              <strong>{snapshot.redFuel}</strong>
              <small>FREE PRACTICE</small>
            </div>
          )}
        </div>

        <div className="breakdown-grid">
          <AllianceBreakdown team="red" breakdown={red} fouls={snapshot.penalties.red} />
          {snapshot.mode === 'match' ? (
            <AllianceBreakdown team="blue" breakdown={blue} fouls={snapshot.penalties.blue} />
          ) : (
            <div className="breakdown-card breakdown-summary">
              <header>MATCH SUMMARY</header>
              <div className="summary-row">
                <span>AUTO WINNER</span>
                <strong className={`summary-${snapshot.autoWinner}`}>
                  {snapshot.autoWinner.toUpperCase()} ALLIANCE
                </strong>
              </div>
              <div className="summary-row">
                <span>SHIFT 1 LIGHTS</span>
                <strong>{snapshot.shiftSchedule[0]?.toUpperCase()} HUB</strong>
              </div>
              <div className="summary-row">
                <span>FUEL ON FIELD</span>
                <strong>{snapshot.fuelOnField}</strong>
              </div>
              <div className="breakdown-total">
                <span>FUEL SCORED</span>
                <strong>{snapshot.redFuel}</strong>
              </div>
            </div>
          )}
        </div>

        <div className="ranking-grid" data-testid="ranking-points">
          <RankingStrip team="red" ranking={snapshot.ranking.red} />
          {snapshot.mode === 'match' ? (
            <RankingStrip team="blue" ranking={snapshot.ranking.blue} />
          ) : null}
        </div>

        <div className="result-stats">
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
          <div>
            <span>MARGIN</span>
            <strong>{snapshot.mode === 'match' ? margin : '—'}</strong>
          </div>
        </div>

        <p className="muted result-note">
          {snapshot.mode === 'match'
            ? margin === 0
              ? 'Dead even. Real REBUILT matches are decided by FUEL in the HUB and TOWER climbs.'
              : `${margin} point${margin === 1 ? '' : 's'} decided it.`
            : snapshot.mode === 'challenge'
              ? 'Solo timed scoring run. Beat the target by feeding the active HUB and climbing late.'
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
  onControls,
}: {
  onResume: () => void
  onReset: () => void
  onControls?: () => void
}) {
  return (
    <div className="screen screen-dim">
      <div className="screen-card pause-card">
        <p className="eyebrow">SIMULATION HELD</p>
        <h2>PAUSED</h2>
        <p className="muted">
          Physics and the match clock are frozen. Resume to keep driving — the game also pauses
          itself when the window loses focus.
        </p>
        <div className="pause-keys">
          <span className="key">Esc</span> resume
          <span className="key">F</span> launch
          <span className="key">H</span> controls
          <span className="key">Space</span> e-stop
        </div>
        <div className="button-row">
          <button className="btn btn-primary" onClick={onResume} type="button">
            RESUME
          </button>
          {onControls ? (
            <button className="btn" onClick={onControls} type="button" data-testid="pause-controls">
              CONTROLS
            </button>
          ) : null}
          <button className="btn" onClick={onReset} type="button">
            RESET ROBOT
          </button>
        </div>
      </div>
    </div>
  )
}
