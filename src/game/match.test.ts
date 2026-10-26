import { describe, expect, it } from 'vitest'
import { SCORING, TIMING } from './fieldSpec'
import type { GameDefinition } from './types'
import { MatchController, towerPointsForLevel } from './match'
import { hubActiveAt, hubScoresAt, shiftSchedule, timelineFor } from '../sim/presentation'

/**
 * Timing, HUB activation and TOWER values, checked against the 2026 REBUILT
 * manual: §6.4 (shift schedule and HUB status), Table 6-2 (segment lengths) and
 * Table 6-4 (FUEL and TOWER scoring).
 */
const game = {
  timing: { ...TIMING },
  hub: {
    points: SCORING.fuelPoints,
    inactivePoints: SCORING.inactiveFuelPoints,
    openingHeightM: 72 * 0.0254,
    openingRadiusM: (41.932 * 0.0254) / 2,
    activeInAuto: true,
    activeInTransition: true,
    activeInEndgame: true,
    alternateDuringShifts: true,
  },
  tower: {
    autoPoints: SCORING.tower.autoLevel1,
    levels: [
      { level: 1, points: SCORING.tower.teleopLevel1 },
      { level: 2, points: SCORING.tower.teleopLevel2 },
      { level: 3, points: SCORING.tower.teleopLevel3 },
    ],
    climbLevel: 2,
    climbHoldS: 2.5,
    zoneDepthM: 1.5,
  },
} as unknown as GameDefinition

describe('match timing (manual Table 6-2)', () => {
  it('runs AUTO 20 s, a 10 s transition, four 25 s shifts and a 30 s end game', () => {
    const segments = timelineFor(game, 'red')
    expect(segments.map((segment) => segment.id)).toEqual([
      'auto',
      'transition',
      'shift1',
      'shift2',
      'shift3',
      'shift4',
      'endgame',
    ])
    expect(segments.map((segment) => segment.seconds)).toEqual([20, 10, 25, 25, 25, 25, 30])
    // TELEOP is 2:20 on top of the 20 s AUTO period.
    expect(segments.slice(1).reduce((sum, segment) => sum + segment.seconds, 0)).toBe(140)
  })

  it('lights both HUBs in AUTO, the transition and END GAME', () => {
    expect(timelineFor(game, 'red').map((segment) => segment.active)).toEqual([
      'both',
      'both',
      'blue',
      'red',
      'blue',
      'red',
      'both',
    ])
  })
})

describe('HUB activation (manual §6.4)', () => {
  it('puts the AUTO winner inactive in Shift 1 and alternates after that', () => {
    expect(shiftSchedule('red')).toEqual(['blue', 'red', 'blue', 'red'])
    expect(shiftSchedule('blue')).toEqual(['red', 'blue', 'red', 'blue'])
  })

  it('keeps both HUBs scoreable whenever the manual lights both', () => {
    for (const phase of ['auto', 'transition', 'endgame'] as const) {
      expect(hubActiveAt(game, phase, 12, 'red', 'blue')).toBe(true)
      expect(hubActiveAt(game, phase, 12, 'blue', 'blue')).toBe(true)
    }
  })

  it('activates exactly one HUB during each ALLIANCE SHIFT', () => {
    // Winner red: red is dark in shifts 1 and 3, lit in 2 and 4.
    expect(hubActiveAt(game, 'shift1', 25, 'red', 'red')).toBe(false)
    expect(hubActiveAt(game, 'shift1', 25, 'blue', 'red')).toBe(true)
    expect(hubActiveAt(game, 'shift2', 25, 'red', 'red')).toBe(true)
    expect(hubActiveAt(game, 'shift2', 25, 'blue', 'red')).toBe(false)
    expect(hubActiveAt(game, 'shift3', 25, 'red', 'red')).toBe(false)
    expect(hubActiveAt(game, 'shift4', 25, 'red', 'red')).toBe(true)
  })

  it('scores for 3 s after a HUB deactivates, then stops', () => {
    const shift = game.timing.shiftS
    // Shift 1 just began: the red lights are already out, but its processing
    // window is open (§6.5), so a piece crossing the rim still counts.
    expect(hubActiveAt(game, 'shift1', shift, 'red', 'red')).toBe(false)
    expect(hubScoresAt(game, 'shift1', shift, 'red', 'red')).toBe(true)
    expect(hubScoresAt(game, 'shift1', shift - SCORING.deactivationGraceS, 'red', 'red')).toBe(true)
    expect(hubScoresAt(game, 'shift1', shift - SCORING.deactivationGraceS - 0.05, 'red', 'red')).toBe(
      false,
    )
    // The lit HUB never uses the window.
    expect(hubScoresAt(game, 'shift1', shift, 'blue', 'red')).toBe(true)
  })
})

describe('MatchController', () => {
  const startMatch = () => {
    const match = new MatchController(game, true, 'red')
    match.start()
    return match
  }

  it('counts a FUEL that lands inside the deactivation grace window', () => {
    const match = startMatch()
    match.update(game.timing.autoS)
    expect(match.phase).toBe('transition')
    match.update(game.timing.transitionS)
    expect(match.phase).toBe('shift1')
    // No AUTO FUEL for either side, so red is the tie-break winner and is dark.
    expect(match.isHubActive('red')).toBe(true) // grace
    expect(match.scoreFuel('red')).toBe(SCORING.fuelPoints)
    match.update(SCORING.deactivationGraceS + 0.1)
    expect(match.isHubActive('red')).toBe(false)
    expect(match.scoreFuel('red')).toBe(SCORING.inactiveFuelPoints)
    expect(match.scoreFuel('blue')).toBe(SCORING.fuelPoints)
  })

  it('does not award AUTO fuel to the inactive HUB later in a shift', () => {
    const match = startMatch()
    match.update(game.timing.autoS + game.timing.transitionS + 6)
    expect(match.phase).toBe('shift1')
    expect(match.scoreFuel('red')).toBe(0)
    expect(match.fuelCounts.red).toBe(0)
  })

  it('lets at most two robots of an alliance score AUTO Level 1', () => {
    const match = startMatch()
    expect(match.phase).toBe('auto')
    expect(match.awardClimb('red')).toBe(SCORING.tower.autoLevel1)
    expect(match.awardClimb('red')).toBe(SCORING.tower.autoLevel1)
    expect(match.canClimb('red')).toBe(false)
    expect(match.awardClimb('red')).toBe(0)
    expect(match.towerPoints.red).toBe(SCORING.tower.autoLevel1 * 2)
  })

  it('awards the teleop TOWER points for the configured rung in END GAME', () => {
    const match = startMatch()
    match.update(20 + 10 + 25 * 4)
    expect(match.phase).toBe('endgame')
    expect(match.awardClimb('blue')).toBe(SCORING.tower.teleopLevel2)
    expect(match.canClimb('blue')).toBe(false)
  })

  it('credits penalty points to the opposing alliance (§6.6)', () => {
    const match = startMatch()
    const before = match.scores.red
    const foul = match.commitFoul('blue', 'G407')
    expect(foul.points).toBe(15)
    expect(match.scores.red).toBe(before + 15)
    expect(match.foulPoints.red).toBe(15)
    expect(match.foulPoints.blue).toBe(0)
    // A foul never adds FUEL to the opponent's tally.
    expect(match.fuelCounts.red).toBe(0)

    const penalties = match.penalties()
    expect(penalties.blue.minor).toBe(0)
    expect(penalties.blue.major).toBe(1)
    expect(penalties.blue.pointsAgainst).toBe(15)
    expect(penalties.red.pointsFor).toBe(15)
    expect(penalties.blue.committed[0]).toEqual({ id: 'G407', count: 1, points: 15 })
  })

  it('escalates a second yellow card to a red card', () => {
    const match = startMatch()
    match.commitFoul('red', 'G416')
    expect(match.penalties().red.yellowCards).toBe(1)
    expect(match.penalties().red.redCards).toBe(0)
    match.commitFoul('red', 'G416')
    expect(match.penalties().red.yellowCards).toBe(2)
    expect(match.penalties().red.redCards).toBe(1)
  })

  it('clears the penalty ledger on reset', () => {
    const match = startMatch()
    match.commitFoul('blue', 'G420')
    match.reset()
    expect(match.scores.red).toBe(0)
    expect(match.foulPoints.red).toBe(0)
    expect(match.penalties().blue.major).toBe(0)
  })

  it('opens a 3 s review window after the buzzer and still assesses FUEL in it', () => {
    const match = startMatch()
    match.update(20 + 10 + 25 * 4 + 30)
    expect(match.phase).toBe('review')
    expect(match.assessing).toBe(true)
    expect(match.phaseLabel()).toBe('UNDER REVIEW')
    // FUEL crossing the rim in the window still counts (§6.5).
    expect(match.scoreFuel('red')).toBe(SCORING.fuelPoints)
    // ...and TOWER points are not awarded after time has expired.
    expect(match.canClimb('red')).toBe(false)

    match.update(SCORING.deactivationGraceS)
    expect(match.phase).toBe('complete')
    expect(match.assessing).toBe(false)
    expect(match.scoreFuel('red')).toBe(0)
  })
})

describe('TOWER scoring values (manual Table 6-4)', () => {
  it('is 15 in AUTO but 10 in TELEOP for Level 1', () => {
    expect(towerPointsForLevel(1, 'auto')).toBe(15)
    expect(towerPointsForLevel(1, 'teleop')).toBe(10)
  })

  it('is 20 for Level 2 and 30 for Level 3, TELEOP only', () => {
    expect(towerPointsForLevel(2, 'teleop')).toBe(20)
    expect(towerPointsForLevel(3, 'teleop')).toBe(30)
    expect(towerPointsForLevel(2, 'auto')).toBe(0)
    expect(towerPointsForLevel(3, 'auto')).toBe(0)
  })
})
