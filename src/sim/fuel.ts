import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import type { Robot } from './robot'
import type { TeamId } from './types'
import { FIELD_BOUNDS } from './types'

type FuelMode = 'field' | 'held' | 'shot' | 'queued'

interface FuelBall {
  body: RAPIER.RigidBody
  mesh: THREE.Mesh
  mode: FuelMode
  owner: TeamId | null
  respawnIn: number
}

export interface FuelCallbacks {
  /** Return the points awarded (0 = inactive hub). */
  onScore: (team: TeamId) => number
  onInactive: (team: TeamId) => void
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const LAUNCH_SPEED = 7.2
const LAUNCH_LIFT = 6.2
const LAUNCH_COOLDOWN = 0.32
const PICKUP_RADIUS = 0.62
const SCORE_HEIGHT_TOLERANCE = 0.3

export class FuelManager {
  private readonly world: RAPIER.World
  private readonly scene: THREE.Scene
  private readonly game: GameDefinition
  private readonly callbacks: FuelCallbacks
  private readonly geometry: THREE.SphereGeometry
  private readonly material: THREE.MeshLambertMaterial
  private readonly balls: FuelBall[] = []
  private readonly held = new Map<Robot, FuelBall[]>()
  private readonly launchCooldowns = new Map<Robot, number>()
  private readonly spawnPoints: { x: number; z: number }[] = []
  private readonly hubs: FieldElement[]
  private readonly random = mulberry32(0xc0ffee)
  private spawnCursor = 0

  constructor(
    world: RAPIER.World,
    scene: THREE.Scene,
    game: GameDefinition,
    callbacks: FuelCallbacks,
  ) {
    this.world = world
    this.scene = scene
    this.game = game
    this.callbacks = callbacks
    this.hubs = game.elements.filter((element) => element.kind === 'hub')
    this.geometry = new THREE.SphereGeometry(game.piece.radiusM, 10, 8)
    this.material = new THREE.MeshLambertMaterial({ color: game.piece.color })

    this.buildSpawnPoints()
    for (let i = 0; i < game.piece.count; i += 1) {
      this.balls.push(this.createBall(i))
    }
  }

  private buildSpawnPoints(): void {
    const rng = mulberry32(0x1234)
    for (const zone of this.game.piece.spawnZones) {
      for (let i = 0; i < zone.count; i += 1) {
        this.spawnPoints.push({
          x: zone.x + (rng() - 0.5) * zone.widthM,
          z: zone.z + (rng() - 0.5) * zone.depthM,
        })
      }
    }
  }

  private createBall(index: number): FuelBall {
    const spawn = this.spawnPoints[index] ?? { x: 0, z: 0 }
    const radius = this.game.piece.radiusM
    const volume = (4 / 3) * Math.PI * radius ** 3
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, 0.09, spawn.z)
        .setLinearDamping(0.35)
        .setAngularDamping(0.7),
    )
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(radius)
        .setDensity(this.game.piece.massKg / volume)
        .setFriction(0.45)
        .setRestitution(0.28),
      body,
    )
    const mesh = new THREE.Mesh(this.geometry, this.material)
    mesh.position.set(spawn.x, 0.09, spawn.z)
    this.scene.add(mesh)
    return { body, mesh, mode: 'field', owner: null, respawnIn: 0 }
  }

  /** Nearest available (on-field) FUEL, used by the AI at decision frequency. */
  nearestPiece(x: number, z: number, maxDistance: number): { x: number; z: number } | null {
    let bestDistance = maxDistance * maxDistance
    let best: { x: number; z: number } | null = null
    for (const ball of this.balls) {
      if (ball.mode !== 'field') continue
      const position = ball.body.translation()
      if (position.y > 0.8) continue
      const dx = position.x - x
      const dz = position.z - z
      const distance = dx * dx + dz * dz
      if (distance < bestDistance) {
        bestDistance = distance
        best = { x: position.x, z: position.z }
      }
    }
    return best
  }

  availableCount(): number {
    let count = 0
    for (const ball of this.balls) if (ball.mode === 'field') count += 1
    return count
  }

  update(dt: number, robots: Robot[]): void {
    for (const [robot, cooldown] of this.launchCooldowns) {
      const next = cooldown - dt
      if (next <= 0) this.launchCooldowns.delete(robot)
      else this.launchCooldowns.set(robot, next)
    }

    for (const ball of this.balls) {
      if (ball.mode === 'held') continue

      if (ball.mode === 'queued') {
        ball.respawnIn -= dt
        if (ball.respawnIn <= 0) this.respawn(ball)
        continue
      }

      const position = ball.body.translation()
      if (
        Math.abs(position.x) > Math.abs(FIELD_BOUNDS.maxX) + 0.6 ||
        Math.abs(position.z) > Math.abs(FIELD_BOUNDS.maxZ) + 0.6 ||
        position.y < -0.5
      ) {
        this.queueRespawn(ball, 1.2)
        continue
      }

      ball.mesh.position.set(position.x, position.y, position.z)
      const rotation = ball.body.rotation()
      ball.mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)

      if (ball.mode === 'shot' && ball.owner) {
        this.checkScore(ball)
      }

      if (ball.mode === 'field') {
        for (const robot of robots) {
          if (robot.estop) continue
          if (robot.heldFuel >= this.game.piece.capacity) continue
          const pose = robot.getPose()
          const dx = position.x - pose.x
          const dz = position.z - pose.z
          if (dx * dx + dz * dz <= PICKUP_RADIUS * PICKUP_RADIUS && position.y < 0.55) {
            this.pickUp(robot, ball)
            break
          }
        }
      }
    }
  }

  private checkScore(ball: FuelBall): void {
    const owner = ball.owner
    if (!owner) return
    const hub = this.hubs.find((element) => element.team === owner)
    if (!hub) return
    const position = ball.body.translation()
    const velocity = ball.body.linvel()
    const opening = this.game.hub.openingHeightM
    const dx = position.x - hub.x
    const dz = position.z - hub.z
    const horizontalSq = dx * dx + dz * dz
    const radius = this.game.hub.openingRadiusM * 0.9
    if (
      velocity.y < 0.2 &&
      position.y > opening - 0.08 &&
      position.y < opening + SCORE_HEIGHT_TOLERANCE &&
      horizontalSq < radius * radius
    ) {
      const points = this.callbacks.onScore(owner)
      if (points <= 0) this.callbacks.onInactive(owner)
      this.queueRespawn(ball, points > 0 ? 2.2 : 1.2)
    }
  }

  private pickUp(robot: Robot, ball: FuelBall): void {
    const list = this.held.get(robot) ?? []
    list.push(ball)
    this.held.set(robot, list)
    ball.mode = 'held'
    ball.owner = null
    ball.body.setEnabled(false)
    robot.mesh.group.add(ball.mesh)
    this.positionHeld(robot)
    robot.heldFuel = list.length
  }

  private positionHeld(robot: Robot): void {
    const list = this.held.get(robot)
    if (!list) return
    for (let i = 0; i < list.length; i += 1) {
      const ball = list[i]
      if (!ball) continue
      const column = i % 4
      const row = Math.floor(i / 4)
      ball.mesh.position.set((column - 1.5) * 0.145, 0.2 + row * 0.14, -0.03)
      ball.mesh.quaternion.identity()
    }
  }

  /** Launch one held FUEL. Returns false when empty or on cooldown. */
  tryLaunch(robot: Robot): boolean {
    if ((this.launchCooldowns.get(robot) ?? 0) > 0) return false
    const list = this.held.get(robot)
    if (!list || list.length === 0) return false
    const ball = list.pop()
    if (!ball) return false
    robot.heldFuel = list.length

    const pose = robot.getPose()
    const velocity = this.launchVelocity(robot, pose)
    ball.mode = 'shot'
    ball.owner = robot.team
    ball.respawnIn = 0
    const muzzleX = pose.x + Math.sin(pose.yaw) * 0.5
    const muzzleZ = pose.z + Math.cos(pose.yaw) * 0.5
    ball.mesh.removeFromParent()
    this.scene.add(ball.mesh)
    ball.mesh.visible = true
    ball.mesh.position.set(muzzleX, 0.62, muzzleZ)

    ball.body.setEnabled(true)
    ball.body.setTranslation({ x: muzzleX, y: 0.62, z: muzzleZ }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel(velocity, true)
    ball.body.setAngvel({ x: this.random() * 6, y: this.random() * 6, z: this.random() * 6 }, true)

    this.launchCooldowns.set(robot, LAUNCH_COOLDOWN)
    this.positionHeld(robot)
    return true
  }

  /**
   * Shot solution. When the robot is roughly facing its own HUB, compute a
   * ballistic velocity that drops the FUEL through the top opening. This is a
   * gameplay assist, not an official REBUILT control system: the piece is still
   * a real projectile that can be blocked or deflected.
   */
  private launchVelocity(
    robot: Robot,
    pose: { x: number; z: number; yaw: number },
  ): { x: number; y: number; z: number } {
    const hub = this.hubs.find((element) => element.team === robot.team)
    if (hub) {
      const dx = hub.x - pose.x
      const dz = hub.z - pose.z
      const distance = Math.hypot(dx, dz)
      const dot = (Math.sin(pose.yaw) * dx + Math.cos(pose.yaw) * dz) / (distance || 1)
      if (distance > 1.0 && distance < 8.5 && dot > 0.45) {
        const flight = Math.max(0.8, Math.min(1.4, distance / 4))
        const targetY = this.game.hub.openingHeightM + 0.4
        const vy = (targetY - 0.62 + 0.5 * 9.81 * flight * flight) / flight
        return { x: dx / flight, y: vy, z: dz / flight }
      }
    }
    const forwardX = Math.sin(pose.yaw)
    const forwardZ = Math.cos(pose.yaw)
    return { x: forwardX * LAUNCH_SPEED, y: LAUNCH_LIFT, z: forwardZ * LAUNCH_SPEED }
  }

  /** Release and recycle any FUEL held by a robot (used by reset). */
  releaseHeld(robot: Robot): void {
    const list = this.held.get(robot)
    if (!list) return
    for (const ball of list) this.queueRespawn(ball, 1.4)
    this.held.delete(robot)
    robot.heldFuel = 0
  }

  reset(): void {
    for (const robot of this.held.keys()) robot.heldFuel = 0
    this.held.clear()
    this.launchCooldowns.clear()
    this.spawnCursor = 0
    for (let i = 0; i < this.balls.length; i += 1) {
      const ball = this.balls[i]
      if (!ball) continue
      const spawn = this.spawnPoints[i] ?? { x: 0, z: 0 }
      ball.mesh.removeFromParent()
      this.scene.add(ball.mesh)
      ball.mesh.visible = true
      ball.mode = 'field'
      ball.owner = null
      ball.respawnIn = 0
      ball.body.setEnabled(true)
      ball.body.setTranslation({ x: spawn.x, y: 0.09, z: spawn.z }, true)
      ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
      ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      ball.mesh.position.set(spawn.x, 0.09, spawn.z)
    }
  }

  private queueRespawn(ball: FuelBall, seconds: number): void {
    ball.mode = 'queued'
    ball.owner = null
    ball.respawnIn = seconds
    ball.mesh.visible = false
    ball.body.setEnabled(false)
    ball.mesh.removeFromParent()
    this.scene.add(ball.mesh)
  }

  private respawn(ball: FuelBall): void {
    const spawn = this.spawnPoints[this.spawnCursor % this.spawnPoints.length] ?? { x: 0, z: 0 }
    this.spawnCursor += 1
    const jitterX = (this.random() - 0.5) * 2.2
    const jitterZ = (this.random() - 0.5) * 2.2
    const x = Math.max(FIELD_BOUNDS.minX + 1, Math.min(FIELD_BOUNDS.maxX - 1, spawn.x + jitterX))
    const z = Math.max(FIELD_BOUNDS.minZ + 1, Math.min(FIELD_BOUNDS.maxZ - 1, spawn.z + jitterZ))
    ball.mode = 'field'
    ball.owner = null
    ball.respawnIn = 0
    ball.body.setEnabled(true)
    ball.body.setTranslation({ x, y: 0.09, z }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    ball.mesh.position.set(x, 0.09, z)
    ball.mesh.visible = true
  }

  dispose(): void {
    for (const ball of this.balls) {
      ball.mesh.removeFromParent()
      this.world.removeRigidBody(ball.body)
    }
    this.balls.length = 0
    this.geometry.dispose()
    this.material.dispose()
  }
}
