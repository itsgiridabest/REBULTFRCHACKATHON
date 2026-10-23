import type { FieldElement, GameDefinition } from './types'

/**
 * Official 2026 REBUILT dimensions, converted from the field dimension drawings
 * (FE-2026 rev B) and the game manual §5. Every inch value is quoted next to
 * the metre it becomes, so the geometry can be checked against the drawings.
 *
 * Playing surface (inside the perimeter walls):
 *   604.20 in x 317.688 in  ->  15.3467 m x 8.0693 m
 * The welded perimeter is 651.22 in x 325.61 in overall; the ALLIANCE WALLS sit
 * 23.51 in in from each end (the driver-station decking) and the long guardrails
 * are 3.96 in thick, which is what leaves the 604.20 x 317.688 playing surface.
 */
const IN = 0.0254
const HALF_LENGTH = (604.2 * IN) / 2 // 7.6733 m

/** Each HUB centre is 158.60 in from its ALLIANCE WALL (manual §5.4). */
const HUB_DISTANCE_FROM_WALL = 158.6 * IN // 4.0284 m
const HUB_X = HALF_LENGTH - HUB_DISTANCE_FROM_WALL // 3.6449 m = 143.50 in

/** HUB: 47.00 in square, 72.000 in tall, 41.932 in hexagonal top opening. */
export const HUB_SIZE_M: [number, number, number] = [47 * IN, 72 * IN, 47 * IN]
/** Hexagon circumradius: the drawing's 3x 41.932 outside dimensions. */
export const HUB_OPENING_RADIUS_M = (41.932 * IN) / 2

/** BUMP: 44.40 in deep (crossing direction), 73.00 in wide, 6.56 in crest. */
export const BUMP_SIZE_M: [number, number, number] = [44.4 * IN, 6.56 * IN, 73 * IN]
/** 0.61 in vertical lip at the base of each 15 degree ramp. */
export const BUMP_LIP_M = 0.61 * IN

/**
 * TRENCH: 65.65 in across the field, 47.00 in deep, 40.25 in tall, with a
 * 50.34 in x 22.25 in underpass a robot drives through.
 */
export const TRENCH_SIZE_M: [number, number, number] = [47 * IN, 40.25 * IN, 65.65 * IN]
export const TRENCH_CLEAR_WIDTH_M = 50.34 * IN
export const TRENCH_CLEAR_HEIGHT_M = 22.25 * IN

/**
 * The obstacles tile the half width: HUB half (23.50 in) + BUMP (73.00 in) puts
 * the BUMP outer edge 96.50 in off the centre line, and the TRENCH arm reaches
 * in from the guardrail, so its outer end lands on the rail.
 */
export const BUMP_Z_M = HUB_SIZE_M[2] / 2 + BUMP_SIZE_M[2] / 2 // 1.5240 m
export const TRENCH_Z_M = BUMP_Z_M + BUMP_SIZE_M[2] / 2 + TRENCH_SIZE_M[2] / 2 // 3.2849 m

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
 * Sources: 2026 FRC Game Manual §5 ARENA (frcmanual.com/2026/arena) and the
 * official 2026 field dimension drawings (FE-2026, GE-26x00).
 */
function createElements(): FieldElement[] {
  const elements: FieldElement[] = []

  // One HUB per alliance, 158.60 in (4.028 m) from its ALLIANCE WALL.
  elements.push(...mirrored('hub', 'hub', HUB_X, 0, HUB_SIZE_M))

  // Four BUMPS, two flanking each HUB: 73.00 in wide, 44.40 in deep, 6.56 in
  // crest with a 15 degree ramp either side.
  elements.push(...mirrored('bump-n', 'bump', HUB_X, BUMP_Z_M, BUMP_SIZE_M))
  elements.push(...mirrored('bump-s', 'bump', HUB_X, -BUMP_Z_M, BUMP_SIZE_M))

  // One TOWER per alliance, integrated into the alliance wall.
  elements.push(...mirrored('tower', 'tower', HALF_LENGTH - 0.65, 2.55, [1.143, 1.988, 1.251]))

  // One DEPOT per alliance along the alliance wall: 42 in x 27 in outside.
  elements.push(...mirrored('depot', 'depot', HALF_LENGTH - 0.55, -2.6, [27 * IN, 0.05, 42 * IN]))

  // TRENCHES: one outboard of each BUMP, its arm reaching in from the guardrail.
  elements.push(...mirrored('trench-n', 'trench', HUB_X, TRENCH_Z_M, TRENCH_SIZE_M))
  elements.push(...mirrored('trench-s', 'trench', HUB_X, -TRENCH_Z_M, TRENCH_SIZE_M))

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
    lengthM: 604.2 * IN,
    widthM: 317.688 * IN,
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
      // 24 FUEL per DEPOT: 12 per alliance, piled behind the steel barrier.
      { x: -(HALF_LENGTH - 0.55), z: -2.6, widthM: 0.5, depthM: 0.8, count: 12, layers: 2 },
      { x: HALF_LENGTH - 0.55, z: -2.6, widthM: 0.5, depthM: 0.8, count: 12, layers: 2 },
      // 24 FUEL per OUTPOST chute: staged in the 15 degree chute at 0.714 m.
      {
        x: -(HALF_LENGTH - 0.42),
        z: -3.62,
        widthM: 0.36,
        depthM: 0.6,
        count: 12,
        heightM: 0.72,
        layers: 3,
      },
      {
        x: HALF_LENGTH - 0.42,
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
    // The hexagon's rim (its highest, front edge) is 72 in above the carpet and
    // measures 41.932 in across the corners.
    openingHeightM: 72 * IN,
    openingRadiusM: HUB_OPENING_RADIUS_M,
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
