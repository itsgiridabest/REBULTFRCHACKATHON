import { describe, expect, it } from 'vitest'
import { AI_ROBOT_SPEC, DEFAULT_ROBOT_ID, ROBOT_SPECS, getRobotSpec } from './specs'

describe('robot roster', () => {
  it('models the real REBUILT archetypes', () => {
    const dumper = getRobotSpec('dumper-tank')
    const turret = getRobotSpec('turret-swerve')
    const cycler = getRobotSpec('sprinter-swerve')

    // 30 and 50 FUEL are the capacities teams actually ran in 2026.
    expect(turret.fuelCapacity).toBe(30)
    expect(dumper.fuelCapacity).toBe(50)
    expect(cycler.fuelCapacity).toBe(15)
    expect(dumper.fuelCapacity).toBeGreaterThan(turret.fuelCapacity)
    expect(turret.fuelCapacity).toBeGreaterThan(cycler.fuelCapacity)

    // The turret aims independently; the dumper has to move the chassis.
    expect(turret.turret).toBe(true)
    expect(turret.turretHalfRangeRad).toBeGreaterThan(Math.PI / 2)
    expect(dumper.turret).toBe(false)
    expect(dumper.turretHalfRangeRad).toBe(0)
    expect(AI_ROBOT_SPEC.turret).toBe(true)

    // A drum dumper streams far faster than a single-barrel turret.
    expect(1 / dumper.shotIntervalS).toBeGreaterThan(7)
    expect(1 / turret.shotIntervalS).toBeLessThan(4)
    expect(dumper.shotIntervalS).toBeLessThan(cycler.shotIntervalS)
  })

  it('keeps the default selection and lookups valid', () => {
    expect(ROBOT_SPECS).toHaveLength(3)
    expect(getRobotSpec(DEFAULT_ROBOT_ID).id).toBe(DEFAULT_ROBOT_ID)
    expect(getRobotSpec('not-a-robot').id).toBe(ROBOT_SPECS[0]!.id)
    for (const spec of ROBOT_SPECS) {
      expect(spec.fuelCapacity).toBeGreaterThan(0)
      expect(spec.shotIntervalS).toBeGreaterThan(0)
      expect(spec.shooterExitSpeedMs).toBeGreaterThan(0)
      // Every launcher mouth is ahead of the chassis centre.
      expect(spec.muzzleOffsetM).toBeGreaterThan(0)
    }
    expect(getRobotSpec('turret-swerve').muzzleOffsetM).toBeLessThan(
      getRobotSpec('dumper-tank').muzzleOffsetM,
    )
  })
})
