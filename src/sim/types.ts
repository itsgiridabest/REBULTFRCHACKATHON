import type { GameDefinition } from '../game/types'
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
  chassisColor: number
  accentColor: number
  /** Optional licensed GLB model, loaded lazily. Never shipped by default. */
  modelUrl?: string
}

export type SimStatus = 'loading' | 'ready' | 'running' | 'paused' | 'finished'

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
    blurb: 'Solo timed run. Hit the score target before the buzzer.',
    needsOpponent: false,
    targetScore: 30,
  },
  match: {
    id: 'match',
    label: 'AI MATCH',
    blurb: 'Full 1v1 against Blue Vector. Highest score wins.',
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
  | 'complete'

export type MatchOutcome = 'in-progress' | 'win' | 'loss' | 'tie' | 'complete'

export interface HubState {
  red: boolean
  blue: boolean
}

export interface Snapshot {
  status: SimStatus
  estop: boolean
  speedMs: number
  headingDeg: number
  x: number
  z: number
  robotName: string
  robotId: string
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
  hubActive: HubState
  mode: GameMode
  modeLabel: string
  message: string
  messageTone: 'info' | 'good' | 'warn'
  outcome: MatchOutcome
  aiCount: number
  difficulty: string
  climbProgress: number
  fps: number
  gameName: string
  game: GameDefinition
  scoreLimit: number
  autoFuel: { red: number; blue: number }
  towerPoints: { red: number; blue: number }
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
