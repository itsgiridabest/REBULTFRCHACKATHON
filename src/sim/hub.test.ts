import { beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FuelManager } from './fuel'
import { Robot } from './robot'
import { buildField } from './field'
import { MatchController } from '../game/match'
import { hubLightState } from './presentation'
import { REBUILT } from '../game/rebuilt'
import { getRobotSpec } from '../robots/specs'

/**
 * Match-mode HUB pipeline, wired the way Simulation wires it: every FUEL that
 * crosses the opening is handed to MatchController.scoreFuel, and an inactive
 * HUB reports back through onInactive. This exists because the HUB is the whole
 * scoring loop — if this is wrong, the match score is wrong.
 */

const DT = 1 / 60
const HUB = REBUILT.elements.find((element) => element.kind === 'hub' && element.team === 'red')!

beforeAll(async () => {
  await RAPIER.init()
})

function createHubWorld() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = DT
  const scene = new THREE.Scene()
  const field = buildField(world, scene, REBUILT)
  const robot = new Robot(world, scene, getRobotSpec('turret-swerve'), 'red', {
    x: 0,
    z: 0,
    yaw: Math.PI / 2,
  })
  return { world, scene, field, robot }
}

/**
 * Park the robot in its HUB's band, nose on the HUB, and load one piece.
 *
 * The spot is inside the ALLIANCE ZONE: the HUB only takes FUEL launched from
 * its own side (G407), so a scoring robot stands between its HUB and its
 * ALLIANCE WALL, never beside the HUB in the NEUTRAL ZONE.
 */
function standAndLoad(fuel: FuelManager, robot: Robot): void {
  expect(fuel.preload(robot, 1)).toBe(1)
  const x = HUB.x - 3.0
  const z = HUB.z - 1.9
  const yaw = Math.atan2(HUB.x - x, HUB.z - z)
  robot.body.setTranslation({ x, y: 0.16, z }, true)
  robot.body.setRotation(
    { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    true,
  )
  robot.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  robot.shooterRpm = 1
}

/** Run the physics until the HUB has counted the shot, or time out. */
function runUntil(
  world: RAPIER.World,
  fuel: FuelManager,
  robot: Robot,
  done: () => boolean,
  frames = 260,
): void {
  for (let i = 0; i < frames && !done(); i += 1) {
    world.step()
    fuel.update(DT, [robot])
  }
}

function stepMatch(match: MatchController, seconds: number): void {
  const blocks = Math.ceil(seconds / 0.05)
  for (let i = 0; i < blocks; i += 1) match.update(Math.min(0.05, seconds - i * 0.05))
}

describe('HUB scoring in match mode', () => {
  it('awards FUEL scored in AUTO and counts it as AUTO fuel', () => {
    const { world, scene, field, robot } = createHubWorld()
    const match = new MatchController(REBUILT)
    match.start()
    let inactive = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: (team) => match.scoreFuel(team),
      onInactive: () => {
        inactive += 1
      },
    })

    standAndLoad(fuel, robot)
    expect(fuel.tryLaunch(robot)).toBe(true)
    runUntil(world, fuel, robot, () => match.scores.red > 0)

    expect(match.phase).toBe('auto')
    expect(match.activeHub.red).toBe(true)
    expect(match.scores.red).toBe(REBUILT.hub.points)
    expect(match.fuelCounts.red).toBe(1)
    expect(match.autoFuel.red).toBe(1)
    expect(inactive).toBe(0)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('refuses FUEL in an inactive HUB and still returns the piece to play', () => {
    const { world, scene, field, robot } = createHubWorld()
    const match = new MatchController(REBUILT)
    match.start()
    // Blue wins AUTO, so the red HUB is dark in SHIFT 2. Step past the manual's
    // 3 s post-deactivation processing window (§6.5) so the lights and the
    // scorer agree that the HUB is inactive.
    match.scoreFuel('blue')
    stepMatch(match, 20 + 10 + 25 + 4)
    expect(match.phase).toBe('shift2')
    expect(match.activeHub.red).toBe(false)

    let inactive = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: (team) => match.scoreFuel(team),
      onInactive: () => {
        inactive += 1
      },
    })
    const scoreBefore = match.scores.red
    const fuelBefore = match.fuelCounts.red

    standAndLoad(fuel, robot)
    expect(fuel.tryLaunch(robot)).toBe(true)
    runUntil(world, fuel, robot, () => inactive > 0)

    expect(inactive).toBe(1)
    expect(match.scores.red).toBe(scoreBefore)
    expect(match.fuelCounts.red).toBe(fuelBefore)

    // Processed anyway: the piece falls back out of a HUB exit into play.
    runUntil(world, fuel, robot, () => false, 420)
    expect(fuel.availableCount() + robot.heldFuel).toBe(REBUILT.piece.count)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('turns a shot from the middle of the field away at the HUB glass', () => {
    const { world, scene, field, robot } = createHubWorld()
    const match = new MatchController(REBUILT)
    match.start()
    let inactive = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: (team) => match.scoreFuel(team),
      onInactive: () => {
        inactive += 1
      },
    })

    // Standing on the CENTER LINE, HUB in range and the hood on it: the cheap
    // point from the middle of the field that G407 exists to stop.
    expect(fuel.preload(robot, 1)).toBe(1)
    robot.body.setTranslation({ x: 0, y: 0.16, z: HUB.z }, true)
    robot.body.setRotation(
      { x: 0, y: Math.sin(-Math.PI / 4), z: 0, w: Math.cos(-Math.PI / 4) },
      true,
    )
    robot.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    robot.shooterRpm = 1
    const shot = fuel.shotStatus(robot)
    expect(shot.zone).toBe('good')
    expect(shot.legalZone).toBe(false)
    expect(fuel.tryLaunch(robot)).toBe(true)

    // Long enough for the rejected piece to come down and be recycled into play.
    runUntil(world, fuel, robot, () => false, 560)

    // No point, no HUB processing: the piece was turned away, not taken.
    expect(match.scores.red).toBe(0)
    expect(match.fuelCounts.red).toBe(0)
    expect(inactive).toBe(0)
    expect(fuel.availableCount() + robot.heldFuel).toBe(REBUILT.piece.count)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('flips the active HUB every shift, warns first, then lights both', () => {
    const match = new MatchController(REBUILT)
    match.start()
    match.scoreFuel('red')
    stepMatch(match, 20 + 10)
    expect(match.phase).toBe('shift1')

    const phases: string[] = []
    for (let shift = 1; shift <= 4; shift += 1) {
      phases.push(match.phase)
      // Red won AUTO, so red is dark in SHIFT 1 and the roles alternate.
      expect(match.activeHub.red).toBe(shift % 2 === 0)
      expect(match.activeHub.blue).toBe(shift % 2 === 1)
      // The lit HUB is solid at the start of a shift and pulsing near its end.
      const lit = match.activeHub.red ? 'red' : 'blue'
      expect(hubLightState(match.phase, 20, lit, true, 'red')).toBe('active')
      expect(hubLightState(match.phase, 2.5, lit, true, 'red')).toBe(
        shift === 4 ? 'active' : 'warning',
      )
      stepMatch(match, 25)
    }

    expect(phases).toEqual(['shift1', 'shift2', 'shift3', 'shift4'])
    expect(match.phase).toBe('endgame')
    expect(match.activeHub.red).toBe(true)
    expect(match.activeHub.blue).toBe(true)
  })
})
