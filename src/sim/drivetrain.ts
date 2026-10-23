import type { RigidBody } from '@dimforge/rapier3d-compat'
import type { DriveCommand, RobotSpec } from './types'
import { ROBOT_LIMITS } from './config'

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))

/** Fraction of the motor authority available when coasting with no input. */
const COAST_FACTOR = 0.55
/** Extra lateral grip a tank drivetrain gets over the carpet. */
const TANK_GRIP_FACTOR = 1.6
/** Top-speed penalty for turning a tank on the spot, which scrubs its wheels. */
const TANK_TURN_SCRUB = 0.32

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
 * acceleration and top-speed limits the real drivetrain would have. Tank drive
 * gets a lateral grip term (wheels cannot slide sideways) and scrubs a little
 * speed while turning hard.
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
    const omegaInput = clamp(command.omega, -1, 1)
    const magnitude = Math.hypot(forward, strafe)
    if (magnitude > 1) {
      forward /= magnitude
      strafe /= magnitude
    }

    const coasting =
      Math.abs(forward) < 0.05 && Math.abs(strafe) < 0.05 && Math.abs(omegaInput) < 0.05

    let speedScale = 1
    if (this.spec.drivetrain === 'tank') {
      // A heavy tank scrubs speed when pivoting on its wheels.
      speedScale = 1 - TANK_TURN_SCRUB * Math.abs(omegaInput)
    }

    const targetVx = (fx * forward + rx * strafe) * this.spec.maxSpeedMs * speedScale
    const targetVz = (fz * forward + rz * strafe) * this.spec.maxSpeedMs * speedScale
    const velocity = this.body.linvel()
    const maxDv = this.spec.maxAccelMs2 * (coasting ? COAST_FACTOR : 1) * dt
    const dvx = clamp(targetVx - velocity.x, -maxDv, maxDv)
    const dvz = clamp(targetVz - velocity.z, -maxDv, maxDv)
    const mass = this.body.mass()

    this.body.applyImpulse({ x: dvx * mass, y: 0, z: dvz * mass }, true)

    if (this.spec.drivetrain === 'tank') {
      // Kill sideways slide: a tank's wheels cannot strafe, even when shoved.
      const lateral = velocity.x * rx + velocity.z * rz
      const grip = this.spec.maxAccelMs2 * TANK_GRIP_FACTOR * dt
      const cancel = clamp(lateral, -grip, grip)
      if (Math.abs(cancel) > 1e-5) {
        this.body.applyImpulse({ x: -cancel * rx * mass, y: 0, z: -cancel * rz * mass }, true)
      }
    }

    this.applyYaw(omegaInput * this.spec.maxOmegaRadS, dt)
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
