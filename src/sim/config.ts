/**
 * Units: meters, seconds, kilograms, radians.
 * Coordinate system: y is up, +x runs down the long axis of the field toward the
 * blue alliance wall, +z runs across the field. Field center is the origin.
 */
export const FIELD = {
  /**
   * Playing surface between the ALLIANCE WALLS and the long guardrails:
   * 651.22 in x 317.688 in (16.541 m x 8.069 m). These are the CAD's inner
   * faces: the driver-station decking sits outside the 325.61 in half length
   * and the guardrail polycarbonate outside the 158.844 in half width.
   */
  widthM: 8.0693,
  lengthM: 16.5410,
  wallHeightM: 0.6,
  carpetFriction: 0.85,
} as const

export const PHYSICS = {
  /** Fixed physics step. AI and rendering run on separate schedules. */
  fixedStepS: 1 / 60,
  gravity: 9.81,
  maxSubSteps: 5,
} as const

export const ROBOT_LIMITS = {
  massKg: 60,
  /** Simplification: robots are constrained to planar motion. */
  yawInertiaKgM2: 7.5,
  linearDamping: 0.25,
  angularDamping: 1.2,
} as const

export const CAMERA = {
  distanceM: 6.6,
  heightM: 4.8,
  lookAtHeightM: 0.42,
  smoothing: 5.5,
  fovDeg: 54,
  /** Seconds of velocity the camera leads the robot by. */
  lookAheadS: 0.22,
  /** Extra chase distance at top speed. */
  speedPullbackM: 0.14,
  /** FOV widening at top speed, in degrees. */
  speedFovDeg: 5,
  /** Vertical FOV of the top-down strategic camera. */
  strategicFovDeg: 50,
  /** Carpet margin left around the field in the strategic frame, in metres. */
  strategicMarginM: 0.8,
} as const
