import type { TeamId } from '../sim/types'

export type FieldElementKind =
  | 'hub'
  | 'tower'
  | 'depot'
  | 'bump'
  | 'outpost'
  | 'trench'

export interface FieldElement {
  id: string
  kind: FieldElementKind
  team: TeamId | 'neutral'
  /** Center of the element on the field. */
  x: number
  z: number
  /** Full extents in meters: x, y, z. */
  size: [number, number, number]
  yaw?: number
}

export interface SpawnZone {
  x: number
  z: number
  widthM: number
  depthM: number
  count: number
  /** Staging surface height; pieces spawn here and fall into place. */
  heightM?: number
  /** Loose layers to pile into (DEPOT bins and OUTPOST chutes hold piles). */
  layers?: number
}

export interface PieceDefinition {
  name: string
  radiusM: number
  massKg: number
  /** Number of pieces simulated at once (bounded for performance). */
  count: number
  /** FUEL a robot may preload before the match clock starts. */
  preload: number
  color: number
  spawnZones: SpawnZone[]
}

export interface HubScoring {
  points: number
  inactivePoints: number
  /** Height of the hub opening above the carpet. */
  openingHeightM: number
  /** Radius of the scoring opening. */
  openingRadiusM: number
  activeInAuto: boolean
  activeInTransition: boolean
  activeInEndgame: boolean
  /** Alternating hub blackout during alliance shifts, decided by auto fuel counts. */
  alternateDuringShifts: boolean
}

export interface TowerScoring {
  autoPoints: number
  levels: { level: number; points: number }[]
  /** Level awarded by the simulator's simplified auto-climb. */
  climbLevel: number
  climbHoldS: number
  /** Depth of the tower docking zone, measured into the field. */
  zoneDepthM: number
}

export interface MatchTiming {
  autoS: number
  transitionS: number
  shiftS: number
  shifts: number
  endgameS: number
}

export interface GameDefinition {
  id: string
  name: string
  season: number
  sourceUrl: string
  summary: string
  /** Explicit note that this simulator is an approximation, not competition-accurate. */
  accuracyNote: string
  field: {
    lengthM: number
    widthM: number
    wallHeightM: number
  }
  elements: FieldElement[]
  piece: PieceDefinition
  hub: HubScoring
  tower: TowerScoring
  timing: MatchTiming
  starts: Record<TeamId, { x: number; z: number; yaw: number }>
  /** Score a solo player is measured against when there is no opponent. */
  parScore: number
}
