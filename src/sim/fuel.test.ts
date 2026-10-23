import { beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FuelManager, stagePieces } from './fuel'
import { Robot } from './robot'
import { buildField } from './field'
import { REBUILT } from '../game/rebuilt'
import { getRobotSpec } from '../robots/specs'

const DT = 1 / 60

beforeAll(async () => {
  await RAPIER.init()
})

function createWorld(robotId = 'turret-swerve') {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = DT
  const scene = new THREE.Scene()
  const field = buildField(world, scene, REBUILT)
  const robot = new Robot(world, scene, getRobotSpec(robotId), 'red', {
    x: 0,
    z: 0,
    yaw: Math.PI / 2,
  })
  return { world, scene, field, robot }
}

function collectSomeFuel(fuel: FuelManager, robot: Robot): boolean {
  for (let x = -2.6; x <= 2.6; x += 0.4) {
    for (let z = -2.8; z <= 2.8; z += 0.4) {
      robot.body.setTranslation({ x, y: 0.16, z }, true)
      fuel.update(DT, [robot])
      if (robot.heldFuel > 0) return true
    }
  }
  return false
}

describe('FuelManager', () => {
  it('collects FUEL through physical proximity', () => {
    const { world, scene, field, robot } = createWorld()
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    expect(robot.heldFuel).toBe(0)
    const collected = collectSomeFuel(fuel, robot)
    expect(collected).toBe(true)
    expect(robot.heldFuel).toBeGreaterThan(0)
    expect(robot.heldFuel).toBeLessThanOrEqual(robot.spec.fuelCapacity)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('launches FUEL through the active hub and awards a point', () => {
    const { world, scene, field, robot } = createWorld()
    let scored = 0
    let inactive = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => {
        scored += 1
        return REBUILT.hub.points
      },
      onInactive: () => {
        inactive += 1
      },
    })

    expect(collectSomeFuel(fuel, robot)).toBe(true)
    robot.body.setTranslation({ x: -7.9, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
    robot.shooterRpm = 1
    expect(fuel.tryLaunch(robot)).toBe(true)

    for (let i = 0; i < 150; i += 1) {
      world.step()
      fuel.update(DT, [robot])
    }

    expect(scored).toBe(1)
    expect(inactive).toBe(0)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('reports an inactive hub and recycles the FUEL', () => {
    const { world, scene, field, robot } = createWorld()
    let inactive = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 0,
      onInactive: () => {
        inactive += 1
      },
    })

    expect(collectSomeFuel(fuel, robot)).toBe(true)
    robot.body.setTranslation({ x: -7.9, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
    robot.shooterRpm = 1
    expect(fuel.tryLaunch(robot)).toBe(true)

    for (let i = 0; i < 150; i += 1) {
      world.step()
      fuel.update(DT, [robot])
    }

    expect(inactive).toBe(1)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('will not fire a cold flywheel', () => {
    const { world, scene, field, robot } = createWorld()
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    expect(collectSomeFuel(fuel, robot)).toBe(true)
    const held = robot.heldFuel
    expect(robot.shooterRpm).toBe(0)
    expect(fuel.tryLaunch(robot)).toBe(false)
    expect(robot.heldFuel).toBe(held)

    // Spinning the flywheel up takes the spec's spin-up time.
    for (let i = 0; i < 60; i += 1) robot.updateMechanism(DT, true)
    expect(robot.shooterRpm).toBeGreaterThan(0.8)
    expect(robot.shooterReady).toBe(true)
    expect(fuel.tryLaunch(robot)).toBe(true)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('reports aim and range for the HUD and AI', () => {
    const { world, scene, field, robot } = createWorld()
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    robot.body.setTranslation({ x: -7.9, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
    robot.shooterRpm = 1

    const aimed = fuel.shotStatus(robot)
    expect(aimed.aligned).toBe(true)
    expect(aimed.zone).toBe('good')
    expect(aimed.distanceM).toBeCloseTo(3.66, 1)
    // A HUB shot is a lob: the ball must come down through the top opening.
    expect(aimed.angleDeg).toBeGreaterThan(45)
    expect(aimed.angleDeg).toBeLessThanOrEqual(80)

    // Facing away from the HUB is not a shot: the hood only has a small gimbal.
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4 + Math.PI / 2), z: 0, w: Math.cos(Math.PI / 4 + Math.PI / 2) }, true)
    const away = fuel.shotStatus(robot)
    expect(away.aligned).toBe(false)
    expect(Math.abs(away.aimErrorRad)).toBeGreaterThan(0.5)

    // A cold wheel has a much slower exit speed and a different arc.
    robot.shooterRpm = 0
    const cold = fuel.shotStatus(robot)
    expect(cold.exitSpeedMs).toBeLessThan(aimed.exitSpeedMs)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('lets a turret shoot while the chassis points elsewhere', () => {
    const { world, scene, field, robot } = createWorld()
    let scored = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => {
        scored += 1
        return 1
      },
      onInactive: () => undefined,
    })
    expect(collectSomeFuel(fuel, robot)).toBe(true)
    robot.body.setTranslation({ x: -7.9, y: 0.16, z: 0 }, true)
    // Chassis points down the field; the HUB is 90° to the right.
    robot.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    robot.shooterRpm = 1

    const status = fuel.shotStatus(robot)
    expect(status.aligned).toBe(true)
    expect(robot.turretYaw).toBeCloseTo(Math.PI / 2, 2)
    expect(status.zone).toBe('good')

    expect(fuel.tryLaunch(robot)).toBe(true)
    for (let i = 0; i < 240; i += 1) {
      world.step()
      fuel.update(DT, [robot])
    }
    expect(scored).toBe(1)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('returns scored FUEL through the HUB exits', () => {
    const { world, scene, field, robot } = createWorld()
    let scored = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => {
        scored += 1
        return 1
      },
      onInactive: () => undefined,
    })
    expect(collectSomeFuel(fuel, robot)).toBe(true)
    robot.body.setTranslation({ x: -7.9, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
    robot.shooterRpm = 1
    expect(fuel.tryLaunch(robot)).toBe(true)
    expect(fuel.availableCount()).toBe(REBUILT.piece.count - 1)

    for (let i = 0; i < 360; i += 1) {
      world.step()
      fuel.update(DT, [robot])
    }

    expect(scored).toBe(1)
    // The HUB processes the piece and pushes it back out of an exit.
    expect(fuel.availableCount()).toBe(REBUILT.piece.count)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('stages pieces at DEPOTs, OUTPOST chutes and the neutral corral', () => {
    const { world, scene, field, robot } = createWorld()
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })

    expect(fuel.availableCount()).toBe(REBUILT.piece.count)
    const zones = REBUILT.piece.spawnZones
    expect(zones.reduce((sum, zone) => sum + zone.count, 0)).toBe(REBUILT.piece.count)
    expect(zones.filter((zone) => zone.layers === 2)).toHaveLength(2)
    expect(zones.filter((zone) => (zone.heightM ?? 0) > 0.5)).toHaveLength(2)
    expect(REBUILT.piece.preload).toBe(8)

    expect(fuel.preload(robot, 8)).toBe(8)
    expect(robot.heldFuel).toBe(8)
    // Filling the 30-FUEL hopper is legal; overfilling is not.
    expect(fuel.preload(robot, 999)).toBe(robot.spec.fuelCapacity - 8)
    expect(robot.heldFuel).toBe(robot.spec.fuelCapacity)
    expect(fuel.preload(robot, 1)).toBe(0)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('fills a 50-FUEL dumper hopper without exceeding capacity', () => {
    const { world, scene, field, robot } = createWorld('dumper-tank')
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    expect(robot.spec.turret).toBe(false)
    expect(robot.spec.fuelCapacity).toBe(50)
    expect(fuel.preload(robot, 60)).toBe(50)
    expect(robot.heldFuel).toBe(50)
    expect(fuel.availableCount()).toBe(REBUILT.piece.count - 50)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('places every staged piece inside the field, with chutes above the carpet', () => {
    const points = stagePieces(REBUILT)
    expect(points).toHaveLength(REBUILT.piece.count)
    expect(points).toHaveLength(240)

    for (const point of points) {
      expect(Math.abs(point.x)).toBeLessThanOrEqual(REBUILT.field.lengthM / 2)
      expect(Math.abs(point.z)).toBeLessThanOrEqual(REBUILT.field.widthM / 2)
      expect(point.y).toBeGreaterThanOrEqual(REBUILT.piece.radiusM)
    }

    // 24 pieces are stacked in the two chutes at 0.72 m and above.
    const elevated = points.filter((point) => point.y > 0.6)
    expect(elevated.length).toBeGreaterThanOrEqual(24)
    expect(elevated.every((point) => Math.abs(Math.abs(point.z) - 3.62) < 0.4)).toBe(true)

    // The neutral corral is the 5.23 m wide, 1.83 m deep band across the center line.
    const neutral = points.filter((point) => Math.abs(point.x) < 0.95 && Math.abs(point.z) < 2.7)
    expect(neutral.length).toBeGreaterThanOrEqual(192)
  })
})
