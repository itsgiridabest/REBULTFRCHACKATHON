import type { GameDefinition } from '../game/types'
import type { MatchPhase, TeamId } from './types'

/** HUB light states from the 2026 REBUILT arena rules (Table 5-3). */
export type HubLightState = 'off' | 'active' | 'warning' | 'chase'

export type SegmentKind = 'auto' | 'transition' | 'shift' | 'endgame'

export interface TimelineSegment {
  id: MatchPhase
  label: string
  short: string
  seconds: number
  kind: SegmentKind
  /** Alliances whose HUB is lit during the segment. */
  active: TeamId | 'both'
  /** Alliance HUB that will go inactive at the start of the next shift. */
  warning?: TeamId
}

const opposite = (team: TeamId): TeamId => (team === 'red' ? 'blue' : 'red')

const SHIFT_PHASES: MatchPhase[] = ['shift1', 'shift2', 'shift3', 'shift4']

/** Which alliance HUB is active in each of the four alliance shifts. */
export function shiftSchedule(autoWinner: TeamId): TeamId[] {
  // The alliance that scored more FUEL in AUTO has its HUB inactive in Shift 1.
  return [opposite(autoWinner), autoWinner, opposite(autoWinner), autoWinner]
}

export function shiftIndex(phase: MatchPhase): number {
  const index = SHIFT_PHASES.indexOf(phase)
  return index < 0 ? -1 : index
}

export function timelineFor(
  game: GameDefinition,
  autoWinner: TeamId = 'red',
): TimelineSegment[] {
  const schedule = shiftSchedule(autoWinner)
  const timing = game.timing
  const segments: TimelineSegment[] = [
    {
      id: 'auto',
      label: 'AUTONOMOUS',
      short: 'AUTO',
      seconds: timing.autoS,
      kind: 'auto',
      active: 'both',
    },
    {
      id: 'transition',
      label: 'TRANSITION SHIFT',
      short: 'TRANS',
      seconds: timing.transitionS,
      kind: 'transition',
      active: 'both',
      warning: autoWinner,
    },
  ]
  for (let index = 0; index < 4; index += 1) {
    segments.push({
      id: SHIFT_PHASES[index] ?? 'shift1',
      label: `ALLIANCE SHIFT ${index + 1}`,
      short: `S${index + 1}`,
      seconds: timing.shiftS,
      kind: 'shift',
      active: schedule[index] ?? 'red',
    })
  }
  segments.push({
    id: 'endgame',
    label: 'END GAME',
    short: 'END',
    seconds: timing.endgameS,
    kind: 'endgame',
    active: 'both',
  })
  return segments
}

/**
 * HUB lights, following the published light table:
 * active is the alliance color at full brightness, deactivation warning pulses
 * for the last 3 seconds, the transition shift shows an alliance-color white
 * chase on the HUB that will be inactive in Shift 1, and an inactive HUB is off.
 */
export function hubLightState(
  phase: MatchPhase,
  timeRemaining: number,
  team: TeamId,
  active: boolean,
  autoWinner: TeamId,
): HubLightState {
  if (phase === 'none' || phase === 'complete') return 'off'
  if (phase === 'transition') return team === autoWinner ? 'chase' : 'active'
  if (!active) return 'off'
  if (phase === 'auto' || phase === 'endgame') return 'active'
  // Shifts alternate, so the lit HUB deactivates at the next shift boundary.
  // END GAME lights both HUBs, so Shift 4 has no deactivation warning.
  if (phase !== 'shift4' && timeRemaining <= 3) return 'warning'
  return 'active'
}

export interface TimelineProgress {
  segmentIndex: number
  /** Seconds elapsed inside the current segment. */
  elapsed: number
  /** 0–1 progress inside the current segment. */
  segmentFraction: number
  /** 0–1 progress through the whole match. */
  fraction: number
  totalSeconds: number
}

export function timelineProgress(
  game: GameDefinition,
  phase: MatchPhase,
  timeRemaining: number,
  autoWinner: TeamId = 'red',
): TimelineProgress {
  const segments = timelineFor(game, autoWinner)
  const totalSeconds = segments.reduce((sum, segment) => sum + segment.seconds, 0)
  const fallback = { segmentIndex: -1, elapsed: 0, segmentFraction: 0, fraction: 0, totalSeconds }
  if (phase === 'none' || phase === 'complete') {
    return phase === 'complete' ? { ...fallback, fraction: 1 } : fallback
  }
  const index = segments.findIndex((segment) => segment.id === phase)
  if (index < 0) return fallback
  const segment = segments[index]!
  const elapsed = Math.max(0, segment.seconds - Math.max(0, timeRemaining))
  let preceding = 0
  for (let i = 0; i < index; i += 1) preceding += segments[i]!.seconds
  return {
    segmentIndex: index,
    elapsed,
    segmentFraction: segment.seconds > 0 ? elapsed / segment.seconds : 0,
    fraction: totalSeconds > 0 ? (preceding + elapsed) / totalSeconds : 0,
    totalSeconds,
  }
}

export interface ScoreBreakdown {
  autoFuel: number
  teleopFuel: number
  autoPoints: number
  teleopPoints: number
  towerPoints: number
  total: number
}

export function scoreBreakdown(
  game: GameDefinition,
  fuelCount: number,
  autoFuel: number,
  towerPoints: number,
): ScoreBreakdown {
  const auto = Math.max(0, Math.min(fuelCount, autoFuel))
  const teleop = Math.max(0, fuelCount - auto)
  return {
    autoFuel: auto,
    teleopFuel: teleop,
    autoPoints: auto * game.hub.points,
    teleopPoints: teleop * game.hub.points,
    towerPoints,
    total: auto * game.hub.points + teleop * game.hub.points + towerPoints,
  }
}

/** Short label for the driver-station sign: A, T, R, B, E. */
export function phaseSignLabel(phase: MatchPhase, redActive: boolean, blueActive: boolean): string {
  if (phase === 'auto') return 'A'
  if (phase === 'transition') return 'T'
  if (phase === 'endgame') return 'E'
  if (phase === 'complete' || phase === 'none') return '—'
  if (redActive && blueActive) return 'R+B'
  return redActive ? 'R' : blueActive ? 'B' : '—'
}
