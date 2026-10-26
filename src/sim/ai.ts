import type { GameDefinition } from '../game/types'
import type { MatchController } from '../game/match'
import type { DriveCommand, RobotSpec, TeamId } from './types'
import type { Robot, RobotPose } from './robot'
import { openingRise, shootingBand } from './ballistics'
import { PLAY_SURFACE, ZONES } from '../game/fieldSpec'

/**
 * G420 buffer kept around the opponent's TOWER while they are climbing it in
 * the final 30 s: contact there is a MAJOR FOUL whoever initiates it, so the
 * docking area becomes an obstacle instead of a shortcut.
 */
const GUARD_RADIUS_M = 1.6
/**
 * Chassis distance inside which this robot is at risk of being called for G418
 * (pinning). Pinning is contact that keeps an opponent from moving for more
 * than 3 s, so a bot that is closing inside this radius backs off instead.
 */
const PIN_RADIUS_M = 0.95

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
  /** Physical limits, used to derive this robot's own firing window. */
  readonly spec?: RobotSpec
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
  /** True once the AUTO routine has spent the FUEL it started the match with. */
  private autoPreloadSpent = false
  /** Pieces the robot got stuck trying to reach, and when to try again. */
  private readonly blacklist: { x: number; z: number; until: number }[] = []
  /** Until when the bot keeps giving a pin-risk opponent room (G418). */
  private pinBackoffUntil = 0
  /** Last direction it backed away in, used while the back-off is active. */
  private pinAwayX = 0
  private pinAwayZ = 0
  private clock = 0
  private targetX = 0
  private targetZ = 0
  private targetDistance = Infinity
  private moving = false
  private launchReady = false
  private robots: readonly (AiRobotLike | Robot)[] = []
  private hubActive = true
  private readonly obstacles: Obstacle[] = []
  /** FUEL worth carrying before cycling back to the HUB. Real robots do not
   * wait for a completely full hopper, and a dumper wants two drum volleys. */
  private readonly loadTarget: number
  private readonly hubX: number
  private readonly hubZ: number
  private readonly towerX: number
  private readonly towerZ: number
  /** Distances from the HUB centre this launcher can actually score from. */
  private readonly fireMinM: number
  private readonly fireMaxM: number
  /**
   * Nearest distance from the HUB centre at which the robot can legally launch
   * (G407): its bumpers must be partly inside its own ALLIANCE ZONE, and the
   * HUB's alliance-side face is flush with that zone boundary, so the shot has
   * to be taken from the zone side of the line. 0.45 m of bumper margin.
   */
  private readonly legalShotMinM: number
  /** The furthest back in its own zone this launcher can still score from. */
  private readonly legalShotMaxM: number
  /** Distance from the HUB centre of the spot the robot drives to. */
  private readonly spotDistanceM: number
  /**
   * Across-field offset of the firing spot. The TOWER covers the straight line
   * out from the HUB, so the spot shifts to the open side and the shot is taken
   * diagonally, the way a robot in the real ALLIANCE ZONE does.
   */
  private readonly spotZOffsetM: number
  /**
   * Half the chassis length: G407 asks whether the BUMPERS touch the ALLIANCE
   * ZONE, so the chassis centre has to be this far inside the line before a
   * launch is legal.
   */
  private readonly bumperMarginM: number
  /** The opponent's TOWER, for the G420 keep-out area. */
  private readonly opponentTower: { x: number; z: number } | null
  /** Opponent TOWER currently being climbed, or null when nothing is protected. */
  private protectedTower: { x: number; z: number } | null = null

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
    this.hubX = hub?.x ?? (robot.team === 'red' ? -3.6449 : 3.6449)
    this.hubZ = hub?.z ?? 0
    // A firing window belongs to the robot, not the game: the 50-FUEL dumper
    // has a longer muzzle and a slower wheel than the turret, so its near edge
    // sits much closer to the HUB. Hard-coding one window left dumpers parked
    // inside their own scoring range with a full hopper, never shooting.
    const rise = openingRise(game.hub.openingHeightM)
    const band = robot.spec
      ? shootingBand(robot.spec.shooterExitSpeedMs, rise, robot.spec.muzzleOffsetM)
      : { minM: 0.8, maxM: 8.2 }
    // Keep a margin inside both edges so a shot is never requested on the rim of
    // the band, where a single physics step of drift would trip the lock.
    this.fireMaxM = Math.max(1.6, band.maxM - 0.3)
    const near = Math.max(0.9, Math.min(band.minM, this.fireMaxM - 1.2))
    this.fireMinM = near + 0.3
    // G407 gate: the ALLIANCE ZONE starts at |x| = ZONES.allianceLineM and the
    // HUB centre sits 3.645 m out, so the closest legal shot is taken from just
    // beyond the line. Beyond the far edge of the band the ball falls short.
    this.bumperMarginM = Math.max(0.3, (robot.spec?.lengthM ?? 0.9) / 2)
    this.legalShotMinM = Math.max(
      this.fireMinM,
      ZONES.allianceLineM + this.bumperMarginM - Math.abs(this.hubX),
    )
    // The far edge is also bounded by the ALLIANCE WALL: a robot cannot stand
    // 8 m behind a HUB that sits 4.6 m from the wall.
    const roomInZoneM =
      PLAY_SURFACE.halfLengthM - Math.abs(this.hubX) - this.bumperMarginM
    this.legalShotMaxM = Math.max(
      this.legalShotMinM + 0.5,
      Math.min(this.fireMaxM, roomInZoneM),
    )
    const baseSpotM = Math.min(
      Math.max(4.2, this.legalShotMinM + 0.15),
      this.legalShotMaxM - 0.1,
    )
    this.loadTarget = Math.max(4, Math.min(8, robot.fuelCapacity))
    const tower = game.elements.find(
      (element) => element.kind === 'tower' && element.team === robot.team,
    )
    const towardField = (tower?.x ?? (robot.team === 'red' ? -7.6 : 7.6)) < 0 ? 1 : -1
    this.towerX = (tower?.x ?? 7.6) + towardField * (game.tower.zoneDepthM / 2 + 0.3)
    this.towerZ = tower?.z ?? 2.55

    // The TOWER stands against the ALLIANCE WALL on one side of the HUB, and its
    // footprint covers the straight-out firing line: a spot dead ahead of the
    // HUB is inside the TOWER, so the bot could never stand there, would grind
    // against it, and would never shoot. Real robots shoot diagonally from the
    // open half of the zone, so the firing spot moves to the side of the HUB
    // away from its TOWER, at whatever depth keeps the shot inside the band.
    const side = this.towerZ >= 0 ? 1 : -1
    this.spotZOffsetM = side * 1.9
    const lateralReach = Math.sqrt(
      Math.max(0, this.legalShotMaxM * this.legalShotMaxM - this.spotZOffsetM ** 2),
    )
    const spotDistance = Math.max(
      this.legalShotMinM,
      Math.min(baseSpotM, lateralReach - 0.35),
    )
    this.spotDistanceM = Math.min(spotDistance, this.legalShotMaxM - 0.05)
    const enemyTower = game.elements.find(
      (element) => element.kind === 'tower' && element.team !== robot.team,
    )
    this.opponentTower = enemyTower ? { x: enemyTower.x, z: enemyTower.z } : null
    for (const element of game.elements) {
      if (element.kind === 'hub') this.obstacles.push({ x: element.x, z: element.z, radius: 1.7 })
      if (element.kind === 'tower') this.obstacles.push({ x: element.x, z: element.z, radius: 1.15 })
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
    this.autoPreloadSpent = false
    this.blacklist.length = 0
    this.pinBackoffUntil = 0
    this.pinAwayX = 0
    this.pinAwayZ = 0
    this.clock = 0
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
    this.protectedTower = this.findProtectedTower(world)
    this.clock += dt
    if (this.blacklist.length > 0) {
      for (let i = this.blacklist.length - 1; i >= 0; i -= 1) {
        if (this.blacklist[i]!.until <= this.clock) this.blacklist.splice(i, 1)
      }
    }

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
    // Once the preload is gone it plays a normal match, filling the hopper
    // before shooting instead of firing a single piece into a half-empty HUB.
    if (this.auto && match.phase === 'auto' && !this.autoPreloadSpent) {
      if (this.robot.heldFuel === 0) this.autoPreloadSpent = true
      else if (this.state !== 'score' && this.hubActive) {
        this.enterState('score')
        return
      }
    }

    if (inEndgame && timeLeft < this.tuning.climbLeadS && match.canClimb(this.robot.team)) {
      // Keep scoring while there is still FUEL worth more than the climb: a
      // loaded hopper with time left is better spent in the (now active) HUB.
      // A nearly empty one goes for the TOWER straight away.
      const worthScoring =
        this.robot.heldFuel >= this.loadTarget * 0.75 && timeLeft > 12
      if (!worthScoring) {
        this.enterState('climb')
        this.targetX = this.towerX
        this.targetZ = this.towerZ
        return
      }
    }

    // Do not dump FUEL into an inactive HUB: keep collecting and wait it out,
    // staging inside our own ALLIANCE ZONE so the shift flips with the robot
    // already in a legal firing position.
    if (!match.activeHub[this.robot.team]) {
      if (this.robot.heldFuel < this.robot.fuelCapacity) {
        const piece = this.reachablePiece(world, pose)
        if (piece) {
          if (this.state !== 'collect') this.enterState('collect')
          this.targetX = piece.x
          this.targetZ = piece.z
          return
        }
      }
      if (this.state !== 'roam') this.enterState('roam')
      const spot = this.shootingSpot()
      this.targetX = spot.x
      this.targetZ = spot.z
      return
    }

    if (this.state === 'score' && this.robot.heldFuel > 0) return

    if (this.robot.heldFuel >= this.loadTarget) {
      this.enterState('score')
      return
    }

    const piece = this.reachablePiece(world, pose)
    if (piece) {
      if (this.state !== 'collect') this.enterState('collect')
      this.targetX = piece.x
      this.targetZ = piece.z
      return
    }

    if (this.state !== 'roam') this.enterState('roam')
    if (this.auto && match.phase === 'auto') {
      // G403: an AUTO robot may not completely cross the CENTER LINE, and
      // parking on the line invites the contact MAJOR FOUL that comes with it.
      // Roam inside our own half instead of at the field centre.
      const ownSide = this.robot.team === 'red' ? -1 : 1
      this.targetX = ownSide * ZONES.allianceLineM * 0.55
      this.targetZ = 0
      return
    }
    this.targetX = 0
    this.targetZ = 0
  }

  /**
   * G420: in the final 30 s, is an opponent robot on its TOWER? If so its whole
   * docking area is a keep-out zone for this robot.
   */
  private findProtectedTower(world: AiWorld): { x: number; z: number } | null {
    if (world.match.phase !== 'endgame' || !this.opponentTower) return null
    const tower = this.opponentTower
    const opponentTeam: TeamId = this.robot.team === 'red' ? 'blue' : 'red'
    for (const other of world.robots) {
      if (other === this.robot || other.team !== opponentTeam) continue
      const pose = other.getPose()
      if (Math.hypot(pose.x - tower.x, pose.z - tower.z) < 1.25) return tower
    }
    return null
  }

  /** True when the chassis centre is inside its own ALLIANCE ZONE by a bumper (§7 G407). */
  private inZone(x: number): boolean {
    const limit = ZONES.allianceLineM + this.bumperMarginM
    return this.robot.team === 'red' ? x <= -limit : x >= limit
  }

  /**
   * Nearest FUEL this robot may legally go for. In AUTO a robot must not plan
   * to cross the CENTER LINE (manual G403), so anything on the far side is
   * ignored for the whole 20 s period; in TELEOP the whole NEUTRAL ZONE is fair
   * game, which is where the shared FUEL supply ends up.
   */
  private reachablePiece(world: AiWorld, pose: RobotPose): { x: number; z: number } | null {
    const piece = world.fuel.nearestPiece(pose.x, pose.z, this.tuning.searchRadiusM)
    if (!piece || this.isBlacklisted(piece.x, piece.z)) return null
    if (this.auto && world.match.phase === 'auto') {
      const ownHalf = this.robot.team === 'red' ? piece.x <= 0 : piece.x >= 0
      if (!ownHalf) return null
    }
    return piece
  }

  /**
   * Where this robot should stand to score: on the HUB's alliance-zone side,
   * far enough out that its bumpers are inside the zone (G407) and close enough
   * that its own launcher still reaches the opening.
   */
  private shootingSpot(): { x: number; z: number } {
    const outward = this.hubX < 0 ? -1 : 1
    // Keep the spot inside the zone by a bumper and inside the arena by the
    // same amount. It always sits on the wall side of the HUB, so the robot
    // shoots back toward its own HUB from its own side of the field.
    const zoneMin = ZONES.allianceLineM + this.bumperMarginM - Math.abs(this.hubX)
    const zoneMax = PLAY_SURFACE.halfLengthM - this.bumperMarginM - Math.abs(this.hubX)
    const distance = clamp(
      this.spotDistanceM,
      Math.min(zoneMin, zoneMax),
      Math.max(zoneMin, zoneMax),
    )
    const z = this.hubZ + this.spotZOffsetM
    return { x: this.hubX + outward * distance, z }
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
      const aimError = wrapAngle(Math.atan2(hubDx, hubDz) - pose.yaw)
      // A legal shot needs a distance inside this robot's band AND the robot
      // inside its own ALLIANCE ZONE (G407). Shooting from the NEUTRAL ZONE or
      // from the opponent's half is a MAJOR FOUL, so it is never attempted.
      const legal = this.inZone(pose.x)
      const inWindow =
        legal && hubDistance >= this.legalShotMinM && hubDistance <= this.legalShotMaxM

      // Autonomous preloads are worth more than a perfect firing-spot approach:
      // if the routine already sits inside its own band, it stops where it is and
      // turns onto the HUB instead of driving to the nominal spot (and, for a
      // dumper, instead of reversing out of range of its own opening).
      if (this.auto && inWindow) {
        this.setCommand({
          forward: 0,
          strafe: 0,
          omega: clamp(aimError * 2.2 * this.tuning.turnScale, -1, 1),
        })
        this.targetDistance = 0
        if (this.robot.heldFuel === 0) {
          this.autoPreloadSpent = true
          this.enterState('idle')
          this.decisionTimer = 0
        }
        return
      }

      // Firing spot: out in our own ALLIANCE ZONE, at the shooting distance.
      const spot = this.shootingSpot()
      const spotDistance = Math.hypot(spot.x - pose.x, spot.z - pose.z)

      // The launcher is locked outside the band, so drive back into it first.
      if (!inWindow || spotDistance > 2.2) {
        this.moveTo(spot.x, spot.z, pose, this.hubX, this.hubZ)
      } else {
        this.setCommand({
          forward: 0,
          strafe: 0,
          omega: clamp(aimError * 2.2 * this.tuning.turnScale, -1, 1),
        })
        this.targetDistance = 0
      }
      if (this.robot.heldFuel === 0) {
        this.autoPreloadSpent = true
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

    // Local avoidance: skirt the HUBs and TOWERs instead of pushing straight
    // back from them. A purely radial push cancels the forward intent when the
    // target is on the far side of a HUB — which is exactly the case for a robot
    // driving from the NEUTRAL ZONE into its own ALLIANCE ZONE — so the robot
    // would stall nose-on to the HUB and never reach a legal firing spot. Most of
    // the push is tangential (around the obstacle) with a smaller radial nudge.
    for (const obstacle of this.obstacles) {
      const ox = pose.x - obstacle.x
      const oz = pose.z - obstacle.z
      const obstacleDistance = Math.hypot(ox, oz)
      if (obstacleDistance < obstacle.radius && obstacleDistance > 0.001) {
        const push = (obstacle.radius - obstacleDistance) / obstacle.radius
        const nx = ox / obstacleDistance
        const nz = oz / obstacleDistance
        const tx = -nz
        const tz = nx
        // Go around whichever side of the obstacle the current heading favours.
        const side = Math.sign(dirX * tx + dirZ * tz) || 1
        dirX += tx * side * push * 1.6 + nx * push * 0.45
        dirZ += tz * side * push * 1.6 + nz * push * 0.45
      }
    }

    // G420: the opponent's TOWER is a no-go area while they are climbing it.
    const guard = this.protectedTower
    if (guard) {
      const ox = pose.x - guard.x
      const oz = pose.z - guard.z
      const guardDistance = Math.hypot(ox, oz)
      if (guardDistance < GUARD_RADIUS_M && guardDistance > 0.001) {
        const push = (GUARD_RADIUS_M - guardDistance) / GUARD_RADIUS_M
        dirX += (ox / guardDistance) * push * 2.5
        dirZ += (oz / guardDistance) * push * 2.5
      }
    }

    // Keep a little distance from other robots, and never become the robot that
    // pins one. G418: keeping an opponent from moving for more than 3 s is a
    // MINOR FOUL, then a MAJOR every further 3 s, so a bot closing on a nearly
    // stationary opponent steers away instead of leaning on it.
    let pinPush = 0
    let pinAwayX = 0
    let pinAwayZ = 0
    for (const other of this.robots) {
      if (other === this.robot) continue
      const otherPose = other.getPose()
      const ox = pose.x - otherPose.x
      const oz = pose.z - otherPose.z
      const otherDistance = Math.hypot(ox, oz)
      if (otherDistance <= 0.001 || otherDistance >= 1.4) continue
      const push = (1.4 - otherDistance) / 1.4
      dirX += (ox / otherDistance) * push * 1.4
      dirZ += (oz / otherDistance) * push * 1.4
      const closing = pose.speedMs + 0.1 >= otherPose.speedMs
      if (this.state !== 'climb' && closing && otherDistance < PIN_RADIUS_M) {
        const pin = (PIN_RADIUS_M - otherDistance) / PIN_RADIUS_M
        if (pin > pinPush) {
          pinPush = pin
          pinAwayX = ox / otherDistance
          pinAwayZ = oz / otherDistance
        }
      }
    }

    // Back straight off rather than steering around: a detour keeps contact.
    // The retreat is deliberately sticky. A single-frame push just oscillates
    // nose-to-nose with the opponent, which is exactly the 3-second pin G418
    // forbids, so once the bot is inside pinning range it gives the opponent a
    // clear 0.8 s of space before resuming its target.
    if (pinPush > 0.25) {
      this.pinBackoffUntil = Math.max(this.pinBackoffUntil, this.clock + 0.8)
      this.pinAwayX = pinAwayX
      this.pinAwayZ = pinAwayZ
    }
    const backingOff =
      this.clock < this.pinBackoffUntil && (this.pinAwayX !== 0 || this.pinAwayZ !== 0)
    if (backingOff) {
      dirX = this.pinAwayX
      dirZ = this.pinAwayZ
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
    // Ease off while an opponent is within pinning range, so contact separates
    // on its own instead of needing a referee call.
    speed *= 1 - 0.6 * pinPush
    if (backingOff) speed *= 0.9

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
    // The launcher only fires inside this robot's own drag-corrected band; the
    // window keeps a margin so a cold wheel never gets a locked trigger.
    const aligned =
      error < this.tuning.aimToleranceRad &&
      distance >= this.legalShotMinM &&
      distance <= this.legalShotMaxM &&
      this.inZone(pose.x)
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
    if (!this.moving || this.state === 'climb' || this.targetDistance < 0.45) {
      this.blockedTime = 0
      return
    }
    if (pose.speedMs < 0.15) this.blockedTime += dt
    else this.blockedTime = Math.max(0, this.blockedTime - dt * 2)

    if (this.blockedTime > 1.1) {
      // Remember the piece that could not be reached (one tucked behind a
      // DEPOT or inside an OUTPOST) so the bot does not drive back into the
      // same wall for the rest of the match.
      this.blacklist.push({ x: this.targetX, z: this.targetZ, until: this.clock + 6 })
      if (this.blacklist.length > 8) this.blacklist.shift()
      this.state = 'recover'
      this.recoverRemaining = this.tuning.recoverTimeS
      this.blockedTime = 0
    }
  }

  private isBlacklisted(x: number, z: number): boolean {
    for (const spot of this.blacklist) {
      if (Math.hypot(spot.x - x, spot.z - z) < 0.6) return true
    }
    return false
  }
}
