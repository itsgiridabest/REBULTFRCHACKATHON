import type * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { DriveCommand, RobotSpec, TeamId } from './types'
import { Drivetrain, quaternionFromYaw, yawFromQuaternion } from './drivetrain'
import { createRobotMesh, type RobotMesh } from './robotMesh'
import { ROBOT_LIMITS } from './config'

export interface RobotSpawn {
  x: number
  z: number
  yaw: number
}

export interface RobotPose {
  x: number
  z: number
  yaw: number
  speedMs: number
}

const SPAWN_Y = 0.16

export class Robot {
  readonly body: RAPIER.RigidBody
  readonly spec: RobotSpec
  readonly team: TeamId
  readonly mesh: RobotMesh
  readonly drivetrain: Drivetrain
  command: DriveCommand = { forward: 0, strafe: 0, omega: 0 }
  estop = false
  /** Number of FUEL held onboard (used from v0.2 onward). */
  heldFuel = 0
  climbProgress = 0

  constructor(
    world: RAPIER.World,
    scene: THREE.Scene,
    spec: RobotSpec,
    team: TeamId,
    spawn: RobotSpawn,
  ) {
    this.spec = spec
    this.team = team

    const volume = spec.lengthM * spec.widthM * 0.32
    const density = spec.massKg / volume
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, SPAWN_Y, spawn.z)
      .setRotation(quaternionFromYaw(spawn.yaw))
      .setLinearDamping(ROBOT_LIMITS.linearDamping)
      .setAngularDamping(ROBOT_LIMITS.angularDamping)
      .setCanSleep(false)
      .setCcdEnabled(true)
    this.body = world.createRigidBody(bodyDesc)
    this.body.setEnabledRotations(false, true, false, true)

    // Frictionless ground contact: the drivetrain's acceleration limit models
    // wheel traction, so the chassis must not scrub against the carpet.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.widthM / 2, 0.16, spec.lengthM / 2)
        .setDensity(density)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.05),
      this.body,
    )

    this.drivetrain = new Drivetrain(this.body, spec)
    this.mesh = createRobotMesh(spec, team)
    this.mesh.group.position.set(spawn.x, SPAWN_Y, spawn.z)
    this.mesh.group.rotation.y = spawn.yaw
    scene.add(this.mesh.group)
  }

  get fuelCapacity(): number {
    return this.spec.fuelCapacity
  }

  setCommand(command: DriveCommand): void {
    this.command = command
  }

  step(dt: number): void {
    if (this.estop) {
      this.drivetrain.brake(dt)
    } else {
      this.drivetrain.apply(this.command, dt)
    }
  }

  reset(spawn: RobotSpawn): void {
    this.body.setTranslation({ x: spawn.x, y: SPAWN_Y, z: spawn.z }, true)
    this.body.setRotation(quaternionFromYaw(spawn.yaw), true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.estop = false
    this.heldFuel = 0
    this.climbProgress = 0
    this.command = { forward: 0, strafe: 0, omega: 0 }
    this.syncMesh()
  }

  syncMesh(): void {
    const position = this.body.translation()
    const rotation = this.body.rotation()
    this.mesh.group.position.set(position.x, position.y, position.z)
    this.mesh.group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
  }

  getPose(): RobotPose {
    const position = this.body.translation()
    const velocity = this.body.linvel()
    return {
      x: position.x,
      z: position.z,
      yaw: yawFromQuaternion(this.body.rotation()),
      speedMs: Math.hypot(velocity.x, velocity.z),
    }
  }

  /** Point in front of the robot, used for intake/launch geometry. */
  forwardPoint(distance: number): { x: number; z: number } {
    const pose = this.getPose()
    return {
      x: pose.x + Math.sin(pose.yaw) * distance,
      z: pose.z + Math.cos(pose.yaw) * distance,
    }
  }

  dispose(world: RAPIER.World): void {
    this.mesh.group.removeFromParent()
    this.mesh.dispose()
    world.removeRigidBody(this.body)
  }
}
