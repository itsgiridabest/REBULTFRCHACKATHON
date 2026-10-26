/**
 * 2026 REBUILT field geometry, measured from the official Onshape field model
 * ("FE-2026- REBUILT Playing Field.step", exported from the FIRST public CAD
 * document 8a691e28680da30504859fce) and cross-checked against the game manual
 * §5 and the FE-2026 dimension drawings.
 *
 * Every number here is a CAD measurement unless a comment says otherwise, and
 * each inch value is written next to the metre it becomes. The CAD frame is
 * x along the long axis (negative = RED), y across the field, z up, with the
 * carpet top at z = 0. The simulator uses y up, so:
 *
 *   sim.x = cad.x   sim.y = cad.z   sim.z = cad.y
 *
 * Measured assemblies (world-space bounding boxes of the exported instances):
 *   HUB     47.00 x 47.00, walls to 50.12, roof deck 59.64, funnel rim 72.00
 *   BUMP    44.40 deep, 73.08 wide, 6.51 crest
 *   TRENCH  47.00 deep, 65.65 wide, 40.25 tall, 50.34 x 22.25 underpass
 *   TOWER   47.00 deep, 49.25 wide, 78.25 tall, rungs at 27 / 45 / 63
 *   OUTPOST 38.45 x 56.37, 78.13 tall, outside the ALLIANCE WALL
 *   DEPOT   27.00 x 42.00, 1.125 tall, on the carpet against the wall
 */

const IN = 0.0254

const inches = (value: number) => value * IN

/**
 * Playing surface: the carpet between the ALLIANCE WALLS and the long
 * GUARDRAILS. The 651.22 in perimeter length is the inner face of each
 * ALLIANCE WALL (the driver-station decking sits outside it), and 317.688 in is
 * the inner face of the guardrail polycarbonate.
 */
export const PLAY_SURFACE = {
  lengthIn: 651.22,
  widthIn: 317.688,
  halfLengthIn: 325.61,
  halfWidthIn: 158.844,
  lengthM: inches(651.22), // 16.5410
  widthM: inches(317.688), // 8.0693
  halfLengthM: inches(325.61), // 8.2705
  halfWidthM: inches(158.844), // 4.0346
  wallHeightIn: 78.25,
  guardrailHeightIn: 20,
} as const

/**
 * GUARDRAIL (manual §5.2): 20 in of clear polycarbonate between aluminium top and
 * bottom rails along both long sides, with FOUR gates for robot access — two in
 * each long side. Each gate is a 38 in open pass-through; gates are closed and
 * shielded during a match, so the sealed barrier is unbroken either side of them.
 *
 * `gateCentersM` is the field-frame x of the gates in ONE long side, and both
 * long sides carry the same two, so the field has four gates in total (not four
 * per side). Each centre sits clear of the HUB/TRENCH envelope (|x| = 3.05 ..
 * 4.24 m), so a gate never opens into a portal or into the HUB, and each sits
 * near an ALLIANCE WALL where robots and game pieces are actually carried in.
 */
export const GUARDRAIL = {
  heightIn: 20.0,
  heightM: inches(20.0), // 0.5080
  gateWidthIn: 38.0,
  gateWidthM: inches(38.0), // 0.9652
  /** Field-frame x of the two gate centres in each long side. */
  gateCentersM: [-6.6, 6.6] as const,
  /** Gates per long side and across the whole field, per §5.2. */
  gatesPerSide: 2,
  gateCount: 4,
} as const

/**
 * Field markings (manual §5.3): every line is 2 in gaffer tape, never paint.
 *
 * The visible lines are a white CENTER LINE across the field, the alliance-colored
 * ROBOT STARTING LINE at 158.60 in in from each ALLIANCE WALL (the ALLIANCE ZONE
 * boundary), and a white HUMAN STARTING LINE whose near edge is 24 in off the
 * wall's bottom square tube.
 */
export const MARKINGS = {
  tapeWidthIn: 2.0,
  tapeWidthM: inches(2.0), // 0.0508
  humanStartingLineIn: 24.0,
  humanStartingLineM: inches(24.0), // 0.6096
} as const

/**
 * DRIVER STATION (manual §5.9.1): a 36.8 in diamond-plate base, a 42 in clear
 * upper panel and a top rail, three per ALLIANCE WALL. A 6 in sponsor panel sits
 * with its top 42.9 in above the carpet, and Driver Station 2 carries the match
 * timer.
 */
export const DRIVER_STATION = {
  baseIn: 36.8,
  baseM: inches(36.8), // 0.9347
  panelIn: 42.0,
  panelM: inches(42.0), // 1.0668
  /** The clear sheet is 72 in wide; three of them fill the 8.069 m wall. */
  panelWidthIn: 72.0,
  panelWidthM: inches(72.0), // 1.8288
  /** Console shelf, 69 in wide x 12.25 in deep (§5.9.1). */
  widthIn: 69.0,
  widthM: inches(69.0), // 1.7526
  sponsorPanelIn: 6.0,
  sponsorPanelM: inches(6.0), // 0.1524
  sponsorTopIn: 42.9,
  sponsorTopM: inches(42.9), // 1.0897
  /** Three per ALLIANCE WALL (§5.9). */
  count: 3,
  /** The sheet stands this far outside the ALLIANCE WALL face. */
  setbackM: 0.52,
} as const

/**
 * ALLIANCE ZONE: from the ALLIANCE WALL to the ALLIANCE ZONE tape, 158.60 in
 * (manual §5.3). The CAD puts 2 in alliance tape centred on |x| = 167.00 in,
 * i.e. 158.61 in in from the 325.61 in wall. Everything inside that line is
 * NEUTRAL ZONE, which is where both HUBs and all the field obstacles sit.
 */
export const ZONES = {
  /** Distance from the ALLIANCE WALL to the ALLIANCE ZONE boundary. */
  allianceDepthIn: 158.6,
  allianceDepthM: inches(158.6), // 4.0284
  /** |x| of the ALLIANCE ZONE boundary, measured from the field centre. */
  allianceLineIn: 167.0,
  allianceLineM: inches(167.0), // 4.2418
  /** Half depth of the NEUTRAL ZONE measured from the CENTER LINE. */
  neutralHalfDepthIn: 167.0,
  neutralHalfDepthM: inches(167.0),
} as const

/**
 * True when a robot centre at `x` can launch legally into its own HUB (G407).
 *
 * G407 is about the BUMPERS: a launch is legal while they are "partially or
 * fully within their ALLIANCE ZONE", so a robot whose bumper still reaches back
 * across the line is legal even though its centre is outside. Pass the half
 * extent of the robot along x as `bumperReachM` to get that reading; the default
 * of 0 is the stricter "centre inside the zone" test.
 */
export function inAllianceZone(team: 'red' | 'blue', x: number, bumperReachM = 0): boolean {
  const limit = ZONES.allianceLineM - bumperReachM
  return team === 'red' ? x <= -limit : x >= limit
}

/**
 * HUB (GE-26300). The body is a 47 in box whose four walls top out at 50.12 in.
 * Above that a smaller riser box carries the roof deck at 59.64 in, and the
 * six-panel funnel rises from a 30 x 27 in throat at 56.44 in to the 72.00 in
 * rim. The scoring hexagon is 41.932 in across flats (two flats face ±z in
 * simulator coordinates), 48.42 in across corners.
 *
 * The HUB centre is 182.11 in from the ALLIANCE WALL, i.e. 23.50 in behind the
 * ALLIANCE ZONE line: the whole HUB is in the NEUTRAL ZONE and its alliance-side
 * face is flush with the zone boundary.
 */
export const HUB = {
  footprintIn: 47.0,
  footprintM: inches(47.0), // 1.1938
  wallHeightIn: 50.12,
  wallHeightM: inches(50.12), // 1.2730
  riserWidthIn: 39.83,
  riserWidthM: inches(39.83),
  riserHeightIn: 59.64,
  riserHeightM: inches(59.64), // 1.5149
  rimHeightIn: 72.0,
  rimHeightM: inches(72.0), // 1.8288
  funnelBaseIn: 56.44,
  funnelBaseM: inches(56.44), // 1.4336
  openingAcrossFlatsIn: 41.932,
  openingAcrossFlatsM: inches(41.932), // 1.0651
  openingApothemM: inches(41.932) / 2, // 0.5325
  openingAcrossCornersM: inches(48.42), // 1.2299
  throatIn: [30.0, 27.0] as const,
  throatM: [inches(30.0), inches(27.0)] as const,
  tagHeightIn: 44.25,
  tagHeightM: inches(44.25), // 1.1240
  /** Four ~40 in RGB light bars sit on the HUB's top angles (§5.4). */
  lightBarIn: 40.0,
  lightBarM: inches(40.0), // 1.0160
  exitHeightIn: 52.0,
  exitHeightM: inches(52.0),
  /** Distance from the ALLIANCE WALL to the HUB centre. */
  fromWallIn: 182.11,
  fromWallM: inches(182.11), // 4.6256
  /** |x| of the HUB centre: 325.61 - 182.11 = 143.50 in. */
  centerM: inches(143.5), // 3.6449
} as const

/**
 * BUMP (GE-26100): two 22.17 in HDPE ramps meeting at a 6.51 in crest, 73.08 in
 * wide, 44.40 in deep. 0.61 in vertical lip at each edge, then a 15 degree ramp
 * (arctan((6.51 - 0.61) / 21.90) = 15.0 deg). Ramps face both ways, so it can be
 * crossed in either direction along x.
 */
export const BUMP = {
  depthIn: 44.4,
  depthM: inches(44.4), // 1.1278
  widthIn: 73.08,
  widthM: inches(73.08), // 1.8562
  crestIn: 6.51,
  crestM: inches(6.51), // 0.1654
  lipIn: 0.61,
  lipM: inches(0.61), // 0.0155
  rampDeg: 15,
  /** Half the ramp run: (44.40 - 2 x 0.0) / 2 = 22.20 in. */
  halfRunM: inches(22.2),
  /** x extents, 121.30 .. 165.70 in; the BUMP is centred on the HUB. */
  centerXM: inches(143.5),
  /** z extents: 20.39 .. 93.47 in, i.e. centre 56.93 in off the CENTER LINE. */
  centerZM: inches(56.93), // 1.4460
  innerEdgeZM: inches(20.39),
  outerEdgeZM: inches(93.47),
} as const

/**
 * TRENCH (GE-26200): a portal 65.65 in wide (z), 47.00 in deep (x) and 40.25 in
 * tall, spanning from the GUARDRAIL to the adjacent BUMP. The clear passage is
 * 50.34 in wide x 22.25 in high, leaving 7.66 in legs. One sits outboard of each
 * BUMP, so both sides of the field have a TRENCH beside each HUB.
 */
export const TRENCH = {
  widthIn: 65.65,
  widthM: inches(65.65), // 1.6675
  depthIn: 47.0,
  depthM: inches(47.0), // 1.1938
  heightIn: 40.25,
  heightM: inches(40.25), // 1.0224
  clearWidthIn: 50.34,
  clearWidthM: inches(50.34), // 1.2786
  clearHeightIn: 22.25,
  clearHeightM: inches(22.25), // 0.5652
  legWidthM: inches((65.65 - 50.34) / 2), // 0.0651 m = 2.56 in per side pair
  centerXM: inches(143.5),
  /** z extents 96.50 .. 162.10 in; centre 129.30 in. */
  centerZM: inches(129.3), // 3.2842
  innerEdgeZM: inches(96.5),
  outerEdgeZM: inches(162.1),
} as const

/** TOWER (GE-26500): against the ALLIANCE WALL, 78.25 in tall. */
export const TOWER = {
  depthIn: 47.0,
  depthM: inches(47.0),
  widthIn: 49.25,
  widthM: inches(49.25),
  heightIn: 78.25,
  heightM: inches(78.25), // 1.9876
  /** RUNG centre heights above the carpet (manual §5.8). */
  rungsIn: [27.0, 45.0, 63.0] as const,
  rungsM: [inches(27.0), inches(45.0), inches(63.0)] as const,
  /** x extents 280.55 .. 327.55 in (the outer end laps the wall). */
  centerXM: inches(304.05),
  /** RED tower z extents -36.00 .. 13.25 in; BLUE is the mirror. */
  centerZM: inches(-11.375),
} as const

/**
 * Field-frame z of the three DRIVER STATIONS on the RED ALLIANCE WALL, in station
 * order. The assembly is not centred on the wall: manual §5.8 says "a TOWER is
 * integrated into each ALLIANCE WALL between DRIVER STATION 2 and DRIVER STATION
 * 3", so Station 2 and Station 3 flank the TOWER and Station 1 sits beside
 * Station 2.
 *
 * That ordering plus the measured TOWER, OUTPOST and wall extents fixes all
 * three centres without a free parameter: the OUTPOST fills the -z corner, the
 * tower (1.251 m wide, centred 0.289 m off the field centre line) sits between
 * Station 3 and Station 2, and the three 1.829 m sheets then fill the rest of the
 * 8.069 m wall. The two station-to-station spacings this produces — 1.829 m
 * across the tower and 1.829 m between neighbours — are exactly the 3.079 m and
 * 1.829 m station pitch in the CAD's driver-station sheets.
 *
 * The BLUE wall is this assembly turned 180 degrees, so blue stations are at
 * -z (the blue OUTPOST corner is the +z one).
 */
export const DRIVER_STATIONS_Z_M = [
  TOWER.centerZM + TOWER.widthM / 2 + DRIVER_STATION.panelWidthM * 1.5, // Station 1
  TOWER.centerZM + TOWER.widthM / 2 + DRIVER_STATION.panelWidthM / 2, // Station 2
  TOWER.centerZM - TOWER.widthM / 2 - DRIVER_STATION.panelWidthM / 2, // Station 3
] as const

/** OUTPOST (GE-26000): outside the ALLIANCE WALL, feeding through the corner. */
export const OUTPOST = {
  depthIn: 38.45,
  depthM: inches(38.45),
  widthIn: 56.37,
  widthM: inches(56.37),
  heightIn: 78.13,
  heightM: inches(78.13),
  centerXM: inches(344.06), // 324.84 .. 363.29
  /** RED outpost z extents -164.37 .. -108.00 in; BLUE is the mirror. */
  centerZM: inches(-136.185),
} as const

/** DEPOT (GE-26600): a 42 x 27 in steel-walled staging bin on the carpet. */
export const DEPOT = {
  widthIn: 42.0,
  widthM: inches(42.0), // 1.0668
  depthIn: 27.0,
  depthM: inches(27.0), // 0.6858
  heightIn: 1.125,
  heightM: inches(1.125),
  centerXM: inches(312.11), // 298.61 .. 325.61, against the wall
  /** RED depot z extents 55.00 .. 97.00 in; BLUE is the mirror. */
  centerZM: inches(76.0),
} as const

/**
 * Match timing and scoring, from manual §6 (Tables 6-2 and 6-4):
 *   AUTO 20 s, then a 10 s TRANSITION SHIFT, four 25 s ALLIANCE SHIFTS and a
 *   30 s END GAME. Both HUBs are active in AUTO, in the transition and in the
 *   END GAME; during the alliance shifts only one is active, and the alliance
 *   that scored more FUEL in AUTO has its HUB inactive in Shift 1.
 *   A FUEL is 1 point in an ACTIVE HUB and 0 in an inactive one. Scoring is
 *   assessed for 3 s after a HUB deactivates.
 *   TOWER: L1 15 in AUTO (max two robots) / 10 in TELEOP, L2 20, L3 30.
 */
export const SCORING = {
  fuelPoints: 1,
  inactiveFuelPoints: 0,
  deactivationGraceS: 3,
  tower: {
    autoLevel1: 15,
    teleopLevel1: 10,
    teleopLevel2: 20,
    teleopLevel3: 30,
    autoMaxLevel1Robots: 2,
  },
  /** MAJOR FOUL for launching FUEL into the HUB from outside the ALLIANCE ZONE. */
  illegalLaunchFoul: 15,
} as const

export const TIMING = {
  autoS: 20,
  teleopS: 140,
  transitionS: 10,
  shifts: 4,
  shiftS: 25,
  endgameS: 30,
} as const

/** Robot limits used by the sim (R103-R107). */
export const ROBOT_LIMITS_REAL = {
  perimeterIn: 110.0,
  heightIn: 30.0,
  extensionIn: 12.0,
  weightLb: 115.0,
  fuelPreloadMax: 8,
} as const
