import type { FieldElement, GameDefinition } from './types'
import {
  BUMP,
  DEPOT,
  HUB,
  OUTPOST,
  PLAY_SURFACE,
  TOWER,
  TRENCH,
  ZONES,
} from './fieldSpec'

/**
 * REBUILT field element positions, taken straight from the CAD-measured
 * dimensions in `fieldSpec.ts` (2026 FRC field model, GE-26x00 assemblies).
 *
 * Simulator coordinates: metres, y up, x along the long axis (RED at -x), z
 * across the field. `sim.x = cad.x` and `sim.z = cad.y`, so the CAD's across-the-
 * field values land on z.
 *
 * The obstacles form a continuous barrier on each side of the CENTER LINE at
 * |x| = 120.00 .. 167.00 in, which is exactly the ALLIANCE ZONE boundary band:
 * the HUB fills the middle 47 in, a BUMP flanks it on each side (73.08 in) and a
 * TRENCH reaches from each BUMP to the guardrail (65.65 in). A robot crossing
 * between the ALLIANCE ZONE and the NEUTRAL ZONE therefore has to go over a BUMP
 * or through a TRENCH, never around them.
 */

/** HUB: 47.00 in square. `size[1]` is the 72.00 in funnel rim, the tallest point. */
export const HUB_SIZE_M: [number, number, number] = [
  HUB.footprintM,
  HUB.rimHeightM,
  HUB.footprintM,
]
/** Half the 41.932 in across-flats opening: the apothem of the scoring hexagon. */
export const HUB_OPENING_RADIUS_M = HUB.openingApothemM

/** BUMP: 44.40 in deep (crossing direction), 6.51 in crest, 73.08 in wide. */
export const BUMP_SIZE_M: [number, number, number] = [
  BUMP.depthM,
  BUMP.crestM,
  BUMP.widthM,
]
/** 0.61 in vertical lip at the base of each 15 degree ramp. */
export const BUMP_LIP_M = BUMP.lipM
/** |z| of each BUMP centre: 56.93 in, i.e. 20.39 .. 93.47 in off the CENTER LINE. */
export const BUMP_Z_M = BUMP.centerZM

/**
 * TRENCH: 47.00 in deep, 40.25 in tall, 65.65 in across, with the 50.34 in x
 * 22.25 in underpass between its legs.
 */
export const TRENCH_SIZE_M: [number, number, number] = [
  TRENCH.depthM,
  TRENCH.heightM,
  TRENCH.widthM,
]
export const TRENCH_CLEAR_WIDTH_M = TRENCH.clearWidthM
export const TRENCH_CLEAR_HEIGHT_M = TRENCH.clearHeightM
/** |z| of each TRENCH centre: 96.50 .. 162.10 in, outboard of the BUMP. */
export const TRENCH_Z_M = TRENCH.centerZM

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

function createElements(): FieldElement[] {
  const elements: FieldElement[] = []

  // One HUB per alliance, centred 143.50 in (3.645 m) off the CENTER LINE and
  // 182.11 in from its ALLIANCE WALL, so the whole HUB sits in the NEUTRAL ZONE
  // with its alliance-facing wall flush with the ALLIANCE ZONE line.
  elements.push(...mirrored('hub', 'hub', HUB.centerM, 0, HUB_SIZE_M))

  // Four BUMPS, two flanking each HUB (73.08 in wide, 44.40 in deep).
  elements.push(...mirrored('bump-n', 'bump', BUMP.centerXM, BUMP_Z_M, BUMP_SIZE_M))
  elements.push(...mirrored('bump-s', 'bump', BUMP.centerXM, -BUMP_Z_M, BUMP_SIZE_M))

  // Four TRENCHES, one outboard of each BUMP, reaching to the guardrail.
  elements.push(...mirrored('trench-n', 'trench', TRENCH.centerXM, TRENCH_Z_M, TRENCH_SIZE_M))
  elements.push(...mirrored('trench-s', 'trench', TRENCH.centerXM, -TRENCH_Z_M, TRENCH_SIZE_M))

  // One TOWER per alliance against the ALLIANCE WALL: 49.25 in wide, 47.00 in
  // deep, 78.25 in tall. On the RED end it spans z = -36.00 .. 13.25 in, so its
  // centre is 11.375 in on the -z side; BLUE is mirrored.
  elements.push(
    { id: 'tower-red', kind: 'tower', team: 'red', x: -TOWER.centerXM, z: TOWER.centerZM, size: [TOWER.depthM, TOWER.heightM, TOWER.widthM] },
    { id: 'tower-blue', kind: 'tower', team: 'blue', x: TOWER.centerXM, z: -TOWER.centerZM, size: [TOWER.depthM, TOWER.heightM, TOWER.widthM] },
  )

  // One DEPOT per alliance: a 42.00 in x 27.00 in staging bin flat on the
  // carpet against the wall, at z = 55.00 .. 97.00 in on the RED end.
  elements.push(
    { id: 'depot-red', kind: 'depot', team: 'red', x: -DEPOT.centerXM, z: DEPOT.centerZM, size: [DEPOT.depthM, DEPOT.heightM, DEPOT.widthM] },
    { id: 'depot-blue', kind: 'depot', team: 'blue', x: DEPOT.centerXM, z: -DEPOT.centerZM, size: [DEPOT.depthM, DEPOT.heightM, DEPOT.widthM] },
  )

  // One OUTPOST per alliance, outside the ALLIANCE WALL at the -z corner on the
  // RED end (z = -164.37 .. -108.00 in); it feeds FUEL through the wall.
  elements.push(
    { id: 'outpost-red', kind: 'outpost', team: 'red', x: -OUTPOST.centerXM, z: OUTPOST.centerZM, size: [OUTPOST.depthM, OUTPOST.heightM, OUTPOST.widthM] },
    { id: 'outpost-blue', kind: 'outpost', team: 'blue', x: OUTPOST.centerXM, z: -OUTPOST.centerZM, size: [OUTPOST.depthM, OUTPOST.heightM, OUTPOST.widthM] },
  )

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
    'This is a simplified, browser-scale approximation of REBUILT — not competition-accurate. Field dimensions come from the official 2026 CAD, but robot counts, FUEL quantity and climb detection are simplified; see README for the exact deviations.',
  field: {
    lengthM: PLAY_SURFACE.lengthM,
    widthM: PLAY_SURFACE.widthM,
    wallHeightM: 0.6,
  },
  elements: createElements(),
  piece: {
    name: 'FUEL',
    // Official FUEL: 5.91 in (15.0 cm) foam sphere, 0.203-0.227 kg.
    radiusM: 0.075,
    massKg: 0.215,
    // The real field stages 504 FUEL: 24 in each of the 2 DEPOTS, 24 in each of
    // the 2 OUTPOST chutes, up to 8 preloaded per robot and the rest loose in the
    // NEUTRAL ZONE. This sim stages 240 so a browser can run it, but the ratios
    // and the positions are the real ones: 24 DEPOT, 24 chute, 192 neutral (16 of
    // which are preloaded). The NEUTRAL ZONE is 334 in deep and full width, so
    // the loose FUEL is spread across it rather than stacked in a small corral.
    count: 240,
    // 8 FUEL per robot is the maximum a drive team may preload (up to 48 total).
    preload: 8,
    // FUEL is a high-visibility orange foam sphere so it reads on gray carpet.
    color: 0xffa62b,
    spawnZones: [
      // NEUTRAL ZONE: |x| <= 167.00 in, |z| <= 158.84 in. The two HUBs and their
      // BUMPs and TRENCHes form a barrier wall at |x| = 121..167 in, so the loose
      // share is laid out in the open centre corridor between them: 4.6 m along
      // the long axis and 5.6 m across, three pieces deep, at roughly the density
      // a real field crew stages by hand.
      {
        x: 0,
        z: 0,
        widthM: 4.6,
        depthM: 5.6,
        count: 192,
        layers: 3,
      },
      // 24 FUEL per DEPOT (12 per alliance), piled inside the steel barrier.
      { x: -DEPOT.centerXM, z: DEPOT.centerZM, widthM: 0.6, depthM: 1.0, count: 12, layers: 2 },
      { x: DEPOT.centerXM, z: -DEPOT.centerZM, widthM: 0.6, depthM: 1.0, count: 12, layers: 2 },
      // 24 FUEL per OUTPOST chute (12 per alliance). The chute itself sits outside
      // the ALLIANCE WALL, so the eight pieces a side spill into the corner of the
      // alliance zone at 0.72 m, as they do when a Human Player loads them.
      {
        x: -(PLAY_SURFACE.halfLengthM - 0.62),
        z: OUTPOST.centerZM + 0.3,
        widthM: 0.5,
        depthM: 0.9,
        count: 12,
        heightM: 0.72,
        layers: 3,
      },
      {
        x: PLAY_SURFACE.halfLengthM - 0.62,
        z: -OUTPOST.centerZM - 0.3,
        widthM: 0.5,
        depthM: 0.9,
        count: 12,
        heightM: 0.72,
        layers: 3,
      },
    ],
  },
  hub: {
    points: 1,
    inactivePoints: 0,
    // The hexagonal funnel rim is the highest point of the HUB at 72.00 in, and
    // measures 41.932 in across flats (0.5325 m apothem).
    openingHeightM: HUB.rimHeightM,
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
    // Inside each ALLIANCE ZONE, between the ALLIANCE ZONE line (4.242 m) and the
    // ALLIANCE WALL (8.271 m), clear of the TOWER and the DEPOT.
    red: { x: -5.6, z: -2.6, yaw: Math.PI / 2 },
    blue: { x: 5.6, z: 2.6, yaw: -Math.PI / 2 },
  },
  // Matches the ENERGIZED ranking-point FUEL threshold rather than a small demo score.
  parScore: 100,
}

/**
 * The ALLIANCE ZONE line every HUB shot has to be launched from (G407), exposed
 * for the AI and the scoring check.
 */
export const ALLIANCE_ZONE_LINE_M = ZONES.allianceLineM

export const GAME_DEFINITIONS: Record<string, GameDefinition> = {
  [REBUILT.id]: REBUILT,
}
