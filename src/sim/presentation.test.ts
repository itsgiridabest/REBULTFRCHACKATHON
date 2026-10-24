import { describe, expect, it } from 'vitest'
import { REBUILT } from '../game/rebuilt'
import {
  DEACTIVATION_WARNING_S,
  hubLightState,
  hubStatusLabel,
  nextTimelineSegment,
  phaseSignLabel,
  scoreBreakdown,
  shiftSchedule,
  timelineFor,
  timelineProgress,
} from './presentation'

describe('presentation rules', () => {
  it('mirrors the real match timeline', () => {
    const timeline = timelineFor(REBUILT, 'red')
    expect(timeline.map((segment) => segment.short)).toEqual([
      'AUTO',
      'TRANS',
      'S1',
      'S2',
      'S3',
      'S4',
      'END',
    ])
    expect(timeline.reduce((sum, segment) => sum + segment.seconds, 0)).toBe(160)
    expect(timeline[0]?.seconds).toBe(20)
    expect(timeline[6]?.seconds).toBe(30)
  })

  it('makes the AUTO fuel winner inactive for Shift 1', () => {
    expect(shiftSchedule('red')).toEqual(['blue', 'red', 'blue', 'red'])
    expect(shiftSchedule('blue')).toEqual(['red', 'blue', 'red', 'blue'])
    const timeline = timelineFor(REBUILT, 'blue')
    expect(timeline[2]?.active).toBe('red')
    expect(timeline[3]?.active).toBe('blue')
  })

  it('drives the HUB light states from the arena light table', () => {
    expect(hubLightState('none', 160, 'red', true, 'red')).toBe('off')
    expect(hubLightState('auto', 12, 'red', true, 'red')).toBe('active')
    expect(hubLightState('transition', 10, 'red', true, 'red')).toBe('chase')
    expect(hubLightState('transition', 10, 'blue', true, 'red')).toBe('active')
    expect(hubLightState('shift1', 20, 'blue', true, 'red')).toBe('active')
    expect(hubLightState('shift1', 2.4, 'blue', true, 'red')).toBe('warning')
    expect(hubLightState('shift1', 20, 'red', false, 'red')).toBe('off')
    expect(hubLightState('shift4', 2.4, 'blue', true, 'red')).toBe('active')
    expect(hubLightState('endgame', 2.4, 'red', true, 'red')).toBe('active')
    expect(hubLightState('complete', 0, 'red', true, 'red')).toBe('off')
  })

  it('warns before deactivation without changing the scoring window', () => {
    // Table 5-3: the lit HUB pulses for 3 s BEFORE it goes dark...
    expect(DEACTIVATION_WARNING_S).toBe(3)
    expect(hubLightState('shift2', 3, 'red', true, 'red')).toBe('warning')
    expect(hubLightState('shift2', 3.1, 'red', true, 'red')).toBe('active')
    // ...which is a separate rule from §6.5's 3 s assessment AFTER deactivation:
    // the lights are already off in the grace window.
    expect(hubLightState('shift1', 25, 'red', false, 'red')).toBe('off')
  })

  it('names each HUB light state for the HUD legend', () => {
    expect(hubStatusLabel('active')).toBe('ACTIVE')
    expect(hubStatusLabel('warning')).toBe('CLOSING')
    expect(hubStatusLabel('chase')).toBe('SHIFT 1 OFF')
    expect(hubStatusLabel('off')).toBe('OFF')
  })

  it('knows which segment starts next and how long is left', () => {
    const next = nextTimelineSegment(REBUILT, 'auto', 12.5, 'red')
    expect(next?.segment.id).toBe('transition')
    expect(next?.secondsUntil).toBeCloseTo(12.5, 6)
    expect(nextTimelineSegment(REBUILT, 'transition', 4, 'red')?.segment.id).toBe('shift1')
    expect(nextTimelineSegment(REBUILT, 'shift4', 9, 'red')?.segment.id).toBe('endgame')
    // Nothing follows END GAME, and a match that has not started has no next.
    expect(nextTimelineSegment(REBUILT, 'endgame', 9, 'red')).toBeNull()
    expect(nextTimelineSegment(REBUILT, 'complete', 0, 'red')).toBeNull()
    expect(nextTimelineSegment(REBUILT, 'none', 0, 'red')).toBeNull()
  })

  it('reports progress through the match and the current segment', () => {
    const atAuto = timelineProgress(REBUILT, 'auto', 10)
    expect(atAuto.segmentIndex).toBe(0)
    expect(atAuto.segmentFraction).toBeCloseTo(0.5, 5)
    expect(atAuto.fraction).toBeCloseTo(10 / 160, 5)

    const atEnd = timelineProgress(REBUILT, 'endgame', 15)
    expect(atEnd.segmentIndex).toBe(6)
    expect(atEnd.segmentFraction).toBeCloseTo(0.5, 5)
    expect(atEnd.fraction).toBeCloseTo(145 / 160, 5)

    expect(timelineProgress(REBUILT, 'complete', 0).fraction).toBe(1)
    expect(timelineProgress(REBUILT, 'none', 160).segmentIndex).toBe(-1)
  })

  it('splits FUEL scoring into AUTO and TELEOP without double counting', () => {
    expect(scoreBreakdown(REBUILT, 12, 4, 20)).toEqual({
      autoFuel: 4,
      teleopFuel: 8,
      autoPoints: 4,
      teleopPoints: 8,
      towerPoints: 20,
      total: 32,
    })
    expect(scoreBreakdown(REBUILT, 2, 9, 0).autoFuel).toBe(2)
  })

  it('labels the driver-station sign like the real field', () => {
    expect(phaseSignLabel('auto', true, true)).toBe('A')
    expect(phaseSignLabel('transition', true, true)).toBe('T')
    expect(phaseSignLabel('shift2', false, true)).toBe('B')
    expect(phaseSignLabel('shift3', true, false)).toBe('R')
    expect(phaseSignLabel('endgame', true, true)).toBe('E')
    expect(phaseSignLabel('complete', false, false)).toBe('—')
  })
})
