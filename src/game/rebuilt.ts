import type { FieldElement, GameDefinition } from './types'

const HALF_LENGTH = 16.54 / 2
const HUB_DISTANCE_FROM_WALL = 4.03
const HUB_X = HALF_LENGTH - HUB_DISTANCE_FROM_WALL // 4.24 m

function mirrored(
  id: string,
  kind: FieldElement['kind'],
  x: number,
  z: number,
  size: [number, number, number],
): FieldElement[] {
  return [
    { id: `${id}-red`, kind, team: 'red', x: -x, z, size },
    { id: `${id}-blue`, kind, team: 'blue', x, z, size },
  ]
}

/**
 * REBUILT field element positions.
 * Source: 2026 FRC Game Manual, section 5 ARENA (frcmanual.com/2026/arena).
 * Positions are simplified nominal centers derived from the published dimensions.
 */
function createElements(): FieldElement[] {
  const elements: FieldElement[] = []

  // One HUB per alliance, 4.03 m from each alliance wall, centered across the field.
  elements.push(...mirrored('hub', 'hub', HUB_X, 0, [1.19, 1.83, 1.19]))

  // Four BUMPS, two flanking each HUB (1.854 m wide, 1.128 m deep, 0.165 m tall).
  elements.push(...mirrored('bump-n', 'bump', HUB_X, 1.63, [1.128, 0.165, 1.854]))
  elements.push(...mirrored('bump-s', 'bump', HUB_X, -1.63, [1.128, 0.165, 1.854]))

  // One TOWER per alliance, integrated into the alliance wall.
  elements.push(...mirrored('tower', 'tower', HALF_LENGTH - 0.65, 2.55, [1.143, 1.988, 1.251]))

  // One DEPOT per alliance along the alliance wall.
  elements.push(...mirrored('depot', 'depot', HALF_LENGTH - 0.55, -2.6, [0.686, 0.05, 1.07]))

  // TRENCHES connect each guardrail to a BUMP.
  elements.push(...mirrored('trench-n', 'trench', HUB_X, 3.29, [1.194, 1.022, 1.485]))
  elements.push(...mirrored('trench-s', 'trench', HUB_X, -3.29, [1.194, 1.022, 1.485]))

  // OUTPOSTS occupy the corners of the alliance walls.
  elements.push(...mirrored('outpost', 'outpost', HALF_LENGTH - 0.42, -3.62, [0.84, 1.0, 0.84]))

  return elements
}

export const REBUILT: GameDefinition = {
  id: 'rebuilt-2026',
  name: 'REBUILT',
  season: 2026,
  sourceUrl: 'https://www.frcmanual.com/2026/game-details',
  summary:
    'FRC 2026 REBUILT: robots collect FUEL and score it in the HUB, then climb the TOWER at the end of the match.',
  accuracyNote:
    'This is a simplified, browser-scale approximation of REBUILT — not competition-accurate. Scoring values, FUEL quantity, hub shifts and climb detection are simplified; see README for the exact deviations.',
  field: {
    lengthM: 16.54,
    widthM: 8.07,
    wallHeightM: 0.6,
  },
  elements: createElements(),
  piece: {
    name: 'FUEL',
    radiusM: 0.075,
    massKg: 0.215,
    // Real matches stage ~504 FUEL; bounded here for browser performance.
    count: 72,
    // Real REBUILT has no control limit. Simulator cap keeps the view readable.
    capacity: 8,
    color: 0xffd23f,
    spawnZones: [
      { x: 0, z: 0, widthM: 6.4, depthM: 6.6, count: 62 },
      { x: -6.9, z: -2.6, widthM: 1.5, depthM: 1.2, count: 5 },
      { x: 6.9, z: -2.6, widthM: 1.5, depthM: 1.2, count: 5 },
    ],
  },
  hub: {
    points: 1,
    inactivePoints: 0,
    openingHeightM: 1.83,
    openingRadiusM: 0.5,
    activeInAuto: true,
    activeInTransition: true,
    activeInEndgame: true,
    alternateDuringShifts: true,
  },
  tower: {
    autoPoints: 15,
    levels: [
      { level: 1, points: 10 },
      { level: 2, points: 20 },
      { level: 3, points: 30 },
    ],
    // Simulator awards the mid rung after a short, stationary dock.
    climbLevel: 2,
    climbHoldS: 2.5,
    zoneDepthM: 1.5,
  },
  timing: {
    autoS: 20,
    transitionS: 10,
    shiftS: 25,
    shifts: 4,
    endgameS: 30,
  },
  starts: {
    red: { x: -5.35, z: -2.85, yaw: Math.PI / 2 },
    blue: { x: 5.35, z: 2.85, yaw: -Math.PI / 2 },
  },
  parScore: 40,
}

export const GAME_DEFINITIONS: Record<string, GameDefinition> = {
  [REBUILT.id]: REBUILT,
}
