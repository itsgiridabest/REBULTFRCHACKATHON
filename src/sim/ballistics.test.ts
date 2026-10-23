import { describe, expect, it } from 'vitest'
import { GRAVITY, maxRange, minRange, openingRise, shootingBand, solveLaunch } from './ballistics'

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
    expect(solveLaunch(VECTOR, 12, rise).angleRad).toBeCloseTo(Math.PI / 4, 6)

    // A cold wheel cannot reach as far as a spun-up one.
    expect(maxRange(6.2, rise)).toBeLessThan(maxRange(VECTOR, rise))
  })

  it('reports a band that brackets the scoring range', () => {
    const band = shootingBand(VECTOR, rise)
    expect(band.minM).toBeGreaterThan(2)
    expect(band.minM).toBeLessThan(3.5)
    expect(band.maxM).toBeGreaterThan(7)
    expect(band.maxM).toBeLessThan(8.5)

    for (const distance of [band.minM + 0.05, (band.minM + band.maxM) / 2, band.maxM - 0.05]) {
      expect(solveLaunch(VECTOR, distance, rise).zone).toBe('good')
    }
    expect(minRange(VECTOR, rise)).toBeCloseTo(band.minM, 6)
  })

  it('gives a faster flywheel a longer, higher-arcing band', () => {
    const slow = shootingBand(8.8, rise)
    const fast = shootingBand(10.3, rise)
    expect(fast.maxM).toBeGreaterThan(slow.maxM)
    // A faster shot needs a steeper lob up close, so the near edge moves out.
    expect(fast.minM).toBeGreaterThan(slow.minM)
  })
})
