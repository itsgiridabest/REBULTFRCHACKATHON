import { describe, expect, it } from 'vitest'
import {
  GRAVITY,
  dragTravel,
  maxRange,
  minimumExitSpeed,
  minRange,
  openingRise,
  peakArc,
  shootingBand,
  simulateArc,
  solveAim,
  solveLaunch,
  solveShot,
} from './ballistics'

const rise = openingRise(1.83)
const VECTOR = 9.5

describe('FUEL ballistics', () => {
  it('solves a descending high arc inside the hood limit', () => {
    const solution = solveLaunch(VECTOR, 5, rise)
    expect(solution.zone).toBe('good')
    expect(solution.angleRad).toBeGreaterThan(Math.PI / 4)
    expect(solution.angleRad).toBeLessThanOrEqual((80 * Math.PI) / 180)

    const flight = 5 / (VECTOR * Math.cos(solution.angleRad))
    const vertical = VECTOR * Math.sin(solution.angleRad) - GRAVITY * flight
    expect(vertical).toBeLessThan(0)
  })

  it('flags shots that are too close or out of range', () => {
    expect(solveLaunch(VECTOR, 1.2, rise).zone).toBe('close')
    expect(solveLaunch(VECTOR, 12, rise).zone).toBe('far')
    // Out of range still fires the best arc the flywheel has, not a random one.
    expect(solveLaunch(VECTOR, 12, rise).angleRad).toBeCloseTo(
      peakArc(VECTOR, rise).angleRad,
      6,
    )

    // A cold wheel cannot reach as far as a spun-up one.
    expect(maxRange(6.2, rise)).toBeLessThan(maxRange(VECTOR, rise))
  })

  it('reports a band that brackets the scoring range right up to the HUB', () => {
    const band = shootingBand(VECTOR, rise)
    // The near edge is the throttled wheel's shortest lob, not the full-speed
    // minimum, so there is no dead zone just in front of the HUB.
    expect(band.minM).toBeGreaterThan(0.3)
    expect(band.minM).toBeLessThan(1.2)
    expect(band.maxM).toBeGreaterThan(6)
    expect(band.maxM).toBeLessThan(7.5)

    for (const distance of [band.minM + 0.05, (band.minM + band.maxM) / 2, band.maxM - 0.05]) {
      expect(solveShot(VECTOR, distance, rise).zone).toBe('good')
    }
    expect(band.maxM).toBeCloseTo(maxRange(VECTOR, rise), 6)
    expect(minRange(VECTOR, rise)).toBeGreaterThan(band.minM)
  })

  it('throttles the wheel instead of locking the trigger up close', () => {
    const close = solveShot(VECTOR, 1.4, rise)
    expect(solveLaunch(VECTOR, 1.4, rise).zone).toBe('close')
    expect(close.zone).toBe('good')
    expect(close.throttled).toBe(true)
    expect(close.exitSpeedMs).toBeLessThan(VECTOR)
    expect(close.exitSpeedMs).toBeGreaterThanOrEqual(minimumExitSpeed(rise))

    // The throttled arc really does drop through the opening at 1.4 m.
    const arc = simulateArc(close.exitSpeedMs, close.angleRad, rise)
    expect(arc).not.toBeNull()
    expect(arc!.rangeM).toBeCloseTo(1.4, 2)

    // At range the wheel runs flat out.
    const mid = solveShot(VECTOR, 5, rise)
    expect(mid.throttled).toBe(false)
    expect(mid.exitSpeedMs).toBe(VECTOR)
  })

  it('aims from the launcher mouth so the shot lands on target', () => {
    const origin = { x: -8, z: 0, yaw: 0 }
    const target = { x: -4.24, z: 0 }
    const offset = 0.18
    const aim = solveAim(origin, target, offset, Math.PI)

    // The launcher sits ahead of the centre, so the muzzle is closer.
    expect(aim.distanceM).toBeCloseTo(3.76 - offset, 2)
    expect(aim.yaw).toBeCloseTo(Math.PI / 2, 3)

    // Launching along the aim from the muzzle lands exactly on the target.
    const landingX = aim.muzzleX + Math.sin(aim.yaw) * aim.distanceM
    const landingZ = aim.muzzleZ + Math.cos(aim.yaw) * aim.distanceM
    expect(landingX).toBeCloseTo(target.x, 3)
    expect(landingZ).toBeCloseTo(target.z, 3)
  })

  it('offsets the painted band by the muzzle distance', () => {
    const muzzleBand = shootingBand(VECTOR, rise)
    const centreBand = shootingBand(VECTOR, rise, 0.18)
    expect(centreBand.minM).toBeCloseTo(muzzleBand.minM + 0.18, 6)
    expect(centreBand.maxM).toBeCloseTo(muzzleBand.maxM + 0.18, 6)
  })

  it('accounts for drag so the arc lands on the requested distance', () => {
    for (const distance of [2.6, 3.5, 5, 6.2]) {
      const solution = solveLaunch(VECTOR, distance, rise)
      expect(solution.zone).toBe('good')
      const arc = simulateArc(VECTOR, solution.angleRad, rise)
      expect(arc).not.toBeNull()
      expect(arc!.rangeM).toBeCloseTo(distance, 2)
      expect(solution.timeS).toBeCloseTo(arc!.timeS, 6)
    }

    // A vacuum arc built for the same distance falls short in the sim, which is
    // the miss this solver removes.
    const vacuum = Math.atan(
      (VECTOR ** 2 + Math.sqrt(VECTOR ** 4 - GRAVITY * (GRAVITY * 25 + 2 * rise * VECTOR ** 2))) /
        (GRAVITY * 5),
    )
    const damped = simulateArc(VECTOR, vacuum, rise)
    expect(damped!.rangeM).toBeLessThan(5)
  })

  it('leads a moving shot by the ball\'s damped travel', () => {
    // Drag shortens how far an inherited velocity carries, so the lead has to
    // use the ball's own travel, not velocity times flight time.
    const travel = dragTravel(1.5)
    expect(travel).toBeGreaterThan(0)
    expect(travel).toBeLessThan(1.5)
    expect(dragTravel(0)).toBe(0)

    const straight = simulateArc(VECTOR, Math.PI / 3, rise)
    expect(straight).not.toBeNull()
    const lead = dragTravel(straight!.timeS)
    expect(lead).toBeGreaterThan(0.9)
    expect(lead).toBeLessThan(straight!.timeS)
  })

  it('gives a faster flywheel a longer band without moving the near edge out', () => {
    const slow = shootingBand(8.8, rise)
    const fast = shootingBand(10.3, rise)
    expect(fast.maxM).toBeGreaterThan(slow.maxM)
    // Both wheels can be throttled to the same slowest lob, so a fast robot is
    // not punished in front of its own HUB.
    expect(fast.minM).toBeCloseTo(slow.minM, 6)
  })
})
