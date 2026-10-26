import type { GameDefinition } from '../game/types'
import type { PenaltyState } from '../game/penalties'
import type {
  HubLightState,
  RankingPointStatus,
  ScoreBreakdown,
  TimelineProgress,
  TimelineSegment,
} from './presentation'
import { FIELD } from './config'

export type TeamId = 'red' | 'blue'
export type DrivetrainKind = 'swerve' | 'tank'

export interface DriveCommand {
  /** -1 (reverse) to +1 (forward), robot frame. */
  forward: number
  /** -1 (left) to +1 (right), robot frame. */
  strafe: number
  /** -1 (clockwise) to +1 (counter-clockwise). */
  omega: number
}

export const IDLE_COMMAND: DriveCommand = { forward: 0, strafe: 0, omega: 0 }

export interface RobotSpec {
  id: string
  name: string
  teamLabel: string
  /** Short role tag: DUMPER, TURRET, CYCLER. */
  role: string
  drivetrain: DrivetrainKind
  description: string
  maxSpeedMs: number
  maxAccelMs2: number
  maxOmegaRadS: number
  maxAlphaRadS2: number
  lengthM: number
  widthM: number
  heightM: number
  massKg: number
  /** FUEL pieces this robot can hold at once. */
  fuelCapacity: number
  /** Seconds to spin the shooter flywheel from rest to full speed. */
  shooterSpinUpS: number
  /** FUEL exit speed at full flywheel speed (m/s). */
  shooterExitSpeedMs: number
  /** Seconds between FUEL leaving the launcher (feed rate = volley / this). */
  shotIntervalS: number
  /** FUEL thrown per trigger. A wide drum dumper dumps a burst, not one ball. */
  volley: number
  /** True when the launcher rotates independently of the chassis. */
  turret: boolean
  /** Turret travel either side of straight ahead, in radians. */
  turretHalfRangeRad: number
  /** Distance from the chassis centre to the launcher mouth (m). */
  muzzleOffsetM: number
  chassisColor: number
  accentColor: number
  /** Optional licensed GLB model, loaded lazily. Never shipped by default. */
  modelUrl?: string
}

export type SimStatus = 'loading' | 'ready' | 'running' | 'paused' | 'finished'

/** Live readout of the shooter, mirroring the hood/flywheel on a real robot. */
export type ShotZone = 'close' | 'good' | 'far'

export interface ShotStatus {
  /** Normalized flywheel speed, 0 (stopped) to 1 (full speed). */
  rpm: number
  /** Distance from the robot to its own HUB. */
  distanceM: number
  /** Whether the chassis is pointed at the HUB within the hood's gimbal range. */
  aligned: boolean
  zone: ShotZone
  aimErrorRad: number
  exitSpeedMs: number
  angleDeg: number
  /** Closest distance with a scoring arc at full flywheel speed. */
  minRangeM: number
  /** Furthest distance with a scoring arc at full flywheel speed. */
  maxRangeM: number
  /**
   * False when the robot's bumpers are wholly outside its own ALLIANCE ZONE, so
   * a launch right now would be a G407 MAJOR FOUL. The trigger is still free (a
   * real robot can always shoot); the rules layer is what reacts.
   */
  legalZone: boolean
}

/**
 * Camera presets: third-person driving chase, top-down strategic overview,
 * onboard (robot's-eye) and the fixed driver-station seat.
 */
export type CameraMode = 'chase' | 'strategic' | 'onboard' | 'driver'

export type GameMode = 'practice' | 'challenge' | 'match'

export interface ModeInfo {
  id: GameMode
  label: string
  blurb: string
  needsOpponent: boolean
  targetScore: number | null
}

export const GAME_MODES: GameMode[] = ['practice', 'challenge', 'match']

export const MODE_INFO: Record<GameMode, ModeInfo> = {
  practice: {
    id: 'practice',
    label: 'PRACTICE',
    blurb: 'No opponent, no target. Learn the field and dial in your shots.',
    needsOpponent: false,
    targetScore: null,
  },
  challenge: {
    id: 'challenge',
    label: 'CHALLENGE',
    blurb: 'Solo timed run. Hit the 100-point target before the buzzer.',
    needsOpponent: false,
    // Roughly the ENERGIZED ranking-point threshold from the real game.
    targetScore: 100,
  },
  match: {
    id: 'match',
    label: 'AI MATCH',
    blurb: 'Full 1v1 against Blue Turret. Highest score wins.',
    needsOpponent: true,
    targetScore: null,
  },
}

export type MatchPhase =
  | 'none'
  | 'auto'
  | 'transition'
  | 'shift1'
  | 'shift2'
  | 'shift3'
  | 'shift4'
  | 'endgame'
  /** Post-buzzer assessment window before results are final (§6.5). */
  | 'review'
  | 'complete'

export type MatchOutcome = 'in-progress' | 'win' | 'loss' | 'tie' | 'complete'

export interface HubState {
  red: boolean
  blue: boolean
}

export interface Snapshot {
  status: SimStatus
  /** Seconds left in the pre-match countdown (0 once the match is live). */
  introRemaining: number
  estop: boolean
  muted: boolean
  speedMs: number
  headingDeg: number
  x: number
  z: number
  robotName: string
  robotId: string
  robotRole: string
  drivetrain: DrivetrainKind
  hasTurret: boolean
  /** Turret angle relative to the chassis, in degrees. */
  turretDeg: number
  team: TeamId
  timeLabel: string
  phase: MatchPhase
  phaseLabel: string
  redScore: number
  blueScore: number
  redFuel: number
  blueFuel: number
  held: number
  capacity: number
  /** FUEL per trigger (1 for a single-barrel launcher). */
  volley: number
  /** True during AUTO, when the scripted autonomous routine drives the robot. */
  autoDriving: boolean
  hubActive: HubState
  hubLights: Record<TeamId, HubLightState>
  autoWinner: TeamId
  shiftSchedule: TeamId[]
  shiftIndex: number
  timeline: TimelineSegment[]
  timelineProgress: TimelineProgress
  breakdown: Record<TeamId, ScoreBreakdown>
  fuelOnField: number
  mode: GameMode
  modeLabel: string
  message: string
  messageTone: 'info' | 'good' | 'warn'
  /**
   * Stacked match notifications, oldest first (at most three). `message` stays
   * the newest one for consumers that only want a single line.
   */
  toasts?: Array<{ id: number; text: string; tone: 'info' | 'good' | 'warn' }>
  /** True while the controls sheet is open (H, or the pause menu). */
  controlsOpen?: boolean
  /** Adaptive graphics level: 0 high, 1 medium (lower pixel ratio), 2 low. */
  quality?: number
  outcome: MatchOutcome
  aiCount: number
  difficulty: string
  climbProgress: number
  shooter: ShotStatus
  cameraMode: CameraMode
  fps: number
  gameName: string
  game: GameDefinition
  scoreLimit: number
  autoFuel: { red: number; blue: number }
  towerPoints: { red: number; blue: number }
  /** Penalty points collected from the opponent's fouls. */
  foulPoints: { red: number; blue: number }
  /** Per-alliance foul bookkeeping: counts, points, cards. */
  penalties: PenaltyState
  /** True during the 3 s post-buzzer assessment window ("UNDER REVIEW"). */
  reviewing: boolean
  /** ENERGIZED / SUPERCHARGED / TRAVERSAL progress for each alliance. */
  ranking: Record<TeamId, RankingPointStatus>
  opponentPresent: boolean
  stats?: MatchStatsView
}

export interface MatchStatsView {
  matchesPlayed: number
  wins: number
  losses: number
  ties: number
  bestScore: number
  bestChallengeScore: number
}

export interface SimCallbacks {
  onSnapshot: (snapshot: Snapshot) => void
  onReady: () => void
}

export interface Vector2 {
  x: number
  z: number
}

export interface Bounds2 {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export const FIELD_BOUNDS = {
  minX: -FIELD.lengthM / 2,
  maxX: FIELD.lengthM / 2,
  minZ: -FIELD.widthM / 2,
  maxZ: FIELD.widthM / 2,
} as const
