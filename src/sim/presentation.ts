import { SCORING } from '../game/fieldSpec'
import type { GameDefinition } from '../game/types'
import type { MatchPhase, TeamId } from './types'

/** HUB light states from the 2026 REBUILT arena rules (Table 5-3). */
export type HubLightState = 'off' | 'active' | 'warning' | 'chase'

/**
 * Seconds of deactivation warning the HUB lights show, from Table 5-3: the lit
 * HUB pulses for the last 3 seconds before it goes dark.
 *
 * This is a *different* rule from `SCORING.deactivationGraceS` (§6.5), which is
 * the 3 s after deactivation during which a FUEL that crosses the rim is still
 * assessed. They happen to be the same length; they are not the same thing, and
 * keeping them separate stops a change to one from silently moving the other.
 */
export const DEACTIVATION_WARNING_S = 3

/**
 * Short driver-facing label for a HUB light state.
 *
 * One vocabulary for the whole app: the HUD chip, the HUB legend and any toast
 * read this, so a light state can never be described two different ways.
 * 'warning' is 'CLOSING' because that is what a driver has to act on, and
 * 'chase' names the rule (this HUB is the one that will be dark in Shift 1).
 */
export function hubStatusLabel(state: HubLightState): string {
  switch (state) {
    case 'active':
      return 'ACTIVE'
    case 'warning':
      return 'CLOSING'
    case 'chase':
      return 'SHIFT 1 OFF'
    default:
      return 'OFF'
  }
}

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

/**
 * Which alliance HUB is active in each of the four ALLIANCE SHIFTS.
 *
 * Manual §6.4: "The ALLIANCE that scored more FUEL in AUTO has its HUB inactive
 * in Shift 1", and HUB status alternates every shift after that, so the AUTO
 * loser is active first.
 */
export function shiftSchedule(autoWinner: TeamId): TeamId[] {
  return [opposite(autoWinner), autoWinner, opposite(autoWinner), autoWinner]
}

/**
 * Length of one match segment, from the game definition.
 *
 * Manual Table 6-2: AUTO 20 s, TRANSITION SHIFT 10 s, four 25 s ALLIANCE
 * SHIFTS, END GAME 30 s (TELEOP 2:20 in total).
 */
export function phaseDuration(game: GameDefinition, phase: MatchPhase): number {
  const timing = game.timing
  switch (phase) {
    case 'auto':
      return timing.autoS
    case 'transition':
      return timing.transitionS
    case 'shift1':
    case 'shift2':
    case 'shift3':
    case 'shift4':
      return timing.shiftS
    case 'endgame':
      return timing.endgameS
    case 'review':
      // The post-buzzer assessment window, not match time (§6.5).
      return SCORING.deactivationGraceS
    default:
      return 0
  }
}

/**
 * Is this alliance's HUB lit at this instant (manual §6.4)?
 *
 * Both HUBs are lit in AUTO, in the 10 s TRANSITION SHIFT and in END GAME.
 * During the four ALLIANCE SHIFTS only one HUB is lit and the lit HUB alternates,
 * starting with the AUTO loser. This is the LED state; use `hubScoresAt` when the
 * question is whether a FUEL counts, because the manual allows a short
 * post-deactivation processing window (§6.5).
 */
export function hubActiveAt(
  // The game and the clock are not needed for the light state, but keeping the
  // same signature as `hubScoresAt` lets callers swap one for the other.
  _game: GameDefinition,
  phase: MatchPhase,
  _timeRemaining: number,
  team: TeamId,
  autoWinner: TeamId,
): boolean {
  if (phase === 'none' || phase === 'complete' || phase === 'review') return false
  if (phase === 'auto' || phase === 'transition' || phase === 'endgame') return true
  const index = shiftIndex(phase)
  if (index < 0) return false
  return shiftSchedule(autoWinner)[index] === team
}

/**
 * Does a FUEL entering this HUB right now count?
 *
 * Manual §6.5: "Assessment of FUEL scored in the HUB continues for 3 seconds
 * after the HUB deactivates to account for FUEL processing time." So a piece that
 * crosses the rim in the first `SCORING.deactivationGraceS` seconds of a shift is
 * still counted for the alliance whose HUB just went dark, even though its lights
 * are out.
 */
export function hubScoresAt(
  game: GameDefinition,
  phase: MatchPhase,
  timeRemaining: number,
  team: TeamId,
  autoWinner: TeamId,
): boolean {
  if (hubActiveAt(game, phase, timeRemaining, team, autoWinner)) return true
  // Both HUBs keep assessing FUEL that is already in flight through the 3 s
  // post-buzzer window, even though the lights are out by then (§6.5).
  if (phase === 'review') return true
  const index = shiftIndex(phase)
  if (index < 0) return false
  const elapsed = Math.max(0, phaseDuration(game, phase) - Math.max(0, timeRemaining))
  if (elapsed > SCORING.deactivationGraceS) return false
  // Only the HUB that was lit in the previous segment gets the window. The
  // TRANSITION SHIFT lights both, so the AUTO loser always gets it in Shift 1.
  const schedule = shiftSchedule(autoWinner)
  return index === 0 || schedule[index - 1] === team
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
 * HUB lights, following the published light table (Table 5-3):
 * active is the alliance color at full brightness, the deactivation warning
 * pulses for the last `DEACTIVATION_WARNING_S` seconds, the transition shift
 * shows an alliance-color and white chase on the HUB that will be inactive in
 * Shift 1, and an inactive HUB is off.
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
  // Shifts alternate, so the lit HUB goes dark at the next shift boundary and
  // pulses for the warning window before it does (Table 5-3). END GAME lights
  // both HUBs, so Shift 4 has no deactivation warning.
  if (phase !== 'shift4' && timeRemaining <= DEACTIVATION_WARNING_S) return 'warning'
  return 'active'
}

export interface UpcomingSegment {
  /** The segment that starts when the current one ends. */
  segment: TimelineSegment
  /** Seconds left in the current segment, i.e. until that one starts. */
  secondsUntil: number
}

/**
 * The next match segment, for the HUD's "WHAT'S NEXT" readout. Returns null in
 * END GAME and after the match, where nothing follows.
 */
export function nextTimelineSegment(
  game: GameDefinition,
  phase: MatchPhase,
  timeRemaining: number,
  autoWinner: TeamId = 'red',
): UpcomingSegment | null {
  const segments = timelineFor(game, autoWinner)
  const index = segments.findIndex((segment) => segment.id === phase)
  if (index < 0) return null
  const next = segments[index + 1]
  if (!next) return null
  return { segment: next, secondsUntil: Math.max(0, timeRemaining) }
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
  if (phase === 'none' || phase === 'complete' || phase === 'review') {
    return phase === 'none' ? fallback : { ...fallback, fraction: 1 }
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
  /** Penalty points collected from the opponent's fouls (§6.6). */
  foulPoints: number
  total: number
}

/**
 * Match score components. Penalty points are part of the MATCH total but are
 * kept separate from FUEL and TOWER, exactly as FRC-Events splits "Fouls
 * Committed" from "Foul Points".
 */
export function scoreBreakdown(
  game: GameDefinition,
  fuelCount: number,
  autoFuel: number,
  towerPoints: number,
  foulPoints = 0,
): ScoreBreakdown {
  const auto = Math.max(0, Math.min(fuelCount, autoFuel))
  const teleop = Math.max(0, fuelCount - auto)
  return {
    autoFuel: auto,
    teleopFuel: teleop,
    autoPoints: auto * game.hub.points,
    teleopPoints: teleop * game.hub.points,
    towerPoints,
    foulPoints,
    total: auto * game.hub.points + teleop * game.hub.points + towerPoints + foulPoints,
  }
}

/**
 * 2026 ranking-point thresholds (Table 6-4, regional/district events):
 * ENERGIZED at 100 FUEL scored in active HUBs, SUPERCHARGED at 360, and
 * TRAVERSAL at 50 TOWER points. A win is 3 RPs and a tie is 1; those are match
 * outcomes, not thresholds, so they live in the results screen.
 */
export const RANKING_POINTS = {
  energizedFuel: 100,
  superchargedFuel: 360,
  traversalTowerPoints: 50,
} as const

export interface RankingPointStatus {
  /** FUEL counted in active HUBs. */
  fuel: number
  /** TOWER points scored. */
  towerPoints: number
  energized: boolean
  supercharged: boolean
  traversal: boolean
  /** The next threshold this alliance is chasing, for the HUD readout. */
  next: 'ENERGIZED' | 'SUPERCHARGED' | null
  /** FUEL still needed for that next threshold. */
  remaining: number
}

export function rankingPointStatus(fuel: number, towerPoints: number): RankingPointStatus {
  const energized = fuel >= RANKING_POINTS.energizedFuel
  const supercharged = fuel >= RANKING_POINTS.superchargedFuel
  const traversal = towerPoints >= RANKING_POINTS.traversalTowerPoints
  const next = supercharged ? null : energized ? 'SUPERCHARGED' : 'ENERGIZED'
  const remaining =
    next === 'SUPERCHARGED'
      ? Math.max(0, RANKING_POINTS.superchargedFuel - fuel)
      : next === 'ENERGIZED'
        ? Math.max(0, RANKING_POINTS.energizedFuel - fuel)
        : 0
  return { fuel, towerPoints, energized, supercharged, traversal, next, remaining }
}

/** Short label for the driver-station sign: A, T, R, B, E. */
export function phaseSignLabel(phase: MatchPhase, redActive: boolean, blueActive: boolean): string {
  if (phase === 'auto') return 'A'
  if (phase === 'transition') return 'T'
  if (phase === 'endgame') return 'E'
  if (phase === 'complete' || phase === 'none' || phase === 'review') return '—'
  if (redActive && blueActive) return 'R+B'
  return redActive ? 'R' : blueActive ? 'B' : '—'
}
