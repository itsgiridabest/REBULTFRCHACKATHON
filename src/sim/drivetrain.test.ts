import { beforeAll, describe, expect, it } from 'vitest'
import RAPIER from '@dimforge/rapier3d-compat'
import { Drivetrain, quaternionFromYaw, yawFromQuaternion } from './drivetrain'
import { getRobotSpec } from '../robots/specs'

const spec = getRobotSpec('vector-swerve')
const DT = 1 / 60

function createArena() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = DT
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(20, 0.05, 20).setTranslation(0, -0.05, 0).setFriction(0.85),
    ground,
  )
  return { world, ground }
}

function createRobotBody(
  world: RAPIER.World,
  x = 0,
  z = 0,
  robotSpec = spec,
) {
  const volume = robotSpec.lengthM * robotSpec.widthM * 0.32
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, 0.16, z)
      .setLinearDamping(0.25)
      .setAngularDamping(1.2)
      .setCanSleep(false),
  )
  body.setEnabledRotations(false, true, false, true)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(robotSpec.widthM / 2, 0.16, robotSpec.lengthM / 2)
      .setDensity(robotSpec.massKg / volume)
      .setFriction(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.05),
    body,
  )
  return body
}

beforeAll(async () => {
  await RAPIER.init()
})

describe('quaternion helpers', () => {
  it('round-trips yaw', () => {
    for (const yaw of [0, 0.4, Math.PI / 2, -2.2, Math.PI]) {
      const quaternion = quaternionFromYaw(yaw)
      expect(yawFromQuaternion(quaternion)).toBeCloseTo(yaw, 5)
    }
  })
})

describe('Drivetrain', () => {
  it('accelerates smoothly toward top speed without exceeding the limit', () => {
    const { world } = createArena()
    const body = createRobotBody(world)
    const drivetrain = new Drivetrain(body, spec)

    let previousSpeed = 0
    const speeds: number[] = []
    for (let i = 0; i < 90; i += 1) {
      drivetrain.apply({ forward: 1, strafe: 0, omega: 0 }, DT)
      world.step()
      const velocity = body.linvel()
      const speed = Math.hypot(velocity.x, velocity.z)
      speeds.push(speed)
      expect(speed + 1e-3).toBeGreaterThanOrEqual(previousSpeed - 0.01)
      previousSpeed = speed
    }

    const topSpeed = speeds[speeds.length - 1] ?? 0
    expect(topSpeed).toBeGreaterThan(spec.maxSpeedMs * 0.9)
    expect(topSpeed).toBeLessThan(spec.maxSpeedMs + 0.15)
  })

  it('brakes to a stop', () => {
    const { world } = createArena()
    const body = createRobotBody(world)
    const drivetrain = new Drivetrain(body, spec)
    for (let i = 0; i < 60; i += 1) {
      drivetrain.apply({ forward: 1, strafe: 0, omega: 0 }, DT)
      world.step()
    }
    for (let i = 0; i < 120; i += 1) {
      drivetrain.brake(DT)
      world.step()
    }
    const velocity = body.linvel()
    expect(Math.hypot(velocity.x, velocity.z)).toBeLessThan(0.1)
  })

  it('strafe is holonomic for swerve', () => {
    const { world } = createArena()
    const body = createRobotBody(world)
    const drivetrain = new Drivetrain(body, spec)
    for (let i = 0; i < 60; i += 1) {
      drivetrain.apply({ forward: 0, strafe: 1, omega: 0 }, DT)
      world.step()
    }
    expect(body.translation().x).toBeGreaterThan(1.5)
    expect(Math.abs(body.translation().z)).toBeLessThan(0.2)
  })

  it('ignores strafe input on a tank drivetrain', () => {
    const tankSpec = getRobotSpec('bulwark-tank')
    const { world } = createArena()
    const body = createRobotBody(world, 0, 0, tankSpec)
    const drivetrain = new Drivetrain(body, tankSpec)
    for (let i = 0; i < 90; i += 1) {
      drivetrain.apply({ forward: 0.5, strafe: 1, omega: 0 }, DT)
      world.step()
    }
    const position = body.translation()
    expect(Math.abs(position.x)).toBeLessThan(0.2)
    expect(position.z).toBeGreaterThan(1)
    expect(tankSpec.maxSpeedMs).toBeLessThan(spec.maxSpeedMs)
    expect(tankSpec.fuelCapacity).toBeGreaterThan(spec.fuelCapacity)
  })

  it('respects the angular speed limit', () => {
    const { world } = createArena()
    const body = createRobotBody(world)
    const drivetrain = new Drivetrain(body, spec)
    for (let i = 0; i < 120; i += 1) {
      drivetrain.apply({ forward: 0, strafe: 0, omega: 1 }, DT)
      world.step()
    }
    const yawRate = Math.abs(body.angvel().y)
    expect(yawRate).toBeGreaterThan(1)
    expect(yawRate).toBeLessThanOrEqual(spec.maxOmegaRadS + 0.1)
  })

  it('stops at a boundary instead of passing through it', () => {
    const { world } = createArena()
    const wall = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 0.5, 5).setTranslation(2, 0.5, 0),
      wall,
    )
    const body = createRobotBody(world, 0.5, 0)
    const drivetrain = new Drivetrain(body, spec)
    for (let i = 0; i < 180; i += 1) {
      drivetrain.apply({ forward: 1, strafe: 0, omega: 0 }, DT)
      world.step()
    }
    const position = body.translation()
    expect(position.x).toBeLessThan(2)
    expect(Number.isFinite(position.x)).toBe(true)
  })
})
