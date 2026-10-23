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
  /** Normalized flywheel speed, 0 (stopped) to 1 (full shot speed). */
  shooterRpm = 0
  /** Hood pitch for the current shot solution (radians above horizontal). */
  shooterAngleRad = Math.PI / 4
  /** Turret angle relative to the chassis (radians); written by the shot solver. */
  turretYaw = 0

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

  get shooterReady(): boolean {
    return this.shooterRpm >= 0.85
  }

  /** Spin the flywheel up while the trigger is held and coast it down after. */
  updateMechanism(dt: number, wantsShoot: boolean): void {
    const rate = 1 / Math.max(0.15, this.spec.shooterSpinUpS)
    if (wantsShoot) {
      this.shooterRpm = Math.min(1, this.shooterRpm + rate * dt)
    } else {
      this.shooterRpm = Math.max(0, this.shooterRpm - rate * 0.65 * dt)
    }
  }

  /** A shot slows the flywheel slightly, like a real launcher. */
  consumeShot(): void {
    this.shooterRpm = Math.max(0.3, this.shooterRpm - 0.16)
  }

  step(dt: number): void {
    if (this.estop) {
      this.drivetrain.brake(dt)
    } else {
      this.drivetrain.apply(this.command, dt)
    }
    if (this.estop !== this.lastEstop) {
      this.lastEstop = this.estop
      this.mesh.setEstop(this.estop)
    }
  }

  private lastEstop = false

  reset(spawn: RobotSpawn): void {
    this.body.setTranslation({ x: spawn.x, y: SPAWN_Y, z: spawn.z }, true)
    this.body.setRotation(quaternionFromYaw(spawn.yaw), true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.estop = false
    this.lastEstop = false
    this.mesh.setEstop(false)
    this.heldFuel = 0
    this.climbProgress = 0
    this.shooterRpm = 0
    this.turretYaw = 0
    this.command = { forward: 0, strafe: 0, omega: 0 }
    this.syncMesh()
  }

  syncMesh(dt = 1 / 60): void {
    const position = this.body.translation()
    const rotation = this.body.rotation()
    this.mesh.group.position.set(position.x, position.y, position.z)
    this.mesh.group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)

    // Animate the drivetrain in the robot frame: steering modules, wheel spin
    // and a little body roll.
    const yaw = yawFromQuaternion(rotation)
    const velocity = this.body.linvel()
    const forwardSpeed = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw)
    const rightSpeed = velocity.x * Math.cos(yaw) - velocity.z * Math.sin(yaw)
    this.mesh.updateMotion(dt, forwardSpeed, rightSpeed, this.body.angvel().y)
    this.mesh.updateMechanism(
      dt,
      this.shooterRpm,
      this.shooterAngleRad,
      this.spec.turret ? this.turretYaw : 0,
    )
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
