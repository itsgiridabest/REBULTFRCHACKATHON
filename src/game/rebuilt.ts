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

  // TRENCHES connect each guardrail to a BUMP: 65.65 in (1.668 m) across the
  // field, 47 in (1.194 m) along it, 40.25 in (1.022 m) tall.
  elements.push(...mirrored('trench-n', 'trench', HUB_X, 3.29, [1.194, 1.022, 1.668]))
  elements.push(...mirrored('trench-s', 'trench', HUB_X, -3.29, [1.194, 1.022, 1.668]))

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
    // Official FUEL: 5.91 in (15.0 cm) foam sphere, 0.203-0.227 kg.
    radiusM: 0.075,
    massKg: 0.215,
    // The real field stages 504 FUEL: 24 in each of the 2 DEPOTS, 24 in each of
    // the 2 OUTPOST chutes, up to 8 preloaded per robot and 360-408 loose in the
    // 5.23 m x 1.83 m neutral-zone corral. Everything here is scaled to 240 so a
    // browser can simulate it, but the staging ratios and positions are the real
    // ones: 24 DEPOT, 24 chute, 192 neutral (16 of which are preloaded).
    count: 240,
    // 8 FUEL per robot is the maximum a drive team may preload (up to 48 total).
    preload: 8,
    // FUEL is a high-visibility orange foam sphere so it reads on gray carpet.
    color: 0xffa62b,
    spawnZones: [
      // Neutral zone: the corral is a 5.23 m wide, 1.83 m deep band on the
      // center line, split at the CENTER LINE (the sim uses one jittered field).
      { x: 0, z: 0, widthM: 1.83, depthM: 5.23, count: 192 },
      // 24 FUEL per DEPOT: 12 per alliance, piled behind the 1 in steel barrier.
      { x: -7.35, z: -2.6, widthM: 0.5, depthM: 0.8, count: 12, layers: 2 },
      { x: 7.35, z: -2.6, widthM: 0.5, depthM: 0.8, count: 12, layers: 2 },
      // 24 FUEL per OUTPOST chute: staged in the 15 degree chute at 0.714 m.
      {
        x: -7.2,
        z: -3.62,
        widthM: 0.36,
        depthM: 0.6,
        count: 12,
        heightM: 0.72,
        layers: 3,
      },
      {
        x: 7.2,
        z: -3.62,
        widthM: 0.36,
        depthM: 0.6,
        count: 12,
        heightM: 0.72,
        layers: 3,
      },
    ],
  },
  hub: {
    points: 1,
    inactivePoints: 0,
    // 41.7 in (1.06 m) hexagonal opening with its front edge 72 in (1.83 m)
    // above the carpet.
    openingHeightM: 1.83,
    openingRadiusM: 0.53,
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
  // Matches the ENERGIZED ranking-point FUEL threshold rather than a small demo score.
  parScore: 100,
}

export const GAME_DEFINITIONS: Record<string, GameDefinition> = {
  [REBUILT.id]: REBUILT,
}
