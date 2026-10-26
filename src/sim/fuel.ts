import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import { inAllianceZone } from '../game/fieldSpec'
import type { Robot } from './robot'
import type { ShotStatus, TeamId } from './types'
import { FIELD_BOUNDS } from './types'
import {
  BALL_DRAG,
  MUZZLE_Y,
  dragTravel,
  openingRise,
  shootingBand,
  solveAim,
  solveShot,
} from './ballistics'

/**
 * `processing` is FUEL that just dropped through the HUB opening: it is still a
 * visible, falling physics body inside the HUB while the HUB counts it, and is
 * pushed back out of an exit a moment later.
 */
type FuelMode = 'field' | 'held' | 'shot' | 'processing' | 'queued'

interface FuelBall {
  body: RAPIER.RigidBody
  /** Stable slot in the shared FUEL InstancedMesh. */
  slot: number
  mode: FuelMode
  owner: TeamId | null
  respawnIn: number
  shotTime: number
  prevX: number
  prevY: number
  prevZ: number
  /** HUB that processed this FUEL; it re-enters through that HUB's exits. */
  exitTeam: TeamId | null
  /** Set once this shot has been reported as leaving the FIELD (G405). */
  outOfField: boolean
  /**
   * Was this shot launched with the BUMPERS at least partly inside the robot's
   * own ALLIANCE ZONE (G407)? The HUB only accepts FUEL that comes over its rim
   * from that side: a piece launched from the NEUTRAL ZONE, i.e. from the middle
   * of the field, meets the outside of the clear funnel glass and is rejected
   * there instead of dropping through the opening.
   */
  launchedInZone: boolean
}

export interface StagedPiece {
  x: number
  y: number
  z: number
}

export interface FuelCallbacks {
  /**
   * Return the points awarded (0 = inactive hub). `point` is where the FUEL
   * crossed the HUB opening plane, in meters.
   */
  onScore: (team: TeamId, point?: { x: number; y: number; z: number }) => number
  onInactive: (team: TeamId) => void
  onLaunch?: (team: TeamId) => void
  onCollect?: (team: TeamId) => void
  /**
   * Called once when a launched piece leaves the playing area, i.e. FUEL out of
   * the FIELD (§7 G405, a MINOR FOUL for the alliance that put it there).
   */
  onOutOfField?: (team: TeamId) => void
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
 * Lay pieces out in tidy rectangular grids: whole rows and columns, even
 * spacing, centred in each staging zone with no jitter. Match-start FUEL is
 * staged by hand in the real game — one flat sheet across the neutral-zone
 * corral, a small block in each DEPOT and a stack in each OUTPOST chute — so
 * the sim uses the same clean layout instead of a random scatter. Elevated
 * zones (chutes) still sit above the carpet and settle under gravity.
 */
export function stagePieces(game: GameDefinition): StagedPiece[] {
  const points: StagedPiece[] = []
  const radius = game.piece.radiusM
  /** One ball diameter plus a finger gap: neighbours never touch or overlap. */
  const spacing = radius * 2 + 0.012
  for (const zone of game.piece.spawnZones) {
    const layers = Math.max(1, zone.layers ?? 1)
    const perLayer = Math.ceil(zone.count / layers)
    const aspect = zone.widthM / Math.max(0.1, zone.depthM)
    // Only as many pieces across and down as physically fit, so the grid stays
    // a clean array inside the staged area.
    const maxColumns = Math.max(1, Math.floor(zone.widthM / spacing))
    const maxRows = Math.max(1, Math.floor(zone.depthM / spacing))
    let columns = Math.max(
      1,
      Math.min(maxColumns, Math.ceil(Math.sqrt(perLayer * aspect))),
    )
    let rows = Math.ceil(perLayer / columns)
    if (rows > maxRows) {
      rows = maxRows
      columns = Math.max(1, Math.min(maxColumns, Math.ceil(perLayer / rows)))
      rows = Math.ceil(perLayer / columns)
    }
    const stepX = zone.widthM / columns
    const stepZ = zone.depthM / rows
    const baseY = zone.heightM ?? radius + 0.002
    const layerStep = radius * 2 + 0.002
    for (let i = 0; i < zone.count; i += 1) {
      const layer = Math.floor(i / perLayer)
      const index = i % perLayer
      const column = index % columns
      const row = Math.floor(index / columns)
      points.push({
        x: zone.x + (column - (columns - 1) / 2) * stepX,
        y: baseY + layer * layerStep,
        z: zone.z + (row - (rows - 1) / 2) * stepZ,
      })
    }
  }
  return points
}

const SHOT_LIFETIME = 7
const SCORE_WINDOW = 0.06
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
  muzzleX: number
  muzzleZ: number
  /** Distance the arc was solved for, from the mouth to the aim point. */
  aimDistanceM: number
  /** Velocity the ball already carries at the mouth (chassis + sweep). */
  inheritX: number
  inheritZ: number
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
  /** One draw call for every FUEL on the field, in the hoppers and in flight. */
  private readonly instances: THREE.InstancedMesh
  private readonly balls: FuelBall[] = []
  /** Reused per-instance scratch; nothing is allocated in the render loop. */
  private readonly scratch = new THREE.Object3D()
  private readonly instanceMatrix = new THREE.Matrix4()
  private readonly heldOffset = new THREE.Vector3()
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
    this.geometry = new THREE.SphereGeometry(game.piece.radiusM, 16, 12)
    // Official FUEL is yellow foam (§5.10.1); the warm emissive tint keeps a
    // piece visible in shadow without making it look like a lamp.
    this.material = new THREE.MeshStandardMaterial({
      color: game.piece.color,
      roughness: 0.6,
      metalness: 0.02,
      emissive: 0x3a3000,
      emissiveIntensity: 0.4,
    })

    const slots = Math.max(1, game.piece.count)
    this.instances = new THREE.InstancedMesh(this.geometry, this.material, slots)
    this.instances.name = 'fuel'
    this.instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.instances.castShadow = true
    this.instances.receiveShadow = false
    // Bounds are hand-set because instance matrices change every frame: a
    // sphere that covers the whole field means the batch is never culled while
    // any piece is visible, and three does not have to recompute it.
    this.instances.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 11)
    this.instances.frustumCulled = true
    this.scene.add(this.instances)
    // Start every slot parked off-stage so no instance flashes at the origin.
    for (let slot = 0; slot < slots; slot += 1) this.hideSlot(slot)
    this.instances.instanceMatrix.needsUpdate = true

    this.buildSpawnPoints()
    for (let i = 0; i < game.piece.count; i += 1) {
      this.balls.push(this.createBall(i))
    }
    this.syncInstances()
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
        .setLinearDamping(BALL_DRAG)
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
    return {
      body,
      slot: index,
      mode: 'field',
      owner: null,
      respawnIn: 0,
      shotTime: 0,
      prevX: spawn.x,
      prevY: spawn.y,
      prevZ: spawn.z,
      exitTeam: null,
      outOfField: false,
      launchedInZone: true,
    }
  }

  /** Nearest available (on-field) FUEL, used by the AI at decision frequency. */
  nearestPiece(x: number, z: number, maxDistance: number): { x: number; z: number } | null {
    let bestDistance = maxDistance * maxDistance
    let best: { x: number; z: number } | null = null
    for (const ball of this.balls) {
      if (ball.mode !== 'field') continue
      const position = ball.body.translation()
      // The intake mouth only reaches below 0.58 m, and FUEL stacked in an
      // OUTPOST chute sits above that. Chasing it would drive the robot into
      // the chute wall for the rest of the match, so it is not a target.
      if (position.y > 0.6) continue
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

      if (ball.mode === 'processing') {
        // The HUB counts the piece, then feeds it back onto the field through
        // one of its four base exits. The ball stays visible while it falls
        // inside the HUB, so the whole cycle reads on screen.
        ball.respawnIn -= dt
        if (ball.respawnIn <= 0) {
          const team = ball.exitTeam
          const exitBusy = team ? (this.hubReleaseCooldown.get(team) ?? 0) > 0 : false
          if (exitBusy) {
            ball.respawnIn = 0.04
          } else {
            this.respawn(ball)
            continue
          }
        }
      }

      if (ball.mode === 'queued') {
        ball.respawnIn -= dt
        if (ball.respawnIn <= 0) {
          // Out-of-play FUEL: recycle it, respecting the same per-HUB feed rate
          // so a pile of lost pieces does not all reappear at once.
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
        // A launched piece outside the playing area is FUEL out of the FIELD
        // (§7 G405). Report it once per piece, before the normal recycle; held,
        // processing and queued pieces never reach this branch as shots.
        if (ball.mode === 'shot' && ball.owner && !ball.outOfField) {
          ball.outOfField = true
          this.callbacks.onOutOfField?.(ball.owner)
        }
        this.queueRespawn(ball, 1.2)
        continue
      }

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

    this.syncInstances()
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
    // Count the ball as it drops through the plane, not while it is still a
    // hand's width above the rim heading in.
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

    // A piece launched from the middle of the field — from the NEUTRAL ZONE, past
    // the ALLIANCE ZONE line — comes down onto the outside of the funnel glass,
    // not into the opening. The rim is square to a shot from the CENTER LINE, so
    // it is turned away there and falls back onto the carpet: no point, and the
    // MAJOR FOUL for the illegal launch still stands.
    if (!ball.launchedInZone) {
      this.rejectAtGlass(ball, hub, dx, dz)
      return
    }

    // Report the point where the piece crossed the rim plane, not the frame it
    // happened to be on a 60 Hz step later.
    const points = this.callbacks.onScore(owner, {
      x: sampleX,
      y: crossedPlane ? opening : position.y,
      z: sampleZ,
    })
    if (points <= 0) this.callbacks.onInactive(owner)
    // The real HUB processes FUEL and redistributes it into the neutral zone
    // through its four base exits. The piece keeps falling inside the HUB while
    // it is counted, then `respawn` rolls it out of an exit onto the field.
    ball.mode = 'processing'
    ball.owner = null
    ball.exitTeam = owner
    ball.shotTime = 0
    ball.respawnIn = points > 0 ? 0.75 + this.random() * 0.5 : 1.1
  }

  /**
   * Turn a shot that came from the wrong half of the field away from the HUB.
   *
   * The piece is dropped onto the rim on the side it arrived from and pushed
   * back out over it, so it lands beside the HUB instead of inside it. It stays
   * in play as a normal loose FUEL piece once it comes down.
   */
  private rejectAtGlass(ball: FuelBall, hub: FieldElement, dx: number, dz: number): void {
    const length = Math.hypot(dx, dz) || 1
    const nx = dx / length
    const nz = dz / length
    // Outside the rim by a ball radius, so the piece is visibly on the glass
    // rather than appearing inside the opening it just failed to enter.
    const standoff = this.game.hub.openingRadiusM + this.game.piece.radiusM + 0.02
    const x = hub.x + nx * standoff
    const z = hub.z + nz * standoff
    const y = ball.body.translation().y
    ball.body.setTranslation({ x, y, z }, true)
    ball.body.setLinvel({ x: nx * 1.6, y: 0.55, z: nz * 1.6 }, true)
    ball.body.setAngvel({ x: nz * 3, y: 0, z: -nx * 3 }, true)
    // Keep the swept scoring check from re-reading the old, inside-the-rim
    // position on the next step.
    ball.prevX = x
    ball.prevY = y
    ball.prevZ = z
    ball.shotTime = 0
    // It is loose FUEL from here on: no second attempt at the opening, no HUB
    // processing, no piece count lost. It just falls beside the HUB and rolls.
    ball.mode = 'field'
    ball.owner = null
    ball.exitTeam = null
  }

  private pickUp(robot: Robot, ball: FuelBall, silent = false): void {
    const list = this.held.get(robot) ?? []
    list.push(ball)
    this.held.set(robot, list)
    ball.mode = 'held'
    ball.owner = null
    ball.body.setEnabled(false)
    robot.heldFuel = list.length
    this.syncInstances()
    if (!silent) this.callbacks.onCollect?.(robot.team)
  }

  /**
   * Write every ball's transform into the shared instance buffer. Field, shot
   * and processing pieces follow their physics body; held pieces are packed
   * into the robot's hopper in layers, in the robot's frame, so a 50-FUEL dumper
   * shows a visibly full cage; queued pieces are parked out of sight.
   */
  private syncInstances(): void {
    for (const ball of this.balls) {
      if (ball.mode === 'held') continue
      if (ball.mode === 'queued') {
        this.hideSlot(ball.slot)
        continue
      }
      const position = ball.body.translation()
      const rotation = ball.body.rotation()
      this.scratch.position.set(position.x, position.y, position.z)
      this.scratch.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
      this.scratch.scale.setScalar(1)
      this.scratch.updateMatrix()
      this.instances.setMatrixAt(ball.slot, this.scratch.matrix)
    }

    const perLayer = 16
    const spacing = 0.118
    for (const [robot, list] of this.held) {
      const group = robot.mesh.group
      // Held pieces used to be parented to the chassis group; composing the same
      // hopper offsets with its world matrix reproduces that exactly.
      group.updateWorldMatrix(true, false)
      for (let i = 0; i < list.length; i += 1) {
        const ball = list[i]
        if (!ball) continue
        const layer = Math.floor(i / perLayer)
        const index = i % perLayer
        const column = index % 4
        const row = Math.floor(index / 4)
        this.heldOffset.set(
          (column - 1.5) * spacing,
          0.24 + layer * spacing,
          -0.15 + (row - 1.5) * spacing,
        )
        this.scratch.position.copy(this.heldOffset)
        this.scratch.quaternion.identity()
        this.scratch.scale.setScalar(1)
        this.scratch.updateMatrix()
        this.instanceMatrix.multiplyMatrices(group.matrixWorld, this.scratch.matrix)
        this.instances.setMatrixAt(ball.slot, this.instanceMatrix)
      }
    }

    this.instances.instanceMatrix.needsUpdate = true
  }

  /** Park an unused instance below the field at a sub-pixel scale. */
  private hideSlot(slot: number): void {
    this.scratch.position.set(0, -40, 0)
    this.scratch.quaternion.identity()
    this.scratch.scale.setScalar(0.0001)
    this.scratch.updateMatrix()
    this.instances.setMatrixAt(slot, this.scratch.matrix)
  }

  /** Current shot quality, used by the HUD and by the AI. */
  shotStatus(robot: Robot): ShotStatus {
    const velocity = robot.body.linvel()
    return this.solveLaunch(robot, robot.getPose(), velocity).status
  }

  /**
   * True when the robot is standing inside its own HUB's scoring band. This is
   * exactly the condition `tryLaunch` uses, so the HUD never says "in range"
   * while the trigger is locked (or the other way round).
   */
  insideShootingBand(robot: Robot): boolean {
    const velocity = robot.body.linvel()
    return this.solveLaunch(robot, robot.getPose(), velocity).status.zone !== 'far'
  }

  /**
   * Launch from the hopper. A single-barrel launcher fires one piece; a drum
   * dumper throws its whole volley (up to `spec.volley`) per trigger, side by
   * side with a little spread. Returns false when empty, cold, on cooldown, or
   * when the HUB is simply out of reach: a close shot is throttled instead of
   * being locked, so a dumper parked on its own HUB can keep dumping.
   */
  tryLaunch(robot: Robot): boolean {
    if ((this.launchCooldowns.get(robot) ?? 0) > 0) return false
    if (robot.shooterRpm < MIN_SHOT_RPM) return false
    const list = this.held.get(robot)
    if (!list || list.length === 0) return false

    const pose = robot.getPose()
    const velocity = robot.body.linvel()
    const solution = this.solveLaunch(robot, pose, velocity)
    if (solution.status.zone === 'far') return false

    // The wheel may have been throttled down for a close shot; the whole volley
    // leaves at that one speed, the way a drum driven by a single flywheel does.
    const volley = Math.max(1, Math.min(robot.spec.volley, list.length))
    const rise = openingRise(this.game.hub.openingHeightM)
    const exitSpeed = solution.status.exitSpeedMs
    for (let i = 0; i < volley; i += 1) {
      const ball = list.pop()
      if (!ball) break
      // A wide drum throws several FUEL per cycle, side by side across the
      // drum and with a little spread, so the burst fans out instead of
      // stacking into one line. Pieces sit one ball-width apart (0.17 m) so
      // they never spawn overlapping, and each is nudged forward a little.
      const spread = i - (volley - 1) / 2
      const speedScale = 1 + spread * 0.008 + (this.random() - 0.5) * 0.02
      const yaw = solution.yaw + spread * 0.008 + (this.random() - 0.5) * 0.005
      const lateral = spread * 0.17
      const forward = spread * 0.02
      const muzzleX =
        solution.muzzleX +
        Math.cos(solution.yaw) * lateral +
        Math.sin(solution.yaw) * forward
      const muzzleZ =
        solution.muzzleZ -
        Math.sin(solution.yaw) * lateral +
        Math.cos(solution.yaw) * forward
      // Each piece is re-solved for its own exit speed so the fan still drops
      // into the opening instead of straddling the rim.
      const arc = solveShot(exitSpeed * speedScale, solution.aimDistanceM, rise)
      const horizontal = exitSpeed * speedScale * Math.cos(arc.angleRad)
      this.launchBall(robot, ball, {
        muzzleX,
        muzzleZ,
        velocity: {
          x: Math.sin(yaw) * horizontal + solution.inheritX,
          y: exitSpeed * speedScale * Math.sin(arc.angleRad),
          z: Math.cos(yaw) * horizontal + solution.inheritZ,
        },
      })
    }
    robot.heldFuel = list.length
    robot.consumeShot()
    // Feed rate is a robot property: a drum dumps a volley, a turret fires
    // one piece at a time.
    this.launchCooldowns.set(robot, Math.max(0.08, robot.spec.shotIntervalS))
    this.syncInstances()
    this.callbacks.onLaunch?.(robot.team)
    return true
  }

  /** Move one piece out of the hopper and give it a launch velocity. */
  private launchBall(
    robot: Robot,
    ball: FuelBall,
    shot: { muzzleX: number; muzzleZ: number; velocity: { x: number; y: number; z: number } },
  ): void {
    const { muzzleX, muzzleZ, velocity } = shot
    ball.mode = 'shot'
    ball.owner = robot.team
    ball.respawnIn = 0
    ball.shotTime = 0
    ball.exitTeam = null
    ball.outOfField = false

    ball.body.setEnabled(true)
    ball.body.setTranslation({ x: muzzleX, y: MUZZLE_Y, z: muzzleZ }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel(velocity, true)
    // Backspin around the axis perpendicular to travel.
    const spin = 4 + this.random() * 5
    ball.body.setAngvel(
      {
        x: velocity.z * spin * 0.18,
        y: this.random() * 2,
        z: -velocity.x * spin * 0.18,
      },
      true,
    )
    ball.prevX = muzzleX
    ball.prevY = MUZZLE_Y
    ball.prevZ = muzzleZ
    // G407 decides whether the HUB will take this piece. A launch only counts
    // while the bumpers are partially or fully inside the robot's ALLIANCE ZONE,
    // so a robot with half a chassis of overhang past the tape is still legal —
    // the same reading the referee uses, and the same test the HUD shows.
    ball.launchedInZone = inAllianceZone(
      robot.team,
      robot.getPose().x,
      robot.spec.lengthM / 2,
    )
  }

  /**
   * Shooter solution. The flywheel gives a fixed exit speed for the current
   * RPM; the hood lobs the steep arc that drops through the HUB opening. The
   * arc is integrated with the ball's real drag, so the shot lands where it is
   * aimed instead of falling short, and the lead uses the ball's own flight
   * time, so scoring works while driving.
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
    // The band follows the current flywheel: a cold wheel cannot reach as far,
    // and the HUD must not claim a range the launcher cannot deliver. Measured
    // from the robot centre, so it lines up with the HUD range meter.
    const band = shootingBand(exitSpeed, rise, robot.spec.muzzleOffsetM)
    const muzzleOffset = robot.spec.muzzleOffsetM
    const turret = robot.spec.turret
    // A turret swings the launcher independently of the chassis; a fixed hood
    // can only chase the HUB inside its small gimbal.
    const aimRange = turret ? robot.spec.turretHalfRangeRad : AIM_ASSIST_RAD
    let distance = 0
    let aimError = 0
    let aligned = false
    let angle = Math.PI / 4
    let zone: ShotStatus['zone'] = 'far'
    /** Exit speed the launcher actually runs at (throttled for a close shot). */
    let speed = exitSpeed
    let dirYaw = pose.yaw
    let muzzleX = pose.x
    let muzzleZ = pose.z
    let aimDistance = 0

    // Velocity the ball carries at the mouth. A turret tracks the HUB in world
    // space, so only the chassis translation carries over; a fixed launcher is
    // bolted on, so turning the chassis also sweeps its mouth sideways.
    let inheritX = robotVelocity.x
    let inheritZ = robotVelocity.z
    if (!turret) {
      const spin = robot.body.angvel().y
      inheritX += spin * Math.cos(pose.yaw) * muzzleOffset
      inheritZ -= spin * Math.sin(pose.yaw) * muzzleOffset
    }

    const hub = this.hubs.find((element) => element.team === robot.team)
    if (hub) {
      distance = Math.hypot(hub.x - pose.x, hub.z - pose.z)
      // Aim from the launcher mouth, not the chassis centre: the muzzle sits
      // ahead of the robot, and using centre distance overshoots every shot.
      let aim = solveAim(pose, { x: hub.x, z: hub.z }, muzzleOffset, aimRange)
      // Shoot-on-the-move: the ball carries the robot's velocity, so aim at the
      // HUB pulled back along that motion by the ball's actual flight time. The
      // travel is damped like the ball, so the lead is exact, not a guess. Each
      // pass re-plans the wheel too, because a throttled close shot has a
      // different flight time than a full-speed one.
      let plan = solveShot(exitSpeed, aim.distanceM, rise)
      for (let pass = 0; pass < 3; pass += 1) {
        const travel = dragTravel(plan.timeS)
        aim = solveAim(
          pose,
          { x: hub.x - inheritX * travel, z: hub.z - inheritZ * travel },
          muzzleOffset,
          aimRange,
        )
        plan = solveShot(exitSpeed, aim.distanceM, rise)
      }

      aimError = aim.aimErrorRad
      aligned = Math.abs(aimError) <= (turret ? aimRange : ALIGN_TOLERANCE_RAD)
      dirYaw = aim.yaw
      muzzleX = aim.muzzleX
      muzzleZ = aim.muzzleZ
      aimDistance = aim.distanceM
      angle = plan.angleRad
      zone = plan.zone
      speed = plan.exitSpeedMs
      robot.turretYaw = turret ? wrapAngle(dirYaw - pose.yaw) : 0
    }

    const horizontal = speed * Math.cos(angle)
    return {
      status: {
        rpm,
        distanceM: distance,
        aligned,
        zone,
        aimErrorRad: aimError,
        exitSpeedMs: speed,
        angleDeg: (angle * 180) / Math.PI,
        minRangeM: band.minM,
        maxRangeM: band.maxM,
        // §7 G407: a launch is only legal while the bumpers are partially or
        // fully inside the robot's own ALLIANCE ZONE, so the test allows half a
        // chassis of overhang past the tape. The trigger is never locked for it —
        // a real robot can always shoot from anywhere — the rules layer is what
        // turns an illegal launch into a MAJOR FOUL.
        legalZone: inAllianceZone(robot.team, pose.x, robot.spec.lengthM / 2),
      },
      velocity: {
        // The ball leaves the mouth with the launcher's speed plus whatever the
        // mouth was already doing, which is exactly what the lead compensated.
        x: Math.sin(dirYaw) * horizontal + inheritX,
        y: speed * Math.sin(angle),
        z: Math.cos(dirYaw) * horizontal + inheritZ,
      },
      yaw: dirYaw,
      muzzleX,
      muzzleZ,
      aimDistanceM: aimDistance,
      inheritX,
      inheritZ,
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
      ball.mode = 'field'
      ball.owner = null
      ball.respawnIn = 0
      ball.shotTime = 0
      ball.exitTeam = null
      ball.outOfField = false
      ball.launchedInZone = true
      ball.body.setEnabled(true)
      ball.body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true)
      ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
      ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      ball.prevX = spawn.x
      ball.prevY = spawn.y
      ball.prevZ = spawn.z
    }
    this.syncInstances()
  }

  private queueRespawn(ball: FuelBall, seconds: number): void {
    ball.mode = 'queued'
    ball.owner = null
    ball.respawnIn = seconds
    ball.shotTime = 0
    ball.body.setEnabled(false)
    this.hideSlot(ball.slot)
  }

  private placeBall(ball: FuelBall, x: number, y: number, z: number): void {
    ball.mode = 'field'
    ball.owner = null
    ball.respawnIn = 0
    ball.shotTime = 0
    ball.outOfField = false
    ball.launchedInZone = true
    ball.body.setEnabled(true)
    ball.body.setTranslation({ x, y, z }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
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
    const x = hub.x + towardNeutral * (hub.size[0] / 2 + 0.14)
    const y = 0.34
    const speed = 0.9 + this.random() * 0.6

    ball.mode = 'field'
    ball.owner = null
    ball.exitTeam = null
    ball.respawnIn = 0
    ball.shotTime = 0
    ball.launchedInZone = true
    ball.body.setEnabled(true)
    ball.body.setTranslation({ x, y, z: exitZ }, true)
    ball.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
    // Leaves the exit mouth with no lift and drops the last 0.26 m onto the
    // carpet, then rolls into the neutral zone like a real HUB feeding pieces.
    ball.body.setLinvel(
      { x: towardNeutral * speed, y: 0, z: (this.random() - 0.5) * 0.5 },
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
    ball.prevX = x
    ball.prevY = y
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
      this.world.removeRigidBody(ball.body)
    }
    this.balls.length = 0
    this.instances.removeFromParent()
    this.instances.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
