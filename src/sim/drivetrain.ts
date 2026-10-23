import type { RigidBody } from '@dimforge/rapier3d-compat'
import type { DriveCommand, RobotSpec } from './types'
import { ROBOT_LIMITS } from './config'

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))

export function yawFromQuaternion(q: { x: number; y: number; z: number; w: number }): number {
  return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z))
}

export function quaternionFromYaw(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }
}

/**
 * Force-limited velocity controller. It never writes positions directly, so
 * boundaries, robots and game pieces all resolve through Rapier collisions.
 *
 * Swerve is modelled as a holonomic base: the controller tracks a world-space
 * velocity target built from the robot's forward/strafe axes, with the same
 * acceleration and top-speed limits the real drivetrain would have.
 */
export class Drivetrain {
  private readonly body: RigidBody
  private readonly spec: RobotSpec

  constructor(body: RigidBody, spec: RobotSpec) {
    this.body = body
    this.spec = spec
  }

  apply(command: DriveCommand, dt: number): void {
    const yaw = yawFromQuaternion(this.body.rotation())
    const fx = Math.sin(yaw)
    const fz = Math.cos(yaw)
    const rx = Math.cos(yaw)
    const rz = -Math.sin(yaw)

    let forward = clamp(command.forward, -1, 1)
    let strafe = this.spec.drivetrain === 'swerve' ? clamp(command.strafe, -1, 1) : 0
    const magnitude = Math.hypot(forward, strafe)
    if (magnitude > 1) {
      forward /= magnitude
      strafe /= magnitude
    }

    const targetVx = (fx * forward + rx * strafe) * this.spec.maxSpeedMs
    const targetVz = (fz * forward + rz * strafe) * this.spec.maxSpeedMs
    const velocity = this.body.linvel()
    const maxDv = this.spec.maxAccelMs2 * dt
    const dvx = clamp(targetVx - velocity.x, -maxDv, maxDv)
    const dvz = clamp(targetVz - velocity.z, -maxDv, maxDv)
    const mass = this.body.mass()

    this.body.applyImpulse({ x: dvx * mass, y: 0, z: dvz * mass }, true)

    this.applyYaw(clamp(command.omega, -1, 1) * this.spec.maxOmegaRadS, dt)
  }

  /** Actively brake toward zero velocity and yaw rate. */
  brake(dt: number): void {
    const velocity = this.body.linvel()
    const maxDv = this.spec.maxAccelMs2 * 1.4 * dt
    const mass = this.body.mass()
    this.body.applyImpulse(
      {
        x: -clamp(velocity.x, -maxDv, maxDv) * mass,
        y: 0,
        z: -clamp(velocity.z, -maxDv, maxDv) * mass,
      },
      true,
    )
    this.applyYaw(0, dt)
  }

  private applyYaw(targetOmega: number, dt: number): void {
    const current = this.body.angvel().y
    const maxDelta = this.spec.maxAlphaRadS2 * dt
    const delta = clamp(targetOmega - current, -maxDelta, maxDelta)
    this.body.applyTorqueImpulse(
      { x: 0, y: ROBOT_LIMITS.yawInertiaKgM2 * delta, z: 0 },
      true,
    )
  }
}
