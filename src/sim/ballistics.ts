import type { ShotZone } from './types'

/**
 * Shared FUEL launch maths. One source of truth for the shot solution, the HUD
 * range verdict and the shooting band painted on the carpet.
 *
 * A REBUILT HUB opening is a 1.06 m hexagon whose front edge is 1.83 m above
 * the carpet, so a scoring ball has to arrive *descending*. For a fixed exit
 * speed there is exactly one high arc and one flat arc through that point; the
 * flat one is still climbing, so only the high root can score. That root only
 * exists below a maximum range and only above a minimum angle-limited range.
 */

export const GRAVITY = 9.81
/** Height of the FUEL exit point above the carpet, in meters. */
export const MUZZLE_Y = 0.58
/** Steepest hood angle on the launcher. */
export const MAX_HOOD_RAD = (80 * Math.PI) / 180

export interface LaunchSolution {
  angleRad: number
  zone: ShotZone
}

/** Height the ball must gain between the muzzle and the HUB opening. */
export function openingRise(openingHeightM: number): number {
  return openingHeightM + 0.02 - MUZZLE_Y
}

/** High-arc solution that drops through the opening. */
export function solveLaunch(
  exitSpeedMs: number,
  distanceM: number,
  riseM: number,
): LaunchSolution {
  if (distanceM < 0.4 || exitSpeedMs <= 0) {
    return { angleRad: Math.PI / 4, zone: 'far' }
  }
  const v2 = exitSpeedMs * exitSpeedMs
  const discriminant =
    v2 * v2 - GRAVITY * (GRAVITY * distanceM * distanceM + 2 * riseM * v2)
  if (discriminant < 0) {
    // No launch angle reaches the opening at this speed.
    return { angleRad: Math.PI / 4, zone: 'far' }
  }
  const required = Math.atan((v2 + Math.sqrt(discriminant)) / (GRAVITY * distanceM))
  if (required > MAX_HOOD_RAD) {
    // Too close: the needed arc is steeper than the hood can pitch, so the ball
    // hits the HUB face instead of dropping in.
    return { angleRad: MAX_HOOD_RAD, zone: 'close' }
  }
  return { angleRad: required, zone: 'good' }
}

/** Furthest distance that still has a descending solution. */
export function maxRange(exitSpeedMs: number, riseM: number): number {
  const v2 = exitSpeedMs * exitSpeedMs
  const inside = 1 - (2 * GRAVITY * riseM) / v2
  if (inside <= 0) return 0
  return (v2 / GRAVITY) * Math.sqrt(inside)
}

/** Closest distance the hood can still lob into the opening. */
export function minRange(exitSpeedMs: number, riseM: number): number {
  const far = maxRange(exitSpeedMs, riseM)
  if (far <= 0.4) return far
  let low = 0.4
  let high = far
  // Zone is 'close' below the threshold and 'good' above it, so bisect.
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2
    if (solveLaunch(exitSpeedMs, mid, riseM).zone === 'close') low = mid
    else high = mid
  }
  return high
}

export interface ShootingBand {
  minM: number
  maxM: number
}

/** Distance band a robot can score from at full flywheel speed. */
export function shootingBand(exitSpeedMs: number, riseM: number): ShootingBand {
  return {
    minM: minRange(exitSpeedMs, riseM),
    maxM: maxRange(exitSpeedMs, riseM),
  }
}
