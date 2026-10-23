import type { ShotZone } from './types'
import { PHYSICS } from './config'

/**
 * Shared FUEL launch maths. One source of truth for the shot solution, the HUD
 * range verdict, the shooting band painted on the carpet, and the shot lead.
 *
 * A REBUILT HUB opening is a 1.06 m hexagon whose front edge is 1.83 m above
 * the carpet, so a scoring ball has to arrive *descending*. For a fixed exit
 * speed there is exactly one steep arc and one flat arc through that point; the
 * flat one is still climbing, so only the steep root can score.
 *
 * The FUEL body is damped (air drag is real for a 0.2 kg foam ball), which
 * costs roughly a quarter of its speed over a two second lob. A vacuum solution
 * therefore lands 0.2-0.7 m short, so the arc is integrated here with the same
 * step, gravity and damping the physics runs.
 */

export const GRAVITY = PHYSICS.gravity
/** Height of the FUEL exit point above the carpet, in meters. */
export const MUZZLE_Y = 0.58
/** Steepest hood angle on the launcher. */
export const MAX_HOOD_RAD = (80 * Math.PI) / 180
/**
 * Linear drag on a FUEL ball (1/s). FuelManager gives every piece this damping,
 * so the solver and the rigid body agree.
 */
export const BALL_DRAG = 0.16

const STEP_S = PHYSICS.fixedStepS
const MAX_FLIGHT_S = 8

export interface FlightArc {
  /** Horizontal distance covered when the ball drops back through the rise. */
  rangeM: number
  timeS: number
}

export interface LaunchSolution {
  angleRad: number
  zone: ShotZone
  /** Time from the launcher mouth to the descending crossing, in seconds. */
  timeS: number
}

export interface AimSolution {
  /** World yaw the launcher should point at. */
  yaw: number
  /** Distance from the launcher mouth to the target, not from robot center. */
  distanceM: number
  /** Chassis heading error to the aim point. */
  aimErrorRad: number
  muzzleX: number
  muzzleZ: number
}

/**
 * Integrate one shot exactly the way the physics world will: gravity, then the
 * per-step damping Rapier applies, then position. Returns null when the ball
 * never comes back down through `riseM` (it fell short or never got there).
 */
export function simulateArc(
  exitSpeedMs: number,
  angleRad: number,
  riseM: number,
  alongSpeedMs = 0,
  stepS = STEP_S,
): FlightArc | null {
  let velocityX = exitSpeedMs * Math.cos(angleRad) + alongSpeedMs
  let velocityY = exitSpeedMs * Math.sin(angleRad)
  const damping = 1 / (1 + BALL_DRAG * stepS)
  let x = 0
  let y = 0
  let time = 0
  while (time < MAX_FLIGHT_S) {
    const previousY = y
    velocityY -= GRAVITY * stepS
    velocityX *= damping
    velocityY *= damping
    x += velocityX * stepS
    y += velocityY * stepS
    time += stepS
    if (previousY >= riseM && y < riseM) return { rangeM: x, timeS: time }
  }
  return null
}

/**
 * How far a horizontal velocity carries a FUEL ball over `timeS`, including the
 * drag the shot inherits. Used to lead the HUB when the robot is moving.
 */
export function dragTravel(timeS: number, stepS = STEP_S): number {
  if (timeS <= 0) return 0
  const q = 1 / (1 + BALL_DRAG * stepS)
  const steps = Math.max(1, Math.round(timeS / stepS))
  return (stepS * q * (1 - q ** steps)) / (1 - q)
}

/**
 * Aim from the launcher mouth, not the chassis centre. The muzzle sits ahead of
 * the robot, so using the centre distance overshoots every shot by the offset.
 * Two passes are enough for the aim direction and muzzle to converge.
 */
export function solveAim(
  origin: { x: number; z: number; yaw: number },
  target: { x: number; z: number },
  muzzleOffsetM: number,
  aimRangeRad: number,
): AimSolution {
  let yaw = origin.yaw
  let muzzleX = origin.x
  let muzzleZ = origin.z
  let distanceM = Math.hypot(target.x - origin.x, target.z - origin.z)
  let aimErrorRad = 0

  for (let pass = 0; pass < 3; pass += 1) {
    muzzleX = origin.x + Math.sin(yaw) * muzzleOffsetM
    muzzleZ = origin.z + Math.cos(yaw) * muzzleOffsetM
    const dx = target.x - muzzleX
    const dz = target.z - muzzleZ
    distanceM = Math.hypot(dx, dz)
    const targetYaw = Math.atan2(dx, dz)
    aimErrorRad = Math.atan2(
      Math.sin(targetYaw - origin.yaw),
      Math.cos(targetYaw - origin.yaw),
    )
    yaw = origin.yaw + Math.max(-aimRangeRad, Math.min(aimRangeRad, aimErrorRad))
  }

  return { yaw, distanceM, aimErrorRad, muzzleX, muzzleZ }
}

/** Height the ball must gain between the muzzle and the HUB opening. */
export function openingRise(openingHeightM: number): number {
  return openingHeightM + 0.02 - MUZZLE_Y
}

interface PeakArc extends FlightArc {
  angleRad: number
}

const peakCache = new Map<string, PeakArc>()

/** Steepest-reaching arc: the angle of maximum range and what it reaches. */
export function peakArc(exitSpeedMs: number, riseM: number): PeakArc {
  const key = `${exitSpeedMs.toFixed(2)}|${riseM.toFixed(3)}`
  const cached = peakCache.get(key)
  if (cached) return cached

  // Coarse scan, then refine around the best angle.
  let best: PeakArc = { angleRad: Math.PI / 4, rangeM: 0, timeS: 0 }
  const step = (MAX_HOOD_RAD - 0.2) / 48
  for (let angle = 0.2; angle <= MAX_HOOD_RAD; angle += step) {
    const arc = simulateArc(exitSpeedMs, angle, riseM)
    if (arc && arc.rangeM > best.rangeM) best = { angleRad: angle, rangeM: arc.rangeM, timeS: arc.timeS }
  }
  for (let i = 0; i < 18; i += 1) {
    const span = step / 2 ** i
    for (const angle of [best.angleRad - span, best.angleRad + span]) {
      if (angle <= 0.1 || angle > MAX_HOOD_RAD) continue
      const arc = simulateArc(exitSpeedMs, angle, riseM)
      if (arc && arc.rangeM > best.rangeM) {
        best = { angleRad: angle, rangeM: arc.rangeM, timeS: arc.timeS }
      }
    }
  }

  if (peakCache.size > 256) peakCache.clear()
  peakCache.set(key, best)
  return best
}

/**
 * Solve the steep (scoring) arc for a distance. `zone` mirrors what the HUD and
 * the AI use: 'close' when even the steepest hood angle overshoots the HUB face,
 * 'far' when the flywheel cannot reach, 'good' when the ball drops in.
 */
export function solveLaunch(
  exitSpeedMs: number,
  distanceM: number,
  riseM: number,
): LaunchSolution {
  if (distanceM < 0.4 || exitSpeedMs <= 0) {
    return { angleRad: Math.PI / 4, zone: 'far', timeS: 0 }
  }

  const peak = peakArc(exitSpeedMs, riseM)
  if (distanceM > peak.rangeM) {
    // Short: fire the best arc available, the ball lands in front of the HUB.
    return { angleRad: peak.angleRad, zone: 'far', timeS: peak.timeS }
  }

  const steepest = simulateArc(exitSpeedMs, MAX_HOOD_RAD, riseM)
  if (!steepest || steepest.rangeM > distanceM) {
    // Too close: the needed arc is steeper than the hood can pitch.
    const fallback = steepest ?? peak
    return { angleRad: MAX_HOOD_RAD, zone: 'close', timeS: fallback.timeS }
  }

  // Range falls monotonically from the peak angle to the hood limit, so the
  // steep scoring root is a bisection in that window.
  let low = peak.angleRad
  let high = MAX_HOOD_RAD
  for (let i = 0; i < 18; i += 1) {
    const mid = (low + high) / 2
    const arc = simulateArc(exitSpeedMs, mid, riseM)
    if (!arc || arc.rangeM > distanceM) low = mid
    else high = mid
  }
  const angleRad = (low + high) / 2
  const arc = simulateArc(exitSpeedMs, angleRad, riseM)
  return { angleRad, zone: 'good', timeS: arc?.timeS ?? peak.timeS }
}

/** Furthest distance that still has a descending solution. */
export function maxRange(exitSpeedMs: number, riseM: number): number {
  return peakArc(exitSpeedMs, riseM).rangeM
}

/** Closest distance the hood can still lob into the opening. */
export function minRange(exitSpeedMs: number, riseM: number): number {
  return simulateArc(exitSpeedMs, MAX_HOOD_RAD, riseM)?.rangeM ?? 0
}

/**
 * Slowest exit speed whose steepest hood arc still climbs through the rise. A
 * real flywheel can be throttled down for a close shot; below this speed the
 * ball cannot get above the opening at all.
 */
export function minimumExitSpeed(riseM: number): number {
  // At the hood limit the vertical component is speed * sin(angle), so the
  // slowest launch that still peaks above the opening divides by sin.
  return Math.sqrt(2 * GRAVITY * Math.max(0, riseM)) / Math.sin(MAX_HOOD_RAD)
}

export interface LaunchPlan extends LaunchSolution {
  /** Exit speed the launcher should actually run at, in m/s. */
  exitSpeedMs: number
  /** True when the wheel had to be throttled below full speed to score. */
  throttled: boolean
}

/**
 * Pick the arc AND the wheel speed for a shot. At full speed a steep hood has a
 * minimum range: closer than that, the descending arc sails over the opening.
 * A driver fixes this by feathering the trigger, so the solver throttles the
 * flywheel until the ball drops through, which means there is no dead zone in
 * front of the HUB.
 */
export function solveShot(
  maxExitSpeedMs: number,
  distanceM: number,
  riseM: number,
): LaunchPlan {
  const full = solveLaunch(maxExitSpeedMs, distanceM, riseM)
  if (full.zone !== 'close') return { ...full, exitSpeedMs: maxExitSpeedMs, throttled: false }

  const floor = Math.max(maxExitSpeedMs * 0.4, minimumExitSpeed(riseM) * 1.15)
  for (let scale = 0.94; scale >= floor / maxExitSpeedMs; scale -= 0.03) {
    const speed = maxExitSpeedMs * scale
    const shot = solveLaunch(speed, distanceM, riseM)
    if (shot.zone === 'good') return { ...shot, exitSpeedMs: speed, throttled: true }
  }

  // Inside the shortest arc the hood can make: lob it at the slowest wheel that
  // still clears the rim. It leaves the mouth hard enough to fall through the
  // opening, so the trigger never locks just because the HUB is close.
  const slow = Math.max(floor, minimumExitSpeed(riseM) * 1.15)
  const lob = solveLaunch(slow, distanceM, riseM)
  return { ...lob, zone: 'good', exitSpeedMs: slow, throttled: true }
}

export interface ShootingBand {
  minM: number
  maxM: number
}

/**
 * Distance band a robot can score from, measured from the robot centre when a
 * muzzle offset is supplied (the HUD/painted band use centre distance, while
 * the arc itself is solved from the launcher mouth). The near edge is the
 * shortest arc the throttled wheel can produce, not the full-speed minimum: a
 * robot can score right up against its HUB by slowing the flywheel down.
 */
export function shootingBand(
  exitSpeedMs: number,
  riseM: number,
  muzzleOffsetM = 0,
): ShootingBand {
  const slowest = Math.max(exitSpeedMs * 0.4, minimumExitSpeed(riseM) * 1.15)
  // The centre cannot get closer than roughly a bumper plus the muzzle, so the
  // near edge never collapses to zero even when the lob lands on the robot.
  return {
    minM: Math.max(muzzleOffsetM + 0.3, minRange(slowest, riseM) + muzzleOffsetM),
    maxM: maxRange(exitSpeedMs, riseM) + muzzleOffsetM,
  }
}
