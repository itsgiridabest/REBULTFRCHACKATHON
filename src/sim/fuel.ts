import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import type { Robot } from './robot'
import type { ShotStatus, TeamId } from './types'
import { FIELD_BOUNDS } from './types'
import { MUZZLE_Y, openingRise, shootingBand, solveLaunch } from './ballistics'

type FuelMode = 'field' | 'held' | 'shot' | 'queued'

interface FuelBall {
  body: RAPIER.RigidBody
  mesh: THREE.Mesh
  mode: FuelMode
  owner: TeamId | null
  respawnIn: number
  shotTime: number
  prevX: number
  prevY: number
  prevZ: number
  /** HUB that processed this FUEL; it re-enters through that HUB's exits. */
  exitTeam: TeamId | null
}

export interface StagedPiece {
  x: number
  y: number
  z: number
}

export interface FuelCallbacks {
  /** Return the points awarded (0 = inactive hub). */
  onScore: (team: TeamId) => number
  onInactive: (team: TeamId) => void
  onLaunch?: (team: TeamId) => void
  onCollect?: (team: TeamId) => void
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

/**
 * Lay pieces out on a jittered grid instead of pure random scatter, matching
 * the real staging: piles in each DEPOT, stacks in each OUTPOST chute and a
 * loose band in the neutral-zone corral. Elevated zones (chutes) drop their
 * pieces into place under gravity.
 */
export function stagePieces(game: GameDefinition): StagedPiece[] {
  const rng = mulberry32(0x1234)
  const points: StagedPiece[] = []
  const radius = game.piece.radiusM
  for (const zone of game.piece.spawnZones) {
    const layers = Math.max(1, zone.layers ?? 1)
    const perLayer = Math.ceil(zone.count / layers)
    const aspect = zone.widthM / Math.max(0.1, zone.depthM)
    const columns = Math.max(1, Math.round(Math.sqrt(perLayer * aspect)))
    const rows = Math.max(1, Math.ceil(perLayer / columns))
    const cellWidth = zone.widthM / columns
    const cellDepth = zone.depthM / rows
    const jitter = Math.min(cellWidth, cellDepth) * 0.16
    const baseY = zone.heightM ?? radius + 0.012
    for (let i = 0; i < zone.count; i += 1) {
      const layer = Math.floor(i / perLayer)
      const index = i % perLayer
      const column = index % columns
      const row = Math.floor(index / columns)
      points.push({
        x: zone.x - zone.widthM / 2 + (column + 0.5) * cellWidth + (rng() - 0.5) * jitter,
        y: baseY + layer * (radius * 2 + 0.006) + (rng() - 0.5) * jitter * 0.5,
        z: zone.z - zone.depthM / 2 + (row + 0.5) * cellDepth + (rng() - 0.5) * jitter,
      })
    }
  }
  return points
}

const SHOT_LIFETIME = 7
const SCORE_WINDOW = 0.3
/** Gimbal range of the hood; the shot direction can chase the HUB by this much. */
const AIM_ASSIST_RAD = 0.18
/** Absolute heading error that still counts as aimed at the HUB. */
const ALIGN_TOLERANCE_RAD = 0.2
const MIN_SHOT_RPM = 0.35
export type { ShotStatus }

interface ShotSolution {
  status: ShotStatus
  velocity: { x: number; y: number; z: number }
  /** World yaw the ball actually leaves at (chassis + turret/gimbal). */
  yaw: number
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))

export class FuelManager {
  private readonly world: RAPIER.World
  private readonly scene: THREE.Scene
  private readonly game: GameDefinition
  private readonly callbacks: FuelCallbacks
  private readonly geometry: THREE.SphereGeometry
  private readonly material: THREE.MeshStandardMaterial
  private readonly balls: FuelBall[] = []
  private readonly held = new Map<Robot, FuelBall[]>()
  private readonly launchCooldowns = new Map<Robot, number>()
  /** Minimum spacing between FUEL leaving a HUB's exits, per alliance. */
  private readonly hubReleaseCooldown = new Map<TeamId, number>()
  private readonly spawnPoints: StagedPiece[] = []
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
    this.geometry = new THREE.SphereGeometry(game.piece.radiusM, 14, 10)
    this.material = new THREE.MeshStandardMaterial({
      color: game.piece.color,
      roughness: 0.72,
      metalness: 0.02,
      emissive: 0x332300,
      emissiveIntensity: 0.55,
    })

    this.buildSpawnPoints()
    for (let i = 0; i < game.piece.count; i += 1) {
      this.balls.push(this.createBall(i))
    }
  }

  private buildSpawnPoints(): void {
    this.spawnPoints.push(...stagePieces(this.game))
  }

  private createBall(index: number): FuelBall {
    const spawn = this.spawnPoints[index] ?? { x: 0, y: 0.09, z: 0 }
    const radius = this.game.piece.radiusM
    const volume = (4 / 3) * Math.PI * radius ** 3
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setLinearDamping(0.16)
        .setAngularDamping(0.42)
        .setCcdEnabled(true)
        .setCanSleep(true),
    )
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(radius)
        .setDensity(this.game.piece.massKg / volume)
        .setFriction(0.52)
        .setRestitution(0.34),
      body,
    )
    const mesh = new THREE.Mesh(this.geometry, this.material)
    mesh.position.set(spawn.x, spawn.y, spawn.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.scene.add(mesh)
    return {
      body,
      mesh,
      mode: 'field',
      owner: null,
      respawnIn: 0,
      shotTime: 0,
      prevX: spawn.x,
      prevY: spawn.y,
      prevZ: spawn.z,
      exitTeam: null,
    }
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

  /**
   * Match preloads: real robots may start with FUEL staged in their hopper.
   * The simulator moves a few field pieces onboard before the match starts.
   */
  preload(robot: Robot, count: number): number {
    const pose = robot.getPose()
    let loaded = 0
    while (loaded < count && robot.heldFuel < robot.spec.fuelCapacity) {
      // Preload from the nearest staged pieces, like a drive team loading the
      // hopper from the pile beside their starting line.
      let best: FuelBall | null = null
      let bestDistance = Infinity
      for (const ball of this.balls) {
        if (ball.mode !== 'field') continue
        const position = ball.body.translation()
        const dx = position.x - pose.x
        const dz = position.z - pose.z
        const distance = dx * dx + dz * dz
        if (distance < bestDistance) {
          bestDistance = distance
          best = ball
        }
      }
      if (!best) break
      this.pickUp(robot, best, true)
      loaded += 1
    }
    return loaded
  }

  update(dt: number, robots: Robot[]): void {
    for (const [robot, cooldown] of this.launchCooldowns) {
      const next = cooldown - dt
      if (next <= 0) this.launchCooldowns.delete(robot)
      else this.launchCooldowns.set(robot, next)
    }
    for (const [team, cooldown] of this.hubReleaseCooldown) {
      const next = cooldown - dt
      if (next <= 0) this.hubReleaseCooldown.delete(team)
      else this.hubReleaseCooldown.set(team, next)
    }

    for (const ball of this.balls) {
      if (ball.mode === 'held') continue

      if (ball.mode === 'queued') {
        ball.respawnIn -= dt
        if (ball.respawnIn <= 0) {
          // The HUB processes FUEL and feeds it out of its four exits, so a
          // burst of scored balls trickles back into the neutral zone.
          if (ball.exitTeam && (this.hubReleaseCooldown.get(ball.exitTeam) ?? 0) > 0) {
            ball.respawnIn = 0.04
          } else {
            this.respawn(ball)
          }
        }
        continue
      }

      const position = ball.body.translation()

      if (ball.mode === 'shot') {
        ball.shotTime += dt
        this.checkScore(ball)
        if (ball.mode !== 'shot') continue

        const landedInHub = this.hubFootprint(ball)
        if (landedInHub && position.y < this.game.hub.openingHeightM - 0.35) {
          // A missed shot that fell inside the HUB is recycled through the
          // exits instead of sitting there as an obstacle.
          this.queueRespawn(ball, 1.6)
          continue
        }
        if (ball.shotTime > SHOT_LIFETIME) {
          this.queueRespawn(ball, 1.2)
          continue
        }
      }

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

      if (ball.mode === 'field') {
        for (const robot of robots) {
          if (robot.estop) continue
          if (robot.heldFuel >= robot.spec.fuelCapacity) continue
          const pose = robot.getPose()
          const dx = position.x - pose.x
          const dz = position.z - pose.z
          // The intake is at the front of the robot, not a magnetic field
          // around the whole chassis: a piece behind the bumper is not eaten.
          const forward = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw)
          const lateral = dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw)
          // The roller intake only swallows what its mouth reaches. At speed the
          // robot sweeps pieces in; stopped, it has to touch them with the mouth.
          const mouth = robot.spec.lengthM / 2 + 0.04
          const reach = mouth + 0.16 + Math.min(0.35, pose.speedMs * 0.09)
          const halfWidth = robot.spec.widthM / 2 + 0.06
          if (
            position.y < 0.58 &&
            forward > mouth - 0.24 &&
            forward < reach &&
            Math.abs(lateral) < halfWidth
          ) {
            this.pickUp(robot, ball)
            break
          }
        }
      }

      ball.prevX = position.x
      ball.prevY = position.y
      ball.prevZ = position.z
    }
  }

  private hubFootprint(ball: FuelBall): boolean {
    if (!ball.owner) return false
    const hub = this.hubs.find((element) => element.team === ball.owner)
    if (!hub) return false
    const position = ball.body.translation()
    return (
      Math.abs(position.x - hub.x) < hub.size[0] / 2 - 0.02 &&
      Math.abs(position.z - hub.z) < hub.size[2] / 2 - 0.02
    )
  }

  private checkScore(ball: FuelBall): void {
    const owner = ball.owner
    if (!owner) return
    const hub = this.hubs.find((element) => element.team === owner)
    if (!hub) return
    const position = ball.body.translation()
    const velocity = ball.body.linvel()
    const opening = this.game.hub.openingHeightM
    const radius = this.game.hub.openingRadiusM * 0.92

    const descending = velocity.y < 0.9
    const crossedPlane = ball.prevY >= opening && position.y < opening
    const inWindow =
      position.y > opening - 0.05 &&
      position.y < opening + SCORE_WINDOW &&
      velocity.y < 0.25
    if (!descending || (!crossedPlane && !inWindow)) return

    let sampleX = position.x
    let sampleZ = position.z
    if (crossedPlane && ball.prevY !== position.y) {
      const t = Math.max(0, Math.min(1, (ball.prevY - opening) / (ball.prevY - position.y)))
      sampleX = ball.prevX + (position.x - ball.prevX) * t
      sampleZ = ball.prevZ + (position.z - ball.prevZ) * t
    }
    const dx = sampleX - hub.x
    const dz = sampleZ - hub.z
    if (dx * dx + dz * dz > radius * radius) return

    const points = this.callbacks.onScore(owner)
    if (points <= 0) this.callbacks.onInactive(owner)
    // The real HUB processes FUEL and redistributes it into the neutral zone
    // through its four base exits.      ball.exitTeam = owner
      this.queueRespawn(ball, points > 0 ? 0.9 + this.random() * 0.8 : 1.2)
  }

  private pickUp(robot: Robot, ball: FuelBall, silent = false): void {
    const list = this.held.get(robot) ?? []
    list.push(ball)
    this.held.set(robot, list)
    ball.mode = 'held'
    ball.owner = null
    ball.body.setEnabled(false)
    robot.mesh.group.add(ball.mesh)
    ball.mesh.castShadow = false
    this.positionHeld(robot)
    robot.heldFuel = list.length
    if (!silent) this.callbacks.onCollect?.(robot.team)
  }

  /** Pack held FUEL into the hopper in layers, so 30-50 piece hoppers fit. */
  private positionHeld(robot: Robot): void {
    const list = this.held.get(robot)
    if (!list) return
    const perLayer = 16
    const spacing = 0.118
    for (let i = 0; i < list.length; i += 1) {
      const ball = list[i]
      if (!ball) continue
      const layer = Math.floor(i / perLayer)
      const index = i % perLayer
      const column = index % 4
      const row = Math.floor(index / 4)
      ball.mesh.position.set(
        (column - 1.5) * spacing,
        0.24 + layer * spacing,
        -0.15 + (row - 1.5) * spacing,
      )
      ball.mesh.quaternion.identity()
    }
  }

  /** Current shot quality, used by the HUD and by the AI. */
  shotStatus(robot: Robot): ShotStatus {
    return this.solveLaunch(robot, robot.getPose(), { x: 0, y: 0, z: 0 }).status
  }

  /** Launch one held FUEL. Returns false when empty, cold or on cooldown. */
  tryLaunch(robot: Robot): boolean {
    if ((this.launchCooldowns.get(robot) ?? 0) > 0) return false
    if (robot.shooterRpm < MIN_SHOT_RPM) return false
    const list = this.held.get(robot)
    if (!list || list.length === 0) return false
    const ball = list.pop()
    if (!ball) return false
    robot.heldFuel = list.length

    const pose = robot.getPose()
    const velocity = robot.body.linvel()
    const solution = this.solveLaunch(robot, pose, velocity)
    ball.mode = 'shot'
    ball.owner = robot.team
    ball.respawnIn = 0
    ball.shotTime = 0
    const muzzleX = pose.x + Math.sin(solution.yaw) * 0.38
    const muzzleZ = pose.z + Math.cos(solution.yaw) * 0.38
    ball.mesh.removeFromParent()
    this.scene.add(ball.mesh)
    ball.mesh.visible = true
    ball.mesh.castShadow = true
    ball.mesh.position.set(muzzleX, MUZZLE_Y, muzzleZ)

    ball.body.setEnabled(true)
    ball.body.setTranslation({ x: muzzleX, y: MUZZLE_Y, z: muzzleZ }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel(solution.velocity, true)
    // Backspin around the axis perpendicular to travel.
    const spin = 4 + this.random() * 5
    ball.body.setAngvel(
      {
        x: solution.velocity.z * spin * 0.18,
        y: this.random() * 2,
        z: -solution.velocity.x * spin * 0.18,
      },
      true,
    )
    ball.prevX = muzzleX
    ball.prevY = MUZZLE_Y
    ball.prevZ = muzzleZ

    robot.consumeShot()
    // Feed rate is a robot property: dumpers stream, turrets fire deliberately.
    this.launchCooldowns.set(robot, Math.max(0.08, robot.spec.shotIntervalS))
    this.positionHeld(robot)
    this.callbacks.onLaunch?.(robot.team)
    return true
  }

  /**
   * Shooter solution. The flywheel gives a fixed exit speed for the current
   * RPM; the hood uses the low ballistic arc. That makes shots physical: at
   * full speed the sweet spot is roughly 4-8 m, a cold wheel falls short, and
   * an out-of-range shot cannot be magically steered into the HUB.
   *
   * The hood can chase the HUB inside a small gimbal angle, which models the
   * auto-aim most modern FRC shooters use without making alignment optional.
   */
  private solveLaunch(
    robot: Robot,
    pose: { x: number; z: number; yaw: number },
    robotVelocity: { x: number; y: number; z: number },
  ): ShotSolution {
    const rpm = clamp(robot.shooterRpm, 0, 1)
    const exitSpeed = robot.spec.shooterExitSpeedMs * (0.55 + 0.45 * rpm)
    const rise = openingRise(this.game.hub.openingHeightM)
    // The painted band always describes the full-speed launcher.
    const band = shootingBand(robot.spec.shooterExitSpeedMs, rise)
    let distance = 0
    let aimError = 0
    let aligned = false
    let angle = Math.PI / 4
    let zone: ShotStatus['zone'] = 'far'
    let dirYaw = pose.yaw

    // A turret swings the launcher independently of the chassis; a fixed hood
    // can only chase the HUB inside its small gimbal.
    const aimRange = robot.spec.turret ? robot.spec.turretHalfRangeRad : AIM_ASSIST_RAD
    const hub = this.hubs.find((element) => element.team === robot.team)
    if (hub) {
      const dx = hub.x - pose.x
      const dz = hub.z - pose.z
      distance = Math.hypot(dx, dz)
      const targetYaw = Math.atan2(dx, dz)
      aimError = wrapAngle(targetYaw - pose.yaw)
      aligned = Math.abs(aimError) <= (robot.spec.turret ? aimRange : ALIGN_TOLERANCE_RAD)
      const aimOffset = clamp(aimError, -aimRange, aimRange)
      dirYaw = pose.yaw + aimOffset
      robot.turretYaw = robot.spec.turret ? aimOffset : 0

      const solution = solveLaunch(exitSpeed, distance, rise)
      angle = solution.angleRad
      zone = solution.zone
    }

    const horizontal = exitSpeed * Math.cos(angle)
    return {
      status: {
        rpm,
        distanceM: distance,
        aligned,
        zone,
        aimErrorRad: aimError,
        exitSpeedMs: exitSpeed,
        angleDeg: (angle * 180) / Math.PI,
        minRangeM: band.minM,
        maxRangeM: band.maxM,
      },
      velocity: {
        x: Math.sin(dirYaw) * horizontal + robotVelocity.x,
        y: exitSpeed * Math.sin(angle),
        z: Math.cos(dirYaw) * horizontal + robotVelocity.z,
      },
      yaw: dirYaw,
    }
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
      const spawn = this.spawnPoints[i] ?? { x: 0, y: 0.09, z: 0 }
      ball.mesh.removeFromParent()
      this.scene.add(ball.mesh)
      ball.mesh.visible = true
      ball.mesh.castShadow = true
      ball.mode = 'field'
      ball.owner = null
      ball.respawnIn = 0
      ball.shotTime = 0
      ball.exitTeam = null
      ball.body.setEnabled(true)
      ball.body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true)
      ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
      ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      ball.mesh.position.set(spawn.x, spawn.y, spawn.z)
      ball.prevX = spawn.x
      ball.prevY = spawn.y
      ball.prevZ = spawn.z
    }
  }

  private queueRespawn(ball: FuelBall, seconds: number): void {
    ball.mode = 'queued'
    ball.owner = null
    ball.respawnIn = seconds
    ball.shotTime = 0
    ball.mesh.visible = false
    ball.body.setEnabled(false)
    ball.mesh.removeFromParent()
    this.scene.add(ball.mesh)
  }

  private placeBall(ball: FuelBall, x: number, y: number, z: number): void {
    ball.mode = 'field'
    ball.owner = null
    ball.respawnIn = 0
    ball.shotTime = 0
    ball.body.setEnabled(true)
    ball.body.setTranslation({ x, y, z }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    ball.mesh.position.set(x, y, z)
    ball.mesh.visible = true
    ball.mesh.castShadow = true
    ball.prevX = x
    ball.prevY = y
    ball.prevZ = z
  }

  /**
   * Push a processed piece out of one of the HUB's four neutral-zone exits.
   * The real HUB is a pass-through scorer: FUEL is counted inside and then
   * returned to the NEUTRAL ZONE, not removed from play.
   */
  private releaseFromHub(ball: FuelBall, hub: FieldElement): void {
    const towardNeutral = hub.x < 0 ? 1 : -1
    const exitZ =
      hub.z +
      (this.random() - 0.5) * 0.14 +
      [-0.42, -0.14, 0.14, 0.42][Math.floor(this.random() * 4)]!
    const x = hub.x + towardNeutral * (hub.size[0] / 2 + 0.16)
    const speed = 1.4 + this.random() * 0.9

    ball.mode = 'field'
    ball.owner = null
    ball.exitTeam = null
    ball.respawnIn = 0
    ball.shotTime = 0
    ball.body.setEnabled(true)
    ball.body.setTranslation({ x, y: 0.2, z: exitZ }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel(
      { x: towardNeutral * speed, y: 0.45, z: (this.random() - 0.5) * 0.9 },
      true,
    )
    ball.body.setAngvel(
      {
        x: (this.random() - 0.5) * 4,
        y: (this.random() - 0.5) * 4,
        z: (this.random() - 0.5) * 4,
      },
      true,
    )
    ball.mesh.position.set(x, 0.2, exitZ)
    ball.mesh.visible = true
    ball.mesh.castShadow = true
    ball.prevX = x
    ball.prevY = 0.2
    ball.prevZ = exitZ

    if (hub.team !== 'neutral') this.hubReleaseCooldown.set(hub.team, 0.14)
  }

  private respawn(ball: FuelBall): void {
    if (ball.exitTeam) {
      const hub = this.hubs.find((element) => element.team === ball.exitTeam)
      ball.exitTeam = null
      if (hub) {
        this.releaseFromHub(ball, hub)
        return
      }
    }
    const spawn = this.spawnPoints[this.spawnCursor % this.spawnPoints.length] ?? { x: 0, y: 0.09, z: 0 }
    this.spawnCursor += 1
    const jitterX = (this.random() - 0.5) * 2.2
    const jitterZ = (this.random() - 0.5) * 2.2
    const x = Math.max(FIELD_BOUNDS.minX + 1, Math.min(FIELD_BOUNDS.maxX - 1, spawn.x + jitterX))
    const z = Math.max(FIELD_BOUNDS.minZ + 1, Math.min(FIELD_BOUNDS.maxZ - 1, spawn.z + jitterZ))
    this.placeBall(ball, x, 0.09, z)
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
