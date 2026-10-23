import { beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FuelManager, stagePieces } from './fuel'
import { Robot } from './robot'
import { buildField } from './field'
import { REBUILT } from '../game/rebuilt'
import { getRobotSpec } from '../robots/specs'

const DT = 1 / 60

/** The red HUB the shooting fixtures line up on. */
const RED_HUB = REBUILT.elements.find(
  (element) => element.kind === 'hub' && element.team === 'red',
)!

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

/** Run the world until the shot is counted, or the flight times out. */
function runShot(world: RAPIER.World, fuel: FuelManager, robot: Robot, frames = 200): void {
  for (let i = 0; i < frames; i += 1) {
    world.step()
    fuel.update(DT, [robot])
  }
}

interface BallRef {
  mesh: THREE.InstancedMesh
  slot: number
}

const matrix = new THREE.Matrix4()
const scratch = new THREE.Vector3()

/**
 * Visible FUEL pieces matching a horizontal window, used to follow one ball.
 * All FUEL lives in one InstancedMesh, so a piece is an instance slot; unused
 * slots are parked below the field at a sub-pixel scale.
 */
function ballAt(
  scene: THREE.Scene,
  inside: (x: number, z: number) => boolean,
): BallRef | null {
  for (const child of scene.children) {
    if (!(child instanceof THREE.InstancedMesh)) continue
    for (let slot = 0; slot < child.count; slot += 1) {
      child.getMatrixAt(slot, matrix)
      scratch.setFromMatrixPosition(matrix)
      if (scratch.y < -1) continue
      if (inside(scratch.x, scratch.z)) return { mesh: child, slot }
    }
  }
  return null
}

function ballPosition(ref: BallRef): THREE.Vector3 {
  ref.mesh.getMatrixAt(ref.slot, matrix)
  return new THREE.Vector3().setFromMatrixPosition(matrix)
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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, true)
    robot.shooterRpm = 1

    const aimed = fuel.shotStatus(robot)
    expect(aimed.aligned).toBe(true)
    expect(aimed.zone).toBe('good')
    expect(aimed.distanceM).toBeCloseTo(3.76, 1)
    // A HUB shot is a lob: the ball must come down through the top opening.
    expect(aimed.angleDeg).toBeGreaterThan(45)
    expect(aimed.angleDeg).toBeLessThanOrEqual(80)

    // Facing away from the HUB is not a shot: the hood only has a small gimbal.
    robot.body.setRotation({ x: 0, y: Math.sin(Math.PI / 4 + Math.PI / 2), z: 0, w: Math.cos(Math.PI / 4 + Math.PI / 2) }, true)
    const away = fuel.shotStatus(robot)
    expect(away.aligned).toBe(false)
    expect(Math.abs(away.aimErrorRad)).toBeGreaterThan(0.5)

    // A cold wheel has a much slower exit speed, a shorter reachable band and a
    // different arc, so the HUD never promises that shot.
    const warmBand = { min: aimed.minRangeM, max: aimed.maxRangeM }
    robot.shooterRpm = 0
    const cold = fuel.shotStatus(robot)
    expect(cold.exitSpeedMs).toBeLessThan(aimed.exitSpeedMs)
    expect(cold.maxRangeM).toBeLessThan(warmBand.max - 1)
    // The near edge is set by the throttled wheel and the bumper, not by the
    // flywheel, so a cold launcher is still usable right in front of the HUB.
    expect(cold.minRangeM).toBeCloseTo(warmBand.min, 6)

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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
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

  it('leads a moving turret shot back onto the HUB', () => {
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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
    robot.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    robot.shooterRpm = 1
    // Slide across the field at 3 m/s while the turret fires.
    robot.body.setLinvel({ x: 0, y: 0, z: 3 }, true)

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

  it('drops every shot inside the HUB opening across the whole band', () => {
    const { world, scene, field, robot } = createWorld()
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    let scored = 0
    let hit: { x: number; y: number; z: number } | undefined
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: (_team, point) => {
        scored += 1
        hit = point
        return 1
      },
      onInactive: () => undefined,
    })

    // The turret's band at full flywheel speed is ~3.0-8.4 m from the robot
    // centre; every one of these shots has to drop through the 0.53 m opening
    // instead of landing short or hitting the HUB face. Spots are on-field, so
    // the long ones are diagonal rather than straight back from the HUB.
    const spots = [
      { x: hub.x - 3.4, z: 0 },
      { x: -0.3, z: 1.4 },
      { x: 0.85, z: 2.15 },
      { x: 1.9, z: 3.3 },
    ]
    for (const spot of spots) {
      hit = undefined
      fuel.releaseHeld(robot)
      fuel.reset()
      expect(fuel.preload(robot, 1)).toBe(1)
      robot.body.setTranslation({ x: spot.x, y: 0.16, z: spot.z }, true)
      const yaw = Math.atan2(hub.x - spot.x, hub.z - spot.z)
      robot.body.setRotation(
        { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
        true,
      )
      robot.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      robot.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      robot.shooterRpm = 1

      const distance = Math.hypot(hub.x - spot.x, hub.z - spot.z)
      expect(distance).toBeGreaterThan(3)
      expect(distance).toBeLessThan(7.1)
      expect(fuel.shotStatus(robot).zone).toBe('good')
      expect(fuel.tryLaunch(robot)).toBe(true)

      runShot(world, fuel, robot)
      expect(scored).toBe(1)
      expect(hit).toBeDefined()
      const offset = Math.hypot(hit!.x - hub.x, hit!.z - hub.z)
      expect(offset).toBeLessThan(0.12)
      expect(hit!.y).toBeCloseTo(REBUILT.hub.openingHeightM, 1)
      scored = 0
    }

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('stays on target while sliding and turning', () => {
    const { world, scene, field, robot } = createWorld()
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    let scored = 0
    let hit: { x: number; y: number; z: number } | undefined
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: (_team, point) => {
        scored += 1
        hit = point
        return 1
      },
      onInactive: () => undefined,
    })

    expect(collectSomeFuel(fuel, robot)).toBe(true)
    robot.body.setTranslation({ x: 0, y: 0.16, z: 1.2 }, true)
    const yaw = Math.atan2(hub.x - 0, hub.z - 1.2)
    robot.body.setRotation(
      { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
      true,
    )
    robot.shooterRpm = 1
    // 2.5 m/s across the field while the chassis spins: the launcher still has
    // to lead the HUB by the ball's damped travel.
    robot.body.setLinvel({ x: 0, y: 0, z: 2.5 }, true)
    robot.body.setAngvel({ x: 0, y: 2.5, z: 0 }, true)

    expect(fuel.tryLaunch(robot)).toBe(true)
    runShot(world, fuel, robot)
    expect(scored).toBe(1)
    expect(hit).toBeDefined()
    const offset = Math.hypot(hit!.x - hub.x, hit!.z - hub.z)
    expect(offset).toBeLessThan(0.15)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('fires up close by throttling the wheel, and only refuses a HUB out of range', () => {
    const { world, scene, field, robot } = createWorld()
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    let scored = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => {
        scored += 1
        return 1
      },
      onInactive: () => undefined,
    })
    expect(fuel.preload(robot, 1)).toBe(1)
    robot.shooterRpm = 1

    const standAt = (x: number, z: number) => {
      robot.body.setTranslation({ x, y: 0.16, z }, true)
      const yaw = Math.atan2(hub.x - x, hub.z - z)
      robot.body.setRotation(
        { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
        true,
      )
      robot.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }

    // Standing on the HUB: the trigger is NOT locked. The wheel bleeds down so
    // the steep arc still drops through the opening, the way a driver feathers
    // the trigger instead of backing away.
    standAt(hub.x + 1.5, hub.z)
    const close = fuel.shotStatus(robot)
    expect(close.zone).toBe('good')
    expect(close.exitSpeedMs).toBeLessThan(robot.spec.shooterExitSpeedMs)
    expect(fuel.insideShootingBand(robot)).toBe(true)
    expect(fuel.tryLaunch(robot)).toBe(true)
    expect(robot.heldFuel).toBe(0)
    runShot(world, fuel, robot)
    expect(scored).toBe(1)

    // Too far: the damped ball cannot reach, so the launcher stays locked.
    fuel.releaseHeld(robot)
    expect(fuel.preload(robot, 1)).toBe(1)
    standAt(4, 3.4)
    const heldBefore = robot.heldFuel
    expect(fuel.shotStatus(robot).zone).toBe('far')
    expect(fuel.insideShootingBand(robot)).toBe(false)
    expect(fuel.tryLaunch(robot)).toBe(false)
    expect(robot.heldFuel).toBe(heldBefore)

    // Inside the painted band the shot is allowed.
    standAt(0.85, 2.15)
    expect(fuel.insideShootingBand(robot)).toBe(true)
    expect(fuel.tryLaunch(robot)).toBe(true)
    expect(robot.heldFuel).toBeLessThan(heldBefore)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('keeps dumping volleys while the trigger is held', () => {
    const { world, scene, field, robot } = createWorld('dumper-swerve')
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    let cycles = 0
    const drops: number[] = []
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
      onLaunch: () => {
        cycles += 1
      },
    })
    expect(fuel.preload(robot, 50)).toBe(50)
    // Stand clear of both the HUB exit lane and the neutral corral, so scored
    // pieces rolling back out and loose FUEL are not re-collected mid-test.
    robot.body.setTranslation({ x: hub.x + 2.6, y: 0.16, z: hub.z + 3.6 }, true)
    const aim = Math.atan2(hub.x - (hub.x + 2.6), hub.z - (hub.z + 3.6))
    robot.body.setRotation(
      { x: 0, y: Math.sin(aim / 2), z: 0, w: Math.cos(aim / 2) },
      true,
    )

    // Hold the trigger for seven seconds without letting go: the drum has to
    // re-fire every 0.45 s on its own, four pieces at a time, until it is dry.
    for (let i = 0; i < 7 * 60; i += 1) {
      robot.updateMechanism(DT, true)
      if (fuel.tryLaunch(robot)) drops.push(robot.heldFuel)
      world.step()
      fuel.update(DT, [robot])
    }

    // 50 FUEL / 4 per volley = 12 full cycles plus a final two-piece cycle.
    expect(cycles).toBe(13)
    expect(drops).toHaveLength(13)
    expect(drops[0]).toBe(46)
    expect(drops[drops.length - 1]).toBe(0)
    expect(robot.heldFuel).toBe(0)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('drops scored FUEL out of a HUB exit onto the field', () => {
    const { world, scene, field, robot } = createWorld()
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    expect(fuel.preload(robot, 1)).toBe(1)
    robot.body.setTranslation({ x: hub.x + 4.2, y: 0.16, z: hub.z }, true)
    robot.body.setRotation(
      { x: 0, y: Math.sin(-Math.PI / 4), z: 0, w: Math.cos(-Math.PI / 4) },
      true,
    )
    robot.shooterRpm = 1
    expect(fuel.tryLaunch(robot)).toBe(true)

    // The four exit mouths sit just outside the HUB wall on the neutral-zone
    // side, spread across its width.
    const exitX = hub.x + hub.size[0] / 2 + 0.14
    const atExit = (x: number, z: number) =>
      Math.abs(x - exitX) < 0.4 && Math.abs(z - hub.z) < 0.6
    let released: BallRef | null = null
    let frames = 0
    for (let i = 0; i < 260 && !released; i += 1) {
      world.step()
      fuel.update(DT, [robot])
      frames = i
      const candidate = ballAt(scene, atExit)
      if (candidate && ballPosition(candidate).y < 0.5) released = candidate
    }

    expect(released).not.toBeNull()
    // It falls out of the exit rather than being flung: it starts low and drops.
    expect(ballPosition(released!).y).toBeLessThan(0.4)
    const startX = ballPosition(released!).x
    for (let i = 0; i < 45; i += 1) {
      world.step()
      fuel.update(DT, [robot])
    }
    expect(frames).toBeGreaterThan(60)
    // ...and rolls away from the HUB into the neutral zone.
    expect(ballPosition(released!).x).toBeGreaterThan(startX + 0.1)
    // Nothing is lost: the piece is back in play (or already in the hopper).
    expect(fuel.availableCount() + robot.heldFuel).toBe(REBUILT.piece.count)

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
    robot.body.setTranslation({ x: RED_HUB.x - 3.76, y: 0.16, z: 0 }, true)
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

  it('dumps a four-piece volley per trigger from the drum', () => {
    const { world, scene, field, robot } = createWorld('dumper-swerve')
    const hub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'red',
    )!
    let scored = 0
    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => {
        scored += 1
        return 1
      },
      onInactive: () => undefined,
    })
    expect(fuel.preload(robot, 12)).toBe(12)
    robot.body.setTranslation({ x: hub.x + 4.4, y: 0.16, z: hub.z }, true)
    robot.body.setRotation(
      { x: 0, y: Math.sin(-Math.PI / 4), z: 0, w: Math.cos(-Math.PI / 4) },
      true,
    )
    robot.shooterRpm = 1

    expect(fuel.tryLaunch(robot)).toBe(true)
    // One drum cycle throws four pieces, not one, and then needs to recharge.
    expect(robot.spec.volley).toBe(4)
    expect(robot.heldFuel).toBe(12 - 4)
    expect(fuel.tryLaunch(robot)).toBe(false)

    runShot(world, fuel, robot, 240)
    expect(scored).toBe(4)

    fuel.dispose()
    field.dispose()
    robot.dispose(world)
    world.free()
  })

  it('fills a 50-FUEL dumper hopper without exceeding capacity', () => {
    const { world, scene, field, robot } = createWorld('dumper-swerve')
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
