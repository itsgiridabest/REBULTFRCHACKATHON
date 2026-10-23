import type { RobotSpec } from '../sim/types'

/**
 * Placeholder robot configurations. These are original low-poly designs, not
 * reproductions of any team's robot. See README "Assets and licensing".
 */
export const ROBOT_SPECS: RobotSpec[] = [
  {
    id: 'vector-swerve',
    name: 'Vector',
    teamLabel: 'Development swerve bot',
    drivetrain: 'swerve',
    description:
      'Balanced four-module swerve prototype. Fast strafing, moderate turning, 8 FUEL hopper.',
    maxSpeedMs: 4.6,
    maxAccelMs2: 7.0,
    maxOmegaRadS: 3.6,
    maxAlphaRadS2: 16,
    lengthM: 0.86,
    widthM: 0.86,
    heightM: 0.42,
    massKg: 60,
    chassisColor: 0xc9d1d9,
    accentColor: 0xe23b3b,
  },
]

export const DEFAULT_ROBOT_ID = ROBOT_SPECS[0]!.id

export function getRobotSpec(id: string): RobotSpec {
  return ROBOT_SPECS.find((spec) => spec.id === id) ?? ROBOT_SPECS[0]!
}
