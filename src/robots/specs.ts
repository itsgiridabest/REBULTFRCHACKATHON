import type { RobotSpec } from '../sim/types'

/**
 * Placeholder robot configurations. These are original low-poly designs, not
 * reproductions of any team's robot. See README "Assets and licensing".
 */
export const ROBOT_SPECS: RobotSpec[] = [
  {
    id: 'vector-swerve',
    name: 'Vector',
    teamLabel: 'Balanced swerve',
    drivetrain: 'swerve',
    description:
      'Balanced four-module swerve prototype. Quick strafing, moderate turning and a mid-size hopper.',
    maxSpeedMs: 4.6,
    maxAccelMs2: 7.0,
    maxOmegaRadS: 3.6,
    maxAlphaRadS2: 16,
    lengthM: 0.86,
    widthM: 0.86,
    heightM: 0.42,
    massKg: 60,
    fuelCapacity: 8,
    chassisColor: 0xc9d1d9,
    accentColor: 0xe23b3b,
  },
  {
    id: 'bulwark-tank',
    name: 'Bulwark',
    teamLabel: 'Heavy tank',
    drivetrain: 'tank',
    description:
      'Heavy tank drive with a deep hopper. Cannot strafe, turns slowly, but holds its ground in a shoving match.',
    maxSpeedMs: 3.9,
    maxAccelMs2: 5.4,
    maxOmegaRadS: 2.4,
    maxAlphaRadS2: 10,
    lengthM: 0.94,
    widthM: 0.82,
    heightM: 0.48,
    massKg: 92,
    fuelCapacity: 10,
    chassisColor: 0x8a8f98,
    accentColor: 0xf2a03c,
  },
  {
    id: 'sparrow-swerve',
    name: 'Sparrow',
    teamLabel: 'Lightweight sprinter',
    drivetrain: 'swerve',
    description:
      'Lightweight sprint chassis. Fastest and most agile of the three, with a small five-piece hopper and little pushing power.',
    maxSpeedMs: 5.4,
    maxAccelMs2: 9.0,
    maxOmegaRadS: 4.6,
    maxAlphaRadS2: 20,
    lengthM: 0.78,
    widthM: 0.78,
    heightM: 0.36,
    massKg: 46,
    fuelCapacity: 5,
    chassisColor: 0xd8dde3,
    accentColor: 0x3b82e2,
  },
]

export const DEFAULT_ROBOT_ID = ROBOT_SPECS[0]!.id

/** The AI uses the balanced Vector spec so difficulty is the only AI variable. */
export const AI_ROBOT_SPEC: RobotSpec = {
  ...ROBOT_SPECS[0]!,
  id: 'vector-ai',
  name: 'Blue Vector',
  teamLabel: 'Blue Alliance AI',
  description: 'AI-driven blue alliance swerve bot with the same limits as the balanced Vector.',
  chassisColor: 0x9fb3c8,
  accentColor: 0x2f6fd0,
}

export function getRobotSpec(id: string): RobotSpec {
  return ROBOT_SPECS.find((spec) => spec.id === id) ?? ROBOT_SPECS[0]!
}
