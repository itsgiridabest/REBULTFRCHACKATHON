import type { RobotSpec } from '../sim/types'

/**
 * Robot archetypes based on real 2026 REBUILT designs. Hopper sizes follow the
 * capacities teams actually ran: turret bots around 30 FUEL, drum/dumper bots
 * around 50, and smaller cyclers in between. These are original designs, not
 * reproductions of any team's robot. See README "Assets and licensing".
 */
export const ROBOT_SPECS: RobotSpec[] = [
  {
    id: 'turret-swerve',
    name: 'Turret',
    teamLabel: '30 FUEL · rotating turret',
    role: 'TURRET',
    drivetrain: 'swerve',
    description:
      'Turret bot with a 30-FUEL hopper. The launcher swings 150° either side of the chassis, so it can shoot while driving; the indexer feeds slower than a dumper.',
    maxSpeedMs: 4.4,
    maxAccelMs2: 6.8,
    maxOmegaRadS: 3.4,
    maxAlphaRadS2: 15,
    lengthM: 0.86,
    widthM: 0.86,
    heightM: 0.46,
    massKg: 64,
    fuelCapacity: 30,
    shooterSpinUpS: 0.62,
    shooterExitSpeedMs: 10.4,
    shotIntervalS: 0.34,
    volley: 1,
    turret: true,
    turretHalfRangeRad: (150 * Math.PI) / 180,
    muzzleOffsetM: 0.18,
    chassisColor: 0xc4cfda,
    accentColor: 0x3d7bff,
  },
  {
    id: 'dumper-swerve',
    name: 'Dumper',
    teamLabel: '50 FUEL · 4-ball drum',
    role: 'DUMPER',
    drivetrain: 'swerve',
    description:
      'Wide swerve drum dumper with a 50-FUEL hopper. Each drum cycle throws four FUEL at once and keeps firing while the trigger is held, so it empties the hopper in about six seconds; no turret, so the swerve modules line the chassis up on the HUB.',
    maxSpeedMs: 4.2,
    maxAccelMs2: 5.6,
    maxOmegaRadS: 2.8,
    maxAlphaRadS2: 11,
    lengthM: 0.96,
    widthM: 0.9,
    heightM: 0.5,
    massKg: 96,
    fuelCapacity: 50,
    shooterSpinUpS: 0.85,
    shooterExitSpeedMs: 9.1,
    shotIntervalS: 0.45,
    volley: 4,
    turret: false,
    turretHalfRangeRad: 0,
    muzzleOffsetM: 0.34,
    chassisColor: 0x8a8f98,
    accentColor: 0xf2a03c,
  },
  {
    id: 'sprinter-swerve',
    name: 'Sprinter',
    teamLabel: '15 FUEL · fast cycler',
    role: 'CYCLER',
    drivetrain: 'swerve',
    description:
      'Lightweight cycler with a 15-FUEL hopper. Fastest and most agile, quickest spin-up, but runs out of FUEL quickly and gets pushed around.',
    maxSpeedMs: 5.4,
    maxAccelMs2: 9,
    maxOmegaRadS: 4.6,
    maxAlphaRadS2: 20,
    lengthM: 0.78,
    widthM: 0.78,
    heightM: 0.38,
    massKg: 46,
    fuelCapacity: 15,
    shooterSpinUpS: 0.5,
    shooterExitSpeedMs: 10.3,
    shotIntervalS: 0.22,
    volley: 1,
    turret: false,
    turretHalfRangeRad: 0,
    muzzleOffsetM: 0.3,
    chassisColor: 0xd8dde3,
    accentColor: 0x3b82e2,
  },
]

/** Default selection: the balanced turret robot. */
export const DEFAULT_ROBOT_ID = 'turret-swerve'

/** The AI runs the turret archetype so difficulty is the only AI variable. */
export const AI_ROBOT_SPEC: RobotSpec = {
  ...ROBOT_SPECS[0]!,
  id: 'turret-ai',
  name: 'Blue Turret',
  teamLabel: 'Blue Alliance AI',
  description: 'AI-driven blue turret bot with the same limits as the player turret.',
  chassisColor: 0x9fb3c8,
  accentColor: 0x2f6fd0,
}

export function getRobotSpec(id: string): RobotSpec {
  return ROBOT_SPECS.find((spec) => spec.id === id) ?? ROBOT_SPECS[0]!
}
