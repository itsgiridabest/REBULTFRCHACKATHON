import type { GameDefinition } from '../game/types'
import type { MatchController } from '../game/match'
import type { DriveCommand, TeamId } from './types'
import type { Robot, RobotPose } from './robot'

export type AiDifficulty = 'easy' | 'normal' | 'hard'

export type AiState =
  | 'idle'
  | 'collect'
  | 'score'
  | 'roam'
  | 'recover'
  | 'climb'

export interface AiRobotLike {
  readonly team: TeamId
  readonly fuelCapacity: number
  heldFuel: number
  /** Normalized flywheel speed; absent in lightweight test doubles. */
  shooterRpm?: number
  getPose(): RobotPose
  setCommand(command: DriveCommand): void
}

export interface PieceSource {
  nearestPiece(x: number, z: number, maxDistance: number): { x: number; z: number } | null
}

export interface AiWorld {
  game: GameDefinition
  match: MatchController
  fuel: PieceSource
  robots: readonly (AiRobotLike | Robot)[]
}

export interface AiTuning {
  /** Seconds between high-level decisions (always slower than rendering). */
  decisionIntervalS: number
  speedScale: number
  turnScale: number
  aimToleranceRad: number
  fireDelayS: number
  recoverTimeS: number
  searchRadiusM: number
  /** Seconds of END GAME remaining when the bot leaves to climb. */
  climbLeadS: number
  label: string
  blurb: string
}

export const AI_TUNING: Record<AiDifficulty, AiTuning> = {
  easy: {
    decisionIntervalS: 0.5,
    speedScale: 0.6,
    turnScale: 0.7,
    aimToleranceRad: 0.32,
    fireDelayS: 1.1,
    recoverTimeS: 1.2,
    searchRadiusM: 7,
    climbLeadS: 14,
    label: 'EASY',
    blurb: 'Slower reactions, wide aim, late climb.',
  },
  normal: {
    decisionIntervalS: 0.25,
    speedScale: 0.82,
    turnScale: 0.9,
    aimToleranceRad: 0.19,
    fireDelayS: 0.6,
    recoverTimeS: 0.9,
    searchRadiusM: 9.5,
    climbLeadS: 19,
    label: 'NORMAL',
    blurb: 'Balanced reactions, reliable scoring.',
  },
  hard: {
    decisionIntervalS: 0.12,
    speedScale: 1,
    turnScale: 1,
    aimToleranceRad: 0.1,
    fireDelayS: 0.25,
    recoverTimeS: 0.7,
    searchRadiusM: 12,
    climbLeadS: 23,
    label: 'HARD',
    blurb: 'Fast updates, tight aim, early climb.',
  },
}

export const AI_DIFFICULTY_ORDER: AiDifficulty[] = ['easy', 'normal', 'hard']

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

interface Obstacle {
  x: number
  z: number
  radius: number
}

/**
 * Deterministic AI: a small state machine issuing only drivetrain commands.
 * High-level decisions run at 4–8 Hz; steering is recomputed each fixed step
 * without allocating. No position writes, no LLM calls.
 */
export interface AiOptions {
  /**
   * Autonomous run: the routine scores whatever the hopper already holds
   * before it goes looking for more, the way a match autonomous does.
   */
  auto?: boolean
}

export class AiController {
  readonly robot: AiRobotLike
  private readonly auto: boolean
  private tuning: AiTuning
  private difficulty: AiDifficulty
  private state: AiState = 'idle'
  private decisionTimer = 0
  private blockedTime = 0
  private recoverRemaining = 0
  private fireHold = 0
  private targetX = 0
  private targetZ = 0
  private targetDistance = Infinity
  private moving = false
  private launchReady = false
  private robots: readonly (AiRobotLike | Robot)[] = []
  private hubActive = true
  private readonly obstacles: Obstacle[] = []
  private readonly hubX: number
  private readonly hubZ: number
  private readonly towerX: number
  private readonly towerZ: number

  constructor(
    robot: AiRobotLike,
    game: GameDefinition,
    difficulty: AiDifficulty = 'normal',
    options: AiOptions = {},
  ) {
    this.robot = robot
    this.auto = options.auto ?? false
    this.difficulty = difficulty
    this.tuning = AI_TUNING[difficulty]
    const hub = game.elements.find(
      (element) => element.kind === 'hub' && element.team === robot.team,
    )
    this.hubX = hub?.x ?? (robot.team === 'red' ? -4.24 : 4.24)
    this.hubZ = hub?.z ?? 0
    const tower = game.elements.find(
      (element) => element.kind === 'tower' && element.team === robot.team,
    )
    const towardField = (tower?.x ?? (robot.team === 'red' ? -7.6 : 7.6)) < 0 ? 1 : -1
    this.towerX = (tower?.x ?? 7.6) + towardField * (game.tower.zoneDepthM / 2 + 0.3)
    this.towerZ = tower?.z ?? 2.55
    for (const element of game.elements) {
      if (element.kind === 'hub') this.obstacles.push({ x: element.x, z: element.z, radius: 1.7 })
      if (element.kind === 'tower') this.obstacles.push({ x: element.x, z: element.z, radius: 1.0 })
    }
  }

  setDifficulty(difficulty: AiDifficulty): void {
    this.difficulty = difficulty
    this.tuning = AI_TUNING[difficulty]
    this.decisionTimer = Math.min(this.decisionTimer, this.tuning.decisionIntervalS)
  }

  getDifficulty(): AiDifficulty {
    return this.difficulty
  }

  getState(): AiState {
    return this.state
  }

  reset(): void {
    this.state = 'idle'
    this.decisionTimer = 0
    this.blockedTime = 0
    this.recoverRemaining = 0
    this.fireHold = 0
    this.targetDistance = Infinity
    this.moving = false
    this.launchReady = false
    this.robot.setCommand({ forward: 0, strafe: 0, omega: 0 })
  }

  /** True once per ready shot; the caller launches and clears it. */
  wantsLaunch(): boolean {
    return this.launchReady
  }

  clearLaunch(): void {
    this.launchReady = false
  }

  /** True while lining up a shot, so the caller can spin the flywheel up. */
  wantsSpin(): boolean {
    return this.state === 'score' && this.robot.heldFuel > 0 && this.hubActive
  }

  update(dt: number, world: AiWorld): void {
    this.launchReady = false
    this.robots = world.robots
    this.hubActive = world.match.activeHub[this.robot.team]

    if (this.state === 'recover') {
      this.recoverRemaining -= dt
      this.robot.setCommand({
        forward: -0.75 * this.tuning.speedScale,
        strafe: 0,
        omega: 0.8 * this.tuning.turnScale,
      })
      this.moving = true
      if (this.recoverRemaining <= 0) {
        this.state = 'idle'
        this.decisionTimer = 0
        this.blockedTime = 0
      }
      return
    }

    this.decisionTimer -= dt
    if (this.decisionTimer <= 0) {
      this.think(world)
      this.decisionTimer = this.tuning.decisionIntervalS
    }

    const pose = this.robot.getPose()
    this.moving = false
    this.drive(pose)
    this.maybeLaunch(pose, dt)
    this.detectStuck(dt, pose)
  }

  private think(world: AiWorld): void {
    const pose = this.robot.getPose()
    const match = world.match
    const inEndgame = match.phase === 'endgame'
    const timeLeft = match.timeRemaining

    // The autonomous routine spends its preloads first: scoring them is the
    // whole point of an auto, so it does not wander off to collect instead.
    if (
      this.auto &&
      match.phase === 'auto' &&
      this.robot.heldFuel > 0 &&
      this.state !== 'score' &&
      this.hubActive
    ) {
      this.enterState('score')
      return
    }

    if (inEndgame && timeLeft < this.tuning.climbLeadS && match.canClimb(this.robot.team)) {
      this.enterState('climb')
      this.targetX = this.towerX
      this.targetZ = this.towerZ
      return
    }

    // Do not dump FUEL into an inactive HUB: keep collecting and wait it out.
    if (!match.activeHub[this.robot.team]) {
      if (this.robot.heldFuel < this.robot.fuelCapacity) {
        const piece = world.fuel.nearestPiece(pose.x, pose.z, this.tuning.searchRadiusM)
        if (piece) {
          if (this.state !== 'collect') this.enterState('collect')
          this.targetX = piece.x
          this.targetZ = piece.z
          return
        }
      }
      if (this.state !== 'roam') this.enterState('roam')
      this.targetX = this.hubX + (this.hubX > 0 ? -3.4 : 3.4)
      this.targetZ = this.hubZ
      return
    }

    if (this.state === 'score' && this.robot.heldFuel > 0) return

    if (this.robot.heldFuel >= this.robot.fuelCapacity) {
      this.enterState('score')
      return
    }

    const piece = world.fuel.nearestPiece(
      pose.x,
      pose.z,
      this.tuning.searchRadiusM,
    )
    if (piece) {
      if (this.state !== 'collect') this.enterState('collect')
      this.targetX = piece.x
      this.targetZ = piece.z
      return
    }

    if (this.state !== 'roam') this.enterState('roam')
    this.targetX = 0
    this.targetZ = 0
  }

  private enterState(next: AiState): void {
    this.state = next
    this.fireHold = 0
    this.blockedTime = 0
  }

  private drive(pose: RobotPose): void {
    if (this.state === 'score') {
      const hubDx = this.hubX - pose.x
      const hubDz = this.hubZ - pose.z
      const hubDistance = Math.hypot(hubDx, hubDz)
      // Firing spot ~4.2 m from the HUB, inside the turret's scoring band.
      const spotX = this.hubX + (this.hubX < 0 ? 4.2 : -4.2)
      const spotDistance = Math.hypot(spotX - pose.x, this.hubZ - pose.z)

      // The launcher is locked outside the band, so drive back into it first.
      if (hubDistance > 6.4 || hubDistance < 3.8 || spotDistance > 2.2) {
        this.moveTo(spotX, this.hubZ, pose, this.hubX, this.hubZ)
      } else {
        const aimError = wrapAngle(Math.atan2(hubDx, hubDz) - pose.yaw)
        this.setCommand({
          forward: 0,
          strafe: 0,
          omega: clamp(aimError * 2.2 * this.tuning.turnScale, -1, 1),
        })
        this.targetDistance = 0
      }
      if (this.robot.heldFuel === 0) {
        this.enterState('idle')
        this.decisionTimer = 0
      }
      return
    }

    if (this.state === 'climb') {
      const distance = Math.hypot(this.targetX - pose.x, this.targetZ - pose.z)
      if (distance < 0.55) {
        const aim = wrapAngle(
          Math.atan2(this.hubX - pose.x, this.hubZ - pose.z) - pose.yaw,
        )
        this.setCommand({ forward: 0, strafe: 0, omega: clamp(aim * 0.5, -1, 1) })
        this.targetDistance = distance
        this.moving = false
      } else {
        this.moveTo(this.targetX, this.targetZ, pose)
      }
      return
    }

    this.moveTo(this.targetX, this.targetZ, pose)
  }

  private moveTo(
    targetX: number,
    targetZ: number,
    pose: RobotPose,
    faceX?: number,
    faceZ?: number,
  ): void {
    const dx = targetX - pose.x
    const dz = targetZ - pose.z
    const distance = Math.hypot(dx, dz)
    this.targetDistance = distance
    if (distance < 0.28) {
      this.setCommand({ forward: 0, strafe: 0, omega: 0 })
      return
    }

    let dirX = dx / distance
    let dirZ = dz / distance

    // Simple local avoidance: steer around the HUBs and TOWERs.
    for (const obstacle of this.obstacles) {
      const ox = pose.x - obstacle.x
      const oz = pose.z - obstacle.z
      const obstacleDistance = Math.hypot(ox, oz)
      if (obstacleDistance < obstacle.radius && obstacleDistance > 0.001) {
        const push = (obstacle.radius - obstacleDistance) / obstacle.radius
        dirX += (ox / obstacleDistance) * push * 1.6
        dirZ += (oz / obstacleDistance) * push * 1.6
      }
    }

    // Keep a little distance from other robots.
    for (const other of this.robots) {
      if (other === this.robot) continue
      const otherPose = other.getPose()
      const ox = pose.x - otherPose.x
      const oz = pose.z - otherPose.z
      const otherDistance = Math.hypot(ox, oz)
      if (otherDistance < 1.4 && otherDistance > 0.001) {
        const push = (1.4 - otherDistance) / 1.4
        dirX += (ox / otherDistance) * push * 1.4
        dirZ += (oz / otherDistance) * push * 1.4
      }
    }

    const length = Math.hypot(dirX, dirZ) || 1
    dirX /= length
    dirZ /= length

    const aimX = faceX ?? targetX
    const aimZ = faceZ ?? targetZ
    const desiredYaw = Math.atan2(aimX - pose.x, aimZ - pose.z)
    const yawError = wrapAngle(desiredYaw - pose.yaw)

    const forward = Math.sin(pose.yaw) * dirX + Math.cos(pose.yaw) * dirZ
    const strafe = Math.cos(pose.yaw) * dirX - Math.sin(pose.yaw) * dirZ
    let speed = this.tuning.speedScale
    if (distance < 1.4) speed *= Math.max(0.35, distance / 1.4)
    if (Math.abs(yawError) > 1.6) speed *= 0.55

    this.setCommand({
      forward: clamp(forward * speed, -1, 1),
      strafe: clamp(strafe * speed, -1, 1),
      omega: clamp(yawError * 2.2 * this.tuning.turnScale, -1, 1),
    })
    this.moving = true
  }

  private setCommand(command: DriveCommand): void {
    this.robot.setCommand(command)
  }

  private maybeLaunch(pose: RobotPose, dt: number): void {
    if (
      this.state !== 'score' ||
      this.robot.heldFuel <= 0 ||
      !this.hubActive
    ) {
      this.fireHold = 0
      return
    }
    const hubDx = this.hubX - pose.x
    const hubDz = this.hubZ - pose.z
    const distance = Math.hypot(hubDx, hubDz)
    const error = Math.abs(wrapAngle(Math.atan2(hubDx, hubDz) - pose.yaw))
    // The launcher only fires inside the turret's drag-corrected 3.0-8.4 m band;
    // this window keeps a margin so a cold wheel never gets a locked trigger.
    const aligned =
      error < this.tuning.aimToleranceRad && distance > 3.5 && distance < 6.6
    const warm = (this.robot.shooterRpm ?? 1) >= 0.8
    if (aligned && warm && pose.speedMs < 1.2) {
      this.fireHold += dt
      if (this.fireHold >= this.tuning.fireDelayS) {
        this.launchReady = true
      }
    } else {
      this.fireHold = 0
    }
  }

  private detectStuck(dt: number, pose: RobotPose): void {
    if (!this.moving || this.state === 'climb' || this.targetDistance < 0.8) {
      this.blockedTime = 0
      return
    }
    if (pose.speedMs < 0.15) this.blockedTime += dt
    else this.blockedTime = Math.max(0, this.blockedTime - dt * 2)

    if (this.blockedTime > 1.1) {
      this.state = 'recover'
      this.recoverRemaining = this.tuning.recoverTimeS
      this.blockedTime = 0
    }
  }
}
