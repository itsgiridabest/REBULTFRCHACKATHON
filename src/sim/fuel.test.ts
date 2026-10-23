import { beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FuelManager } from './fuel'
import { Robot } from './robot'
import { buildField } from './field'
import { REBUILT } from '../game/rebuilt'
import { getRobotSpec } from '../robots/specs'

const DT = 1 / 60

beforeAll(async () => {
  await RAPIER.init()
})

function createWorld() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = DT
  const scene = new THREE.Scene()
  const field = buildField(world, scene, REBUILT)
  const robot = new Robot(world, scene, getRobotSpec('vector-swerve'), 'red', {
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
    expect(robot.heldFuel).toBeLessThanOrEqual(REBUILT.piece.capacity)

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
    robot.body.setTranslation({ x: -7.0, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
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
    robot.body.setTranslation({ x: -7.0, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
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
})
