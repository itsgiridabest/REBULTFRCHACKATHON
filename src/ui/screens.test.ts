import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { REBUILT } from '../game/rebuilt'
import { MatchController } from '../game/match'
import {
  hubLightState,
  rankingPointStatus,
  scoreBreakdown,
  shiftSchedule,
  timelineFor,
  timelineProgress,
} from '../sim/presentation'
import type { Snapshot } from '../sim/types'
import { Hud } from './Hud'
import { LoadingScreen, PauseScreen, ResultsScreen, StartScreen } from './Screens'

const cleanPenalties = (): Snapshot['penalties'] => ({
  red: {
    committed: [],
    minor: 0,
    major: 0,
    pointsAgainst: 0,
    pointsFor: 0,
    yellowCards: 0,
    redCards: 0,
  },
  blue: {
    committed: [],
    minor: 0,
    major: 0,
    pointsAgainst: 0,
    pointsFor: 0,
    yellowCards: 0,
    redCards: 0,
  },
})

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  const match = new MatchController(REBUILT, true)
  match.start()
  const autoWinner = match.autoWinnerTeam
  const base: Snapshot = {
    status: 'ready',
    introRemaining: 0,
    estop: false,
    muted: false,
    speedMs: 0,
    headingDeg: 90,
    x: -5.35,
    z: -2.85,
    robotName: 'Turret',
    robotId: 'turret-swerve',
    robotRole: 'TURRET',
    drivetrain: 'swerve',
    hasTurret: true,
    turretDeg: 12,
    team: 'red',
    timeLabel: '2:40',
    phase: 'auto',
    phaseLabel: 'AUTO',
    redScore: 0,
    blueScore: 0,
    redFuel: 0,
    blueFuel: 0,
    held: 0,
    capacity: 30,
    volley: 1,
    autoDriving: false,
    hubActive: { red: true, blue: true },
    hubLights: {
      red: hubLightState('auto', 20, 'red', true, autoWinner),
      blue: hubLightState('auto', 20, 'blue', true, autoWinner),
    },
    autoWinner,
    shiftSchedule: shiftSchedule(autoWinner),
    shiftIndex: -1,
    timeline: timelineFor(REBUILT, autoWinner),
    timelineProgress: timelineProgress(REBUILT, 'auto', 20, autoWinner),
    breakdown: {
      red: scoreBreakdown(REBUILT, 0, 0, 0),
      blue: scoreBreakdown(REBUILT, 0, 0, 0),
    },
    fuelOnField: 240,
    mode: 'match',
    modeLabel: 'AI MATCH',
    message: 'FIELD READY',
    messageTone: 'info',
    outcome: 'in-progress',
    aiCount: 1,
    difficulty: 'NORMAL',
    climbProgress: 0,
    shooter: {
      rpm: 0.55,
      distanceM: 2.76,
      aligned: true,
      zone: 'good',
      aimErrorRad: 0.04,
      exitSpeedMs: 8.1,
      angleDeg: 31,
      minRangeM: 2.9,
      maxRangeM: 7.8,
      legalZone: true,
    },
    cameraMode: 'chase',
    fps: 60,
    gameName: 'REBUILT',
    game: REBUILT,
    scoreLimit: 0,
    autoFuel: { red: 0, blue: 0 },
    towerPoints: { red: 0, blue: 0 },
    foulPoints: { red: 0, blue: 0 },
    penalties: cleanPenalties(),
    reviewing: false,
    ranking: { red: rankingPointStatus(0, 0), blue: rankingPointStatus(0, 0) },
    opponentPresent: true,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      bestScore: 0,
      bestChallengeScore: 0,
    },
  }
  return { ...base, ...overrides }
}

const noop = () => undefined

describe('HUD and screens render', () => {
  it('renders the live HUD with scoreboard, timeline and telemetry', () => {
    const markup = renderToStaticMarkup(
      createElement(Hud, { snapshot: snapshot({ status: 'running' }) }),
    )
    expect(markup).toContain('data-testid="red-score"')
    expect(markup).toContain('data-testid="clock"')
    expect(markup).toContain('data-testid="speed"')
    expect(markup).toContain('shift-rail')
    expect(markup).toContain('RED HUB')
    expect(markup).toContain('BLUE HUB')
    expect(markup).toContain('TURRET')
    expect(markup).toContain('SWERVE')
    expect(markup).toContain('role-chip')
    expect(markup).toContain('data-testid="shot-feed"')
  })

  it('renders live shooter telemetry and the camera preset', () => {
    const markup = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          status: 'running',
          cameraMode: 'onboard',
          shooter: {
            rpm: 1,
            distanceM: 4.2,
            aligned: false,
            zone: 'good',
            aimErrorRad: 0.9,
            exitSpeedMs: 9.5,
            angleDeg: 72,
            minRangeM: 2.9,
            maxRangeM: 7.8,
            legalZone: true,
          },
        }),
      }),
    )
    expect(markup).toContain('data-testid="shooter"')
    expect(markup).toContain('data-testid="shooter-rpm"')
    expect(markup).toContain('100% FLYWHEEL')
    expect(markup).toContain('TURN TO HUB')
    expect(markup).toContain('IN RANGE')
    expect(markup).toContain('CAM ONBOARD')
    expect(markup).toContain('data-testid="shot-band"')
    expect(markup).toContain('BAND 2.9–7.8 m')

    // Outside the band the launcher is locked, whatever the heading.
    const locked = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          shooter: {
            rpm: 1,
            distanceM: 9.4,
            aligned: true,
            zone: 'far',
            aimErrorRad: 0.02,
            exitSpeedMs: 10.4,
            angleDeg: 46,
            minRangeM: 3.0,
            maxRangeM: 8.4,
            legalZone: true,
          },
        }),
      }),
    )
    expect(locked).toContain('TOO FAR')
    expect(locked).toContain('FIRE LOCKED')

    // A close shot is throttled, not locked: it still fires at the HUB.
    const close = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          shooter: {
            rpm: 0.7,
            distanceM: 1.2,
            aligned: true,
            zone: 'close',
            aimErrorRad: 0.03,
            exitSpeedMs: 6.1,
            angleDeg: 78,
            minRangeM: 0.6,
            maxRangeM: 8.4,
            legalZone: true,
          },
        }),
      }),
    )
    expect(close).toContain('CLOSE RANGE')
    expect(close).not.toContain('FIRE LOCKED')
    expect(close).toContain('ON TARGET')
  })

  it('flags the autonomous run and a drum volley', () => {
    const auto = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({ status: 'running', phase: 'auto', autoDriving: true, volley: 4 }),
      }),
    )
    expect(auto).toContain('data-testid="auto-run"')
    expect(auto).toContain('INPUT LOCKED')
    expect(auto).toContain('data-testid="shot-volley"')
    expect(auto).toContain('VOLLEY 4')

    // A single-barrel launcher and a teleop phase show neither chip.
    const teleop = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({ status: 'running', phase: 'shift1', autoDriving: false, volley: 1 }),
      }),
    )
    expect(teleop).not.toContain('data-testid="auto-run"')
    expect(teleop).not.toContain('data-testid="shot-volley"')
  })

  it('renders the field-ready countdown and the warning lamp state', () => {
    const countdown = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({ status: 'running', introRemaining: 2 }),
      }),
    )
    expect(countdown).toContain('data-testid="countdown"')
    expect(countdown).toContain('FIELD READY')

    const warning = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          status: 'running',
          phase: 'shift2',
          phaseLabel: 'SHIFT 2',
          hubLights: { red: 'warning', blue: 'off' },
          hubActive: { red: true, blue: false },
        }),
      }),
    )
    expect(warning).toContain('lamp-warning')
    expect(warning).toContain('CLOSING')
  })

  it('renders the start screen with the researched match flow', () => {
    const markup = renderToStaticMarkup(
      createElement(StartScreen, {
        snapshot: snapshot(),
        onStart: noop,
        mode: 'match',
        onMode: noop,
        robotId: 'turret-swerve',
        onRobot: noop,
        difficulty: 'normal',
        onDifficulty: noop,
      }),
    )
    expect(markup).toContain('HOW A MATCH RUNS')
    expect(markup).toContain('AUTONOMOUS')
    expect(markup).toContain('TRANSITION')
    expect(markup).toContain('ALLIANCE SHIFTS')
    expect(markup).toContain('END GAME')
    expect(markup).toContain('STAGING')
    expect(markup).toContain('24 FUEL start in each DEPOT')
    expect(markup).toContain('data-testid="start-match"')
  })

  it('renders the results breakdown for a finished match', () => {
    const finished = snapshot({
      status: 'finished',
      phase: 'complete',
      phaseLabel: 'COMPLETE',
      outcome: 'win',
      redScore: 46,
      blueScore: 31,
      redFuel: 26,
      blueFuel: 21,
      breakdown: {
        red: scoreBreakdown(REBUILT, 26, 9, 20),
        blue: scoreBreakdown(REBUILT, 21, 6, 10),
      },
      hubLights: { red: 'off', blue: 'off' },
    })
    const markup = renderToStaticMarkup(
      createElement(ResultsScreen, { snapshot: finished, onRestart: noop, onMenu: noop }),
    )
    expect(markup).toContain('data-testid="result-headline"')
    expect(markup).toContain('VICTORY')
    expect(markup).toContain('data-testid="results-score"')
    expect(markup).toContain('AUTO FUEL')
    expect(markup).toContain('TELEOP FUEL')
    expect(markup).toContain('TOWER')
  })

  it('stacks match notifications and falls back to the single legacy message', () => {
    const stacked = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          status: 'running',
          toasts: [
            { id: 1, text: 'SHIFT 2 — RED HUB ACTIVE', tone: 'info' },
            { id: 2, text: 'FUEL SCORED +1', tone: 'good' },
          ],
        }),
      }),
    )
    expect(stacked).toContain('SHIFT 2 — RED HUB ACTIVE')
    expect(stacked).toContain('FUEL SCORED +1')

    // A snapshot from an older producer only has `message`.
    const legacy = renderToStaticMarkup(
      createElement(Hud, { snapshot: snapshot({ status: 'running', message: 'FIELD READY' }) }),
    )
    expect(legacy).toContain('FIELD READY')
  })

  it('shows the driver strip: hopper, own HUB, period clock and shooter', () => {
    const running = snapshot({
      status: 'running',
      held: 12,
      capacity: 30,
      phase: 'shift2',
      phaseLabel: 'SHIFT 2',
      hubActive: { red: false, blue: true },
      hubLights: { red: 'off', blue: 'active' },
      timelineProgress: timelineProgress(REBUILT, 'shift2', 9, 'red'),
    })
    const markup = renderToStaticMarkup(createElement(Hud, { snapshot: running }))
    expect(markup).toContain('pilot-strip')
    expect(markup).toContain('HOPPER')
    expect(markup).toContain('12<small>/30</small>')
    expect(markup).toContain('YOUR HUB')
    expect(markup).toContain('SHIFT CHANGE IN')
    expect(markup).toContain('YOUR HUB IS DARK')

    // A full hopper is flagged so the driver knows to cycle back to the HUB.
    const full = renderToStaticMarkup(
      createElement(Hud, { snapshot: snapshot({ status: 'running', held: 30, capacity: 30 }) }),
    )
    expect(full).toContain('FULL')
    expect(full).toContain('HOPPER FULL')
  })

  it('opens the controls reference sheet', () => {
    const closed = renderToStaticMarkup(
      createElement(Hud, { snapshot: snapshot({ status: 'running', controlsOpen: false }) }),
    )
    expect(closed).not.toContain('CONTROL REFERENCE')

    const open = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({ status: 'paused', controlsOpen: true }),
        onCloseControls: noop,
      }),
    )
    expect(open).toContain('CONTROL REFERENCE')
    expect(open).toContain('data-testid="close-controls"')
    expect(open).toContain('Emergency stop')
  })

  it('shows fouls committed, penalty points and cards on the live scoreboard', () => {
    const penalties = cleanPenalties()
    penalties.red.minor = 1
    penalties.red.pointsAgainst = 5
    penalties.blue.major = 2
    penalties.blue.pointsAgainst = 30
    penalties.blue.yellowCards = 1
    const markup = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          status: 'running',
          foulPoints: { red: 30, blue: 5 },
          penalties,
        }),
      }),
    )
    expect(markup).toContain('data-testid="fouls-red"')
    expect(markup).toContain('data-testid="fouls-blue"')
    // Fouls are tracked against the alliance that committed them...
    expect(markup).toContain('1 MIN · 0 MAJ')
    expect(markup).toContain('0 MIN · 2 MAJ')
    // ...and the points are credited to the opponent.
    expect(markup).toContain('30 FOUL PTS')
    expect(markup).toContain('5 FOUL PTS')
    expect(markup).toContain('YELLOW CARD')
  })

  it('replaces the clock with the referee review block after the buzzer', () => {
    const markup = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: snapshot({
          status: 'running',
          reviewing: true,
          phase: 'review',
          phaseLabel: 'UNDER REVIEW',
          timeLabel: '0:00',
        }),
      }),
    )
    expect(markup).toContain('data-testid="match-review"')
    expect(markup).toContain('MATCH UNDER REVIEW')
    expect(markup).toContain('UNDER REVIEW')
    expect(markup).not.toContain('data-testid="clock"')
  })

  it('reports penalty points and ranking-point progress on the results screen', () => {
    const penalties = cleanPenalties()
    penalties.red.minor = 1
    penalties.red.pointsAgainst = 5
    penalties.blue.major = 1
    penalties.blue.pointsAgainst = 15
    const finished = snapshot({
      status: 'finished',
      phase: 'complete',
      phaseLabel: 'COMPLETE',
      outcome: 'win',
      redScore: 61,
      blueScore: 31,
      redFuel: 26,
      blueFuel: 21,
      foulPoints: { red: 15, blue: 5 },
      penalties,
      breakdown: {
        red: scoreBreakdown(REBUILT, 26, 9, 20, 15),
        blue: scoreBreakdown(REBUILT, 21, 6, 10, 5),
      },
      ranking: { red: rankingPointStatus(100, 20), blue: rankingPointStatus(24, 0) },
      hubLights: { red: 'off', blue: 'off' },
    })
    const markup = renderToStaticMarkup(
      createElement(ResultsScreen, { snapshot: finished, onRestart: noop, onMenu: noop }),
    )
    expect(markup).toContain('PENALTY POINTS')
    expect(markup).toContain('FOULS COMMITTED')
    expect(markup).toContain('PTS HANDED OVER')
    expect(markup).toContain('data-testid="ranking-points"')
    expect(markup).toContain('data-testid="rank-energized-red"')
    // 100 FUEL clears the ENERGIZED threshold; the class is what lights the chip.
    expect(markup).toContain('rank-chip is-earned')
    expect(markup).toContain('SUPERCHARGED')
    expect(markup).toContain('TRAVERSAL')
  })

  it('renders loading and pause screens without a snapshot', () => {
    expect(renderToStaticMarkup(createElement(LoadingScreen))).toContain('SPINNING UP THE ARENA')
    expect(
      renderToStaticMarkup(createElement(PauseScreen, { onResume: noop, onReset: noop })),
    ).toContain('PAUSED')
  })
})
