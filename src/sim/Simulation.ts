import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { REBUILT } from '../game/rebuilt'
import { MatchController } from '../game/match'
import type { FoulId } from '../game/penalties'
import { inAllianceZone } from '../game/fieldSpec'
import type { FieldElement, GameDefinition } from '../game/types'
import { getRobotSpec, DEFAULT_ROBOT_ID, AI_ROBOT_SPEC } from '../robots/specs'
import { formatClock, formatHeading } from '../lib/format'
import { CAMERA, FIELD, PHYSICS } from './config'
import { openingRise, shootingBand } from './ballistics'
import { buildField, type FieldBuild } from './field'
import { createScene, type QualityLevel, type SceneBundle } from './scene'
import { InputController } from './input'
import { Robot } from './robot'
import { FuelManager } from './fuel'
import { AiController, AI_TUNING, type AiDifficulty, type AiWorld } from './ai'
import { loadStats, recordMatch } from '../lib/stats'
import { MatchAudio } from '../lib/audio'
import {
  hubLightState,
  rankingPointStatus,
  scoreBreakdown,
  shiftIndex,
  shiftSchedule,
  timelineFor,
  timelineProgress,
  type HubLightState,
} from './presentation'
import {
  MODE_INFO,
  type CameraMode,
  type GameMode,
  type MatchPhase,
  type MatchStatsView,
  type SimCallbacks,
  type Snapshot,
  type TeamId,
} from './types'

interface AiUnit {
  robot: Robot
  brain: AiController
}

/** One stacked match notification, newest last once it reaches the HUD. */
interface ToastEntry {
  id: number
  text: string
  tone: 'info' | 'good' | 'warn'
  until: number
}

export interface SimulationOptions {
  robotId?: string
  mode?: GameMode
  difficulty?: AiDifficulty
}

const START_MESSAGE: Record<GameMode, string> = {
  practice: 'PRACTICE — free run. Press F to launch FUEL into your HUB.',
  challenge: 'CHALLENGE — score 100 points before the buzzer.',
  match: 'AUTO RUN — the routine is driving. Driver control at TRANSITION.',
}

let rapierReady: Promise<void> | null = null
async function ensureRapier(): Promise<void> {
  if (!rapierReady) rapierReady = RAPIER.init()
  await rapierReady
}

const INITIAL_MESSAGE = 'Press W to drive. Collect FUEL and launch it into your HUB.'

/**
 * Impact speed that turns robot-to-robot contact into a G416 MAJOR FOUL. It is
 * roughly three quarters of a robot's top speed: a deliberate hit, not a nudge
 * while jockeying for a FUEL piece.
 */
const RAM_SPEED_MS = 3.4

export class Simulation {
  private readonly sceneBundle: SceneBundle
  private readonly world: RAPIER.World
  private readonly field: FieldBuild
  private readonly input = new InputController()
  private readonly robots: Robot[]
  private readonly player: Robot
  private readonly match: MatchController
  private readonly fuel: FuelManager
  private readonly callbacks: SimCallbacks
  private readonly game: GameDefinition
  private readonly aiUnits: AiUnit[]
  private readonly aiWorld: AiWorld
  /** Scripted autonomous routine that drives the player robot during AUTO. */
  private readonly playerAuto: AiController
  private readonly towers = new Map<string, FieldElement>()
  private readonly mode: GameMode
  private readonly audio = new MatchAudio()
  private stats: MatchStatsView
  private recorded = false
  private difficulty: AiDifficulty = 'normal'
  private cameraMode: CameraMode = 'chase'
  private static readonly CAMERA_MODES: CameraMode[] = ['chase', 'strategic', 'onboard', 'driver']
  private static readonly CAMERA_LABELS: Record<CameraMode, string> = {
    chase: 'Third-person driving camera',
    strategic: 'Strategic top-down camera',
    onboard: 'Onboard camera',
    driver: 'Driver station camera',
  }

  private status: Snapshot['status'] = 'ready'
  private introRemaining = 0
  private elapsed = 0
  private raf = 0
  private lastTimeMs = 0
  private accumulator = 0
  private snapshotAccumulator = 0
  private cameraInitialized = false
  private disposed = false
  private fps = 60
  private fpsAccumulator = 0
  private fpsFrames = 0
  private lastPhase: MatchPhase = 'none'
  private readonly lastHubLight: Record<TeamId, HubLightState> = { red: 'off', blue: 'off' }
  private message: { text: string; tone: Snapshot['messageTone']; until: number } = {
    text: INITIAL_MESSAGE,
    tone: 'info',
    until: 0,
  }
  private fireWarnUntil = 0
  private controlsOpen = false
  private readonly toasts: ToastEntry[] = []
  private toastSeq = 0
  /**
   * Referee bookkeeping. The manual's rules are called here, from the physical
   * state of the robots, not from the AI's good intentions.
   */
  private autoCrossed = false
  private autoContactCooldown = 0
  private pinTime = 0
  private pinTier = 0
  private pinTeam: TeamId | null = null
  private readonly towerContactCooldown: Record<TeamId, number> = { red: 0, blue: 0 }
  private readonly launchFoulCooldown: Record<TeamId, number> = { red: 0, blue: 0 }
  private readonly ejections: Record<TeamId, number> = { red: 0, blue: 0 }
  /** G416 ramming: per-alliance call cooldown, and the last contact edge. */
  private readonly ramCooldown: Record<TeamId, number> = { red: 0, blue: 0 }
  private wasTouching = false
  /** Adaptive graphics: rolling frame-rate evidence plus a settle delay. */
  private qualityLevel: QualityLevel = 0
  private qualityHold = 0
  private lowFpsTime = 0
  private highFpsTime = 0
  /** Decaying camera kick after a score; never applied on the still cameras. */
  private cameraShake = 0
  private readonly reduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private readonly lookAt = new THREE.Vector3()
  private readonly desiredCamera = new THREE.Vector3()
  private readonly desiredLookAt = new THREE.Vector3()

  private constructor(
    sceneBundle: SceneBundle,
    world: RAPIER.World,
    field: FieldBuild,
    robots: Robot[],
    aiUnits: AiUnit[],
    match: MatchController,
    fuel: FuelManager,
    game: GameDefinition,
    mode: GameMode,
    difficulty: AiDifficulty,
    callbacks: SimCallbacks,
  ) {
    this.sceneBundle = sceneBundle
    this.world = world
    this.field = field
    this.robots = robots
    this.player = robots[0]!
    this.aiUnits = aiUnits
    this.match = match
    this.fuel = fuel
    this.game = game
    this.mode = mode
    this.difficulty = difficulty
    this.stats = loadStats()
    this.callbacks = callbacks
    this.aiWorld = { game, match, fuel, robots }
    this.playerAuto = new AiController(this.player, game, 'hard', { auto: true })
    for (const element of game.elements) {
      if (element.kind === 'tower' && element.team !== 'neutral') {
        this.towers.set(element.team, element)
      }
    }
  }

  static async create(
    canvas: HTMLCanvasElement,
    callbacks: SimCallbacks,
    options: SimulationOptions = {},
  ): Promise<Simulation> {
    await ensureRapier()
    const sceneBundle = createScene(canvas)
    const world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 })
    world.timestep = PHYSICS.fixedStepS
    const game = REBUILT
    const rise = openingRise(game.hub.openingHeightM)
    const spec = getRobotSpec(options.robotId ?? DEFAULT_ROBOT_ID)
    const field = buildField(world, sceneBundle.scene, game, {
      shootingBands: {
        red: shootingBand(spec.shooterExitSpeedMs, rise, spec.muzzleOffsetM),
        blue: shootingBand(
          AI_ROBOT_SPEC.shooterExitSpeedMs,
          rise,
          AI_ROBOT_SPEC.muzzleOffsetM,
        ),
      },
    })
    const mode = options.mode ?? 'match'
    const difficulty = options.difficulty ?? 'normal'
    const player = new Robot(world, sceneBundle.scene, spec, 'red', game.starts.red)
    const hasOpponent = MODE_INFO[mode].needsOpponent
    const aiRobot = hasOpponent
      ? new Robot(world, sceneBundle.scene, AI_ROBOT_SPEC, 'blue', game.starts.blue)
      : null
    const aiUnits: AiUnit[] = aiRobot
      ? [{ robot: aiRobot, brain: new AiController(aiRobot, game, difficulty, { auto: true }) }]
      : []
    const robots = aiRobot ? [player, aiRobot] : [player]
    const match = new MatchController(game, hasOpponent)

    let simulation: Simulation | null = null
    // A dumper volley scores several pieces in one frame; keep one toast per beat.
    let scoreNoticeAt = 0
    const fuel = new FuelManager(world, sceneBundle.scene, game, {
      onScore: (team) => {
        const points = match.scoreFuel(team)
        if (points > 0) {
          field.pulseHub(team)
          // Only shake the camera for the player's own scores: the opponent's
          // HUB pulsing is feedback enough, and shaking on their points reads as
          // a bug on the chase camera.
          if (team === match.playerTeam) simulation?.pulseCamera(0.55)
          const now = performance.now()
          if (now > scoreNoticeAt) {
            scoreNoticeAt = now + 450
            simulation?.audio.play('score')
            simulation?.notify(
              `FUEL SCORED +${points} — ${team.toUpperCase()} ALLIANCE`,
              'good',
              2,
            )
          }
        }
        return points
      },
      onInactive: (team) => {
        simulation?.notify(
          `${team.toUpperCase()} HUB INACTIVE — FUEL NOT COUNTED`,
          'warn',
          2.4,
        )
      },
      onCollect: (team) => {
        if (team === player.team) simulation?.audio.play('collect')
      },
      // G405: a launched FUEL that leaves the arena is a foul on the alliance
      // that put it there, whether the driver meant it or not.
      onOutOfField: (team) => simulation?.noteEjection(team),
    })

    simulation = new Simulation(
      sceneBundle,
      world,
      field,
      robots,
      aiUnits,
      match,
      fuel,
      game,
      mode,
      difficulty,
      callbacks,
    )
    simulation.attach(canvas)
    simulation.emit()
    callbacks.onReady()
    return simulation
  }

  private resizeObserver: ResizeObserver | null = null

  private attach(canvas: HTMLCanvasElement): void {
    this.input.attach()
    window.addEventListener('blur', this.onWindowBlur)
    const resizeObserver = new ResizeObserver(() => {
      const parent = canvas.parentElement
      if (!parent) return
      this.sceneBundle.resize(parent.clientWidth, parent.clientHeight)
    })
    resizeObserver.observe(canvas)
    this.resizeObserver = resizeObserver
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    this.lastTimeMs = performance.now()
    this.raf = requestAnimationFrame(this.frame)
    this.updateCamera(1, true)

    // Development-only handle used by the browser smoke tests.
    if (import.meta.env.DEV) {
      ;(window as unknown as { __FRC_SIM__?: Simulation }).__FRC_SIM__ = this
    }
  }

  private readonly onVisibilityChange = () => {
    if (document.hidden && this.status === 'running') this.pause()
  }

  /** Losing window focus mid-match pauses instead of driving the robot blind. */
  private readonly onWindowBlur = () => {
    if (this.status === 'running') this.pause()
  }

  private readonly frame = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.frame)

    const rawDelta = (now - this.lastTimeMs) / 1000
    this.lastTimeMs = now
    // A tab switch, a breakpoint or a shader compile shows up as a huge delta.
    // Cap it at three fixed steps: a 0.4 s leap would teleport the robot through
    // a wall, and chasing the backlog only deepens the hitch.
    const delta = Math.min(0.05, Math.max(0, rawDelta))
    this.elapsed += delta
    this.handleActions()

    if (this.status === 'running') {
      this.accumulator += delta
      let steps = 0
      while (this.accumulator >= PHYSICS.fixedStepS && steps < PHYSICS.maxSubSteps) {
        this.stepFixed(PHYSICS.fixedStepS)
        this.accumulator -= PHYSICS.fixedStepS
        steps += 1
      }
      // Never bank more than a few steps of debt. This is what turns one slow
      // frame into a permanent spiral of slower frames.
      if (this.accumulator > PHYSICS.fixedStepS * 3) {
        this.accumulator = PHYSICS.fixedStepS * 3
      }
    }

    // Hood pitch follows the solved shot so the mechanism matches the physics.
    for (const robot of this.robots) {
      const shot = this.fuel.shotStatus(robot)
      robot.shooterAngleRad = (shot.angleDeg * Math.PI) / 180
      robot.syncMesh(delta)
    }
    this.field.update(delta, this.elapsed)
    this.updateCamera(delta)
    this.sceneBundle.renderer.render(this.sceneBundle.scene, this.sceneBundle.camera)

    this.fpsAccumulator += delta
    this.fpsFrames += 1
    if (this.fpsAccumulator >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccumulator)
      this.fpsAccumulator = 0
      this.fpsFrames = 0
    }
    this.adaptQuality(delta)

    this.snapshotAccumulator += delta
    if (this.snapshotAccumulator >= 0.1) {
      this.snapshotAccumulator = 0
      this.emit()
    }
  }

  private stepFixed(dt: number): void {
    // Pre-match countdown: robots are parked and the clock waits for the start.
    if (this.introRemaining > 0) {
      const before = this.introRemaining
      this.introRemaining = Math.max(0, this.introRemaining - dt)
      for (const robot of this.robots) {
        robot.setCommand({ forward: 0, strafe: 0, omega: 0 })
        robot.step(dt)
      }
      this.world.step()
      this.fuel.update(dt, [])
      const beepBefore = Math.ceil(before)
      const beepAfter = Math.ceil(this.introRemaining)
      if (beepAfter < beepBefore && beepAfter > 0) this.audio.play('countdown')
      if (this.introRemaining <= 0) {
        this.match.start()
        this.lastPhase = 'auto'
        this.audio.play('autoStart')
        this.syncHubLights(true)
        this.notify(START_MESSAGE[this.mode], this.mode === 'match' ? 'good' : 'info', 3)
      }
      return
    }

    // Post-buzzer assessment window (§6.5): the robots are done driving, but
    // FUEL still in the air is assessed for three seconds before scores finalize.
    if (this.match.phase === 'review') {
      for (const robot of this.robots) {
        robot.setCommand({ forward: 0, strafe: 0, omega: 0 })
        robot.step(dt)
      }
      this.world.step()
      this.fuel.update(dt, this.robots)
      this.match.update(dt)
      this.handlePhaseChange()
      this.syncHubLights()
      this.concludeMatch()
      return
    }

    // AUTO is a real autonomous period: a scripted routine drives the player's
    // robot and the driver controls are locked, as the rules require.
    const autoDriving = this.match.phase === 'auto'
    if (autoDriving) {
      this.playerAuto.update(dt, this.aiWorld)
      this.player.updateMechanism(dt, this.playerAuto.wantsSpin())
      if (this.playerAuto.wantsLaunch()) {
        this.fuel.tryLaunch(this.player)
        this.playerAuto.clearLaunch()
      }
    } else {
      // Flywheels spin up while the trigger is held, so a shot needs a warm wheel.
      this.player.updateMechanism(dt, this.input.isDown('KeyF'))
      if (this.input.isDown('KeyF')) {
        // G407: a HUB shot has to come from inside the ALLIANCE ZONE, counted to
        // the bumpers rather than the chassis centre, so half a robot of overhang
        // past the tape is still legal. The piece still leaves the robot (a real
        // one can always fire), and the referee calls the MAJOR FOUL the moment
        // it does.
        const legal = inAllianceZone(
          this.player.team,
          this.player.getPose().x,
          this.player.spec.lengthM / 2,
        )
        if (this.fuel.tryLaunch(this.player)) {
          if (!legal) this.challengeLaunch(this.player.team)
        } else {
          this.reportFireLock()
        }
      }
    }

    for (const unit of this.aiUnits) {
      unit.brain.update(dt, this.aiWorld)
      unit.robot.updateMechanism(dt, unit.brain.wantsSpin())
      if (unit.brain.wantsLaunch()) {
        // The AI never gives away 15 points: the launch is not issued at all
        // until its bumpers are inside its own ALLIANCE ZONE (G407). This is the
        // hard gate — the brain's own discipline is only the first check.
        if (
          inAllianceZone(
            unit.robot.team,
            unit.robot.getPose().x,
            unit.robot.spec.lengthM / 2,
          )
        ) {
          this.fuel.tryLaunch(unit.robot)
        }
        unit.brain.clearLaunch()
      }
    }

    for (const robot of this.robots) {
      // While the auto routine drives, the input controller does not.
      if (robot === this.player && !autoDriving) robot.setCommand(this.input.command())
      robot.step(dt)
    }

    this.world.step()
    this.fuel.update(dt, this.robots)
    this.monitorRules(dt)
    this.updateClimb(dt)
    this.match.update(dt)
    this.handlePhaseChange()
    this.syncHubLights()
    this.concludeMatch()
  }

  private syncHubLights(force = false): void {
    for (const team of ['red', 'blue'] as const) {
      const state = hubLightState(
        this.match.phase,
        this.match.timeRemaining,
        team,
        this.match.activeHub[team],
        this.match.autoWinnerTeam,
      )
      if (!force && state === this.lastHubLight[team]) continue
      const previous = this.lastHubLight[team]
      this.lastHubLight[team] = state
      this.field.setHubState(team, state)
      if (state === 'warning' && previous !== 'warning') {
        this.notify(`${team.toUpperCase()} HUB DEACTIVATES IN 3 SECONDS`, 'warn', 2.6)
      } else if (state === 'chase' && previous !== 'chase') {
        this.notify(`${team.toUpperCase()} HUB WILL GO INACTIVE IN SHIFT 1`, 'warn', 3)
      }
    }
  }

  private handlePhaseChange(): void {
    if (this.match.phase === this.lastPhase) return
    this.lastPhase = this.match.phase
    const hub = this.match.activeHub
    switch (this.match.phase) {
      case 'transition':
        this.audio.play('autoEnd')
        this.notify(
          'AUTO COMPLETE — DRIVER CONTROL. BOTH HUBS ACTIVE.',
          'info',
          3,
        )
        break
      case 'shift1':
      case 'shift2':
      case 'shift3':
      case 'shift4': {
        const active = hub.red ? 'RED' : 'BLUE'
        const dark = hub.red ? 'BLUE' : 'RED'
        this.audio.play('shift')
        this.notify(
          `${this.match.phaseLabel()} — ${active} HUB ACTIVE, ${dark} DARK`,
          'info',
          2.6,
        )
        break
      }
      case 'endgame':
        this.audio.play('whistle')
        this.notify(
          'END GAME — BOTH HUBS ACTIVE. HOLD IN YOUR TOWER ZONE TO CLIMB.',
          'warn',
          4,
        )
        break
      case 'review':
        this.audio.play('buzzer')
        this.notify('MATCH UNDER REVIEW — SCORES FINAL IN 3 SECONDS', 'warn', 3)
        break
      default:
        break
    }
  }

  private updateClimb(dt: number): void {
    const hold = this.game.tower.climbHoldS
    for (const robot of this.robots) {
      const tower = this.towers.get(robot.team)
      if (!tower || !this.match.canClimb(robot.team)) {
        robot.climbProgress = Math.max(0, robot.climbProgress - dt * 2)
        continue
      }
      const pose = robot.getPose()
      const towardField = tower.x < 0 ? 1 : -1
      const zoneCenterX = tower.x + towardField * (this.game.tower.zoneDepthM / 2 + 0.3)
      const insideX = Math.abs(pose.x - zoneCenterX) < this.game.tower.zoneDepthM / 2 + 0.35
      const insideZ = Math.abs(pose.z - tower.z) < 0.85
      if (insideX && insideZ && pose.speedMs < 0.45) {
        robot.climbProgress = Math.min(hold, robot.climbProgress + dt)
      } else {
        robot.climbProgress = Math.max(0, robot.climbProgress - dt * 2)
      }

      if (robot.climbProgress >= hold - 1e-6) {
        const points = this.match.awardClimb(robot.team)
        robot.climbProgress = 0
        if (points > 0) {
          this.field.pulseHub(robot.team)
          this.audio.play('climb')
          this.notify(
            `${robot.team.toUpperCase()} TOWER CLIMB +${points}`,
            'good',
            3,
          )
        }
      }
    }
  }

  /**
   * Decrement the referee cooldowns, then run every rule that applies to the
   * current match phase. Order matters: the AUTO crossing check has to see the
   * phase before the clock advances past it.
   */
  private monitorRules(dt: number): void {
    for (const team of ['red', 'blue'] as const) {
      this.launchFoulCooldown[team] = Math.max(0, this.launchFoulCooldown[team] - dt)
      this.towerContactCooldown[team] = Math.max(0, this.towerContactCooldown[team] - dt)
      this.ramCooldown[team] = Math.max(0, this.ramCooldown[team] - dt)
    }
    this.autoContactCooldown = Math.max(0, this.autoContactCooldown - dt)
    if (!this.match.isStarted || this.match.phase === 'complete') return
    if (this.match.phase === 'auto') this.watchAutoCrossing()
    if (this.match.phase !== 'auto') {
      this.watchPinning(dt)
      this.watchRamming()
    }
    this.watchTowerProtection()
  }

  /**
   * G416: this is not combat robotics. Contact only happens in this sim when a
   * robot drives into another, so a fresh impact above RAM_SPEED_MS is called as
   * a MAJOR FOUL plus a YELLOW CARD — the rule's penalty for damaging contact.
   * There is no damage model, so speed at the moment of contact stands in for it.
   */
  private watchRamming(): void {
    const opponent = this.aiUnits[0]?.robot
    if (!opponent) {
      this.wasTouching = false
      return
    }
    const touching = this.touching(this.player, opponent)
    const wasTouching = this.wasTouching
    this.wasTouching = touching
    if (!touching || wasTouching) return
    const mine = this.player.getPose()
    const theirs = opponent.getPose()
    // G420 owns contact with a TOWER-protected robot in the last 30 s; calling
    // both would double the penalty for one impact.
    if (
      this.match.phase === 'endgame' &&
      this.match.timeRemaining <= 30 &&
      (this.inTowerZone(this.player) || this.inTowerZone(opponent))
    ) {
      return
    }
    const rammer = mine.speedMs >= theirs.speedMs ? this.player : opponent
    const impact = Math.max(mine.speedMs, theirs.speedMs)
    if (impact < RAM_SPEED_MS) return
    if (this.ramCooldown[rammer.team] > 0) return
    this.ramCooldown[rammer.team] = 3
    this.callFoul(rammer.team, 'G416')
  }

  /**
   * G403: in AUTO a robot may not *completely* cross the CENTER LINE. The rule
   * is about the bumpers, so the chassis centre plus half a bumper has to be
   * past x = 0 before it is a foul, and each contact while across is another
   * MAJOR FOUL.
   */
  private watchAutoCrossing(): void {
    const pose = this.player.getPose()
    const halfLength = this.player.spec.lengthM / 2
    const crossed = this.player.team === 'red' ? pose.x - halfLength > 0 : pose.x + halfLength < 0
    if (!crossed) {
      this.autoCrossed = false
      return
    }
    if (!this.autoCrossed) {
      this.autoCrossed = true
      this.callFoul(this.player.team, 'G403')
    }
    if (this.autoContactCooldown > 0) return
    for (const unit of this.aiUnits) {
      if (!this.touching(this.player, unit.robot)) continue
      this.autoContactCooldown = 1
      this.callFoul(this.player.team, 'G403-CONTACT')
      return
    }
  }

  /**
   * G418: pinning an opponent for more than 3 seconds is a MINOR FOUL, and every
   * further 3 seconds is a MAJOR FOUL. A pin here is contact while the pinned
   * robot is not moving and the aggressor is still driving into it.
   */
  private watchPinning(dt: number): void {
    const opponent = this.aiUnits[0]?.robot
    if (!opponent) return
    const mine = this.player.getPose()
    const theirs = opponent.getPose()
    const separation = Math.hypot(mine.x - theirs.x, mine.z - theirs.z)
    // Bumper contact, with a small tolerance: a pin needs actual contact, not
    // two robots driving near each other.
    const reach = (this.player.spec.lengthM + opponent.spec.lengthM) / 2 + 0.15
    if (separation > reach + 0.1) {
      this.pinTime = 0
      this.pinTier = 0
      this.pinTeam = null
      return
    }
    let aggressor: TeamId | null = null
    if (mine.speedMs >= 0.15 && theirs.speedMs < 0.25) aggressor = this.player.team
    else if (theirs.speedMs >= 0.15 && mine.speedMs < 0.25) aggressor = opponent.team
    if (!aggressor) {
      this.pinTime = 0
      this.pinTier = 0
      this.pinTeam = null
      return
    }
    const pinned = aggressor === this.player.team ? opponent : this.player
    // G420 governs a robot on its TOWER in the last 30 s, not G418.
    if (
      this.match.phase === 'endgame' &&
      this.match.timeRemaining <= 30 &&
      this.inTowerZone(pinned)
    ) {
      this.pinTime = 0
      this.pinTier = 0
      this.pinTeam = null
      return
    }
    if (aggressor !== this.pinTeam) {
      this.pinTime = 0
      this.pinTier = 0
      this.pinTeam = aggressor
    }
    this.pinTime += dt
    while (this.pinTime >= 3 * (this.pinTier + 1) && this.pinTier < 4) {
      this.callFoul(aggressor, this.pinTier === 0 ? 'G418' : 'G418-TIMED')
      this.pinTier += 1
    }
  }

  /**
   * G420: in the final 30 seconds nobody may contact an opponent robot that is
   * on its TOWER, regardless of who initiated. No off-ground detection is
   * modelled, so the LEVEL 3 award in the rule is not granted.
   */
  private watchTowerProtection(): void {
    if (this.match.phase !== 'endgame' || this.match.timeRemaining > 30) return
    for (const unit of this.aiUnits) {
      for (const [attacker, defender] of [
        [this.player, unit.robot],
        [unit.robot, this.player],
      ] as Array<[Robot, Robot]>) {
        if (!this.inTowerZone(defender)) continue
        if (!this.touching(attacker, defender)) continue
        if (this.towerContactCooldown[attacker.team] > 0) continue
        this.towerContactCooldown[attacker.team] = 2
        this.callFoul(attacker.team, 'G420')
      }
    }
  }

  /** Same tower-docking footprint `updateClimb` uses. */
  private inTowerZone(robot: Robot): boolean {
    const tower = this.towers.get(robot.team)
    if (!tower) return false
    const pose = robot.getPose()
    const towardField = tower.x < 0 ? 1 : -1
    const zoneCenterX = tower.x + towardField * (this.game.tower.zoneDepthM / 2 + 0.3)
    const insideX = Math.abs(pose.x - zoneCenterX) < this.game.tower.zoneDepthM / 2 + 0.35
    const insideZ = Math.abs(pose.z - tower.z) < 0.85
    return insideX && insideZ
  }

  /** Bumper-to-bumper contact, approximated by the two chassis footprints. */
  private touching(a: Robot, b: Robot): boolean {
    const first = a.getPose()
    const second = b.getPose()
    const separation = Math.hypot(first.x - second.x, first.z - second.z)
    return separation <= (a.spec.lengthM + b.spec.lengthM) / 2 + 0.1
  }

  /** Call a foul and announce it with the manual's wording. */
  private callFoul(team: TeamId, id: FoulId): void {
    const foul = this.match.commitFoul(team, id)
    this.notify(
      `${foul.severity === 'major' ? 'MAJOR' : 'MINOR'} FOUL (${foul.id}) — ${foul.title}`,
      'warn',
      3,
    )
  }

  /** One G407 call per volley, however many frames the trigger is held. */
  private challengeLaunch(team: TeamId): void {
    if (this.launchFoulCooldown[team] > 0) return
    this.launchFoulCooldown[team] = 0.5
    this.callFoul(team, 'G407')
  }

  /** G405: FUEL out of the field, escalating on repeat. */
  private noteEjection(team: TeamId): void {
    if (this.status !== 'running' || this.match.phase === 'complete') return
    this.ejections[team] += 1
    this.callFoul(team, this.ejections[team] > 1 ? 'G405-REPEAT' : 'G405')
  }

  /** Finalize once the review window closes. */
  private concludeMatch(): void {
    if (!this.match.complete || this.status !== 'running') return
    this.status = 'finished'
    for (const robot of this.robots) {
      robot.setCommand({ forward: 0, strafe: 0, omega: 0 })
    }
    this.recordResult()
  }

  private resetLaws(): void {
    this.autoCrossed = false
    this.autoContactCooldown = 0
    this.pinTime = 0
    this.pinTier = 0
    this.pinTeam = null
    for (const team of ['red', 'blue'] as const) {
      this.towerContactCooldown[team] = 0
      this.launchFoulCooldown[team] = 0
      this.ramCooldown[team] = 0
      this.ejections[team] = 0
    }
    this.wasTouching = false
  }

  private handleActions(): void {
    if (this.input.consume('KeyH')) this.toggleControls()
    if (this.input.consume('Escape')) {
      // Esc closes the controls sheet first, so it can never trap the player, and
      // otherwise keeps its pause/resume job.
      if (this.controlsOpen) this.toggleControls(false)
      else if (this.status === 'running') this.pause()
      else if (this.status === 'paused') this.resume()
    }
    // A reset mid-AUTO would be a free redo of the routine, so it waits.
    if (
      this.input.consume('KeyR') &&
      this.match.phase !== 'auto' &&
      this.match.phase !== 'review'
    ) {
      this.resetRobot()
    }
    if (this.input.consume('Space')) this.toggleEstop()
    if (this.input.consume('KeyG')) {
      this.gridVisible = !this.gridVisible
      this.field.setGridVisible(this.gridVisible)
      this.notify(this.gridVisible ? 'Development grid on' : 'Development grid off')
    }
    if (this.input.consume('KeyC')) this.cycleCamera()
    if (this.input.consume('KeyM')) {
      const muted = this.audio.toggleMuted()
      this.notify(muted ? 'Arena audio muted' : 'Arena audio on', 'info', 1.6)
    }
  }

  private gridVisible = false

  private cycleCamera(): void {
    const modes = Simulation.CAMERA_MODES
    const index = modes.indexOf(this.cameraMode)
    this.cameraMode = modes[(index + 1) % modes.length] ?? 'chase'
    this.cameraShake = 0
    this.updateCamera(1, true)
    this.notify(`${Simulation.CAMERA_LABELS[this.cameraMode]} — C to cycle`, 'info', 2)
  }

  private updateCamera(delta: number, snap = false): void {
    const pose = this.player.getPose()
    const velocity = this.player.body.linvel()
    const camera = this.sceneBundle.camera
    const speed = Math.hypot(velocity.x, velocity.z)
    let smoothing: number = CAMERA.smoothing
    let desiredFov: number = CAMERA.fovDeg + Math.min(CAMERA.speedFovDeg, speed * 0.9)
    let topDown = false
    let strategicUpX = 0

    if (this.cameraMode === 'driver') {
      // Fixed seat behind the red alliance wall: the view a drive coach gets.
      this.desiredCamera.set(-FIELD.lengthM / 2 - 1.35, 1.72, 0)
      this.desiredLookAt.set(pose.x, 0.55, pose.z)
      smoothing = 3.2
      desiredFov = 52
    } else if (this.cameraMode === 'strategic') {
      // Strategic overview: straight down over the field centre, framing the
      // whole carpet at the current aspect ratio. The height is derived from the
      // vertical FOV, so a narrow window pulls back instead of cropping an end.
      const fov = CAMERA.strategicFovDeg
      const aspect = Math.max(0.35, camera.aspect)
      const tanV = Math.tan((fov * Math.PI) / 360)
      const tanH = tanV * aspect
      // Run the long axis across the screen in landscape, and down the screen in
      // portrait, so a narrow window never has to pull back into the fog.
      const portrait = aspect < 1
      const verticalExtent = (portrait ? FIELD.lengthM : FIELD.widthM) / 2
      const horizontalExtent = (portrait ? FIELD.widthM : FIELD.lengthM) / 2
      const margin = CAMERA.strategicMarginM
      const height =
        Math.max((verticalExtent + margin) / tanV, (horizontalExtent + margin) / tanH) * 1.02
      this.desiredCamera.set(0, height, 0.0001)
      this.desiredLookAt.set(0, 0, 0)
      smoothing = 16
      desiredFov = fov
      topDown = true
      strategicUpX = portrait ? 1 : 0
    } else if (this.cameraMode === 'onboard') {
      const forwardX = Math.sin(pose.yaw)
      const forwardZ = Math.cos(pose.yaw)
      this.desiredCamera.set(pose.x + forwardX * 0.16, 1.02, pose.z + forwardZ * 0.16)
      // Look down the field ahead of the bumper and lead with current speed.
      const lead = 5.5 + speed * 0.5
      this.desiredLookAt.set(
        pose.x + forwardX * lead + velocity.x * 0.12,
        0.62,
        pose.z + forwardZ * lead + velocity.z * 0.12,
      )
      smoothing = 9
      desiredFov = 68 + Math.min(6, speed)
    } else {
      // Third-person driving camera: trails the robot, leading it slightly.
      const pullback = Math.min(1.25, speed * CAMERA.speedPullbackM)
      const distance = CAMERA.distanceM + pullback
      this.desiredCamera.set(
        pose.x - Math.sin(pose.yaw) * distance,
        CAMERA.heightM + pullback * 0.35,
        pose.z - Math.cos(pose.yaw) * distance,
      )
      // Lead the robot by a fraction of its velocity so strafing reads clearly.
      this.desiredLookAt.set(
        pose.x + velocity.x * CAMERA.lookAheadS,
        CAMERA.lookAtHeightM,
        pose.z + velocity.z * CAMERA.lookAheadS,
      )
    }

    if (snap || !this.cameraInitialized) {
      camera.position.copy(this.desiredCamera)
      this.lookAt.copy(this.desiredLookAt)
      camera.fov = desiredFov
      camera.updateProjectionMatrix()
      this.cameraInitialized = true
    } else {
      // An exponential lerp is critically damped: it closes on the target without
      // the overshoot a spring adds, so the chase view never wobbles behind the
      // robot on a hard stop.
      const alpha = 1 - Math.exp(-smoothing * delta)
      const jump = camera.position.distanceTo(this.desiredCamera)
      if (jump > 6) {
        // A teleport (reset, match start, camera change) would otherwise sweep
        // the eye across the whole arena, so snap to the new rig instead.
        camera.position.copy(this.desiredCamera)
        this.lookAt.copy(this.desiredLookAt)
      } else {
        camera.position.lerp(this.desiredCamera, alpha)
        this.lookAt.lerp(this.desiredLookAt, alpha)
      }
      const fovAlpha = 1 - Math.exp(-7 * delta)
      const nextFov = camera.fov + (desiredFov - camera.fov) * fovAlpha
      if (Math.abs(nextFov - camera.fov) > 0.005) {
        camera.fov = nextFov
        camera.updateProjectionMatrix()
      }
      // Keep the eye above the carpet even mid-transition, so a low preset can
      // never clip through the deck.
      camera.position.y = Math.max(0.55, camera.position.y)
      // A scored FUEL gives the driving views a short kick; the strategic and
      // driver-station cameras stay perfectly still so the field reads.
      if (
        this.cameraShake > 0 &&
        (this.cameraMode === 'chase' || this.cameraMode === 'onboard')
      ) {
        this.cameraShake = Math.max(0, this.cameraShake - delta * 2.4)
        const amplitude = this.cameraShake * 0.05
        const phase = this.elapsed * 52
        camera.position.x += Math.sin(phase * 1.7) * amplitude
        camera.position.y += Math.cos(phase * 2.3) * amplitude * 0.6
        camera.position.z += Math.sin(phase * 1.1 + 1.7) * amplitude
      }
    }
    // A straight-down view has no useful screen-up axis, so lay the field's long
    // axis across the screen instead of pointing the up vector at the view.
    if (topDown) camera.up.set(strategicUpX, 0, strategicUpX ? 0 : -1)
    else camera.up.set(0, 1, 0)
    camera.lookAt(this.lookAt)
  }

  private recordResult(): void {
    if (this.recorded) return
    this.recorded = true
    const score = this.match.scores.red
    this.stats = recordMatch({
      mode: this.mode,
      score,
      opponentScore: this.match.scores.blue,
      outcome: this.match.outcome,
    })

    if (this.mode === 'match') {
      const penalties = this.match.penalties()
      this.notify(
        `MATCH COMPLETE — RED ${this.match.scores.red} : ${this.match.scores.blue} BLUE · FOULS RED ${penalties.red.minor + penalties.red.major} BLUE ${penalties.blue.minor + penalties.blue.major}`,
        'good',
        4,
      )
      return
    }
    if (this.mode === 'challenge') {
      const target = MODE_INFO.challenge.targetScore ?? 0
      const met = score >= target
      this.notify(
        met
          ? `CHALLENGE COMPLETE — ${score} PTS, TARGET ${target} BEATEN`
          : `TIME UP — ${score} PTS, TARGET ${target} MISSED`,
        met ? 'good' : 'warn',
        4,
      )
      return
    }
    this.notify(`PRACTICE COMPLETE — ${score} POINTS`, 'info', 4)
  }

  start(): void {
    if (this.disposed) return
    this.recorded = false
    this.audio.unlock()
    for (const robot of this.robots) this.fuel.releaseHeld(robot)
    this.fuel.reset()
    for (const robot of this.robots) robot.reset(this.game.starts[robot.team])
    for (const unit of this.aiUnits) unit.brain.reset()
    this.playerAuto.reset()
    this.match.reset()
    this.resetLaws()
    // Match preloads: FUEL staged in the hopper before the clock starts.
    const preload = Math.min(this.game.piece.preload, this.player.spec.fuelCapacity)
    for (const robot of this.robots) {
      this.fuel.preload(robot, Math.min(preload, robot.spec.fuelCapacity))
    }
    this.introRemaining = 3
    this.lastPhase = 'none'
    this.status = 'running'
    this.cameraShake = 0
    this.controlsOpen = false
    this.syncHubLights(true)
    this.updateCamera(1, true)
    this.audio.play('countdown')
    this.notify(`FIELD READY — ${MODE_INFO[this.mode].label}`, 'info', 3)
    this.emit()
  }

  restartMatch(): void {
    this.start()
  }

  returnToMenu(): void {
    for (const robot of this.robots) {
      this.fuel.releaseHeld(robot)
      robot.reset(this.game.starts[robot.team])
    }
    this.fuel.reset()
    for (const unit of this.aiUnits) unit.brain.reset()
    this.playerAuto.reset()
    this.match.reset()
    this.resetLaws()
    this.introRemaining = 0
    this.lastPhase = 'none'
    this.status = 'ready'
    this.syncHubLights(true)
    this.updateCamera(1, true)
    this.emit()
  }

  pause(): void {
    if (this.status !== 'running') return
    this.status = 'paused'
    this.emit()
  }

  resume(): void {
    if (this.status !== 'paused') return
    this.status = 'running'
    this.emit()
  }

  resetRobot(withMessage = true): void {
    if (this.status === 'finished') return
    // AUTO is a single scripted run: re-teleporting the robot would restart it.
    if (this.match.phase === 'auto') return
    this.fuel.releaseHeld(this.player)
    this.player.reset(this.game.starts.red)
    this.updateCamera(1, true)
    if (withMessage) this.notify('Robot reset to the red starting line.')
    this.emit()
  }

  toggleEstop(): void {
    if (this.status !== 'running' && this.status !== 'paused') return
    this.player.estop = !this.player.estop
    if (this.player.estop) {
      this.audio.play('estop')
      this.notify('E-STOP engaged. Press Space to release.', 'warn')
    } else {
      this.notify('E-STOP released.', 'good')
    }
    this.emit()
  }

  setGridVisible(visible: boolean): void {
    this.gridVisible = visible
    this.field.setGridVisible(visible)
  }

  setDifficulty(difficulty: AiDifficulty): void {
    this.difficulty = difficulty
    for (const unit of this.aiUnits) unit.brain.setDifficulty(difficulty)
    this.notify(`AI difficulty: ${AI_TUNING[difficulty].label}`, 'info', 2)
  }

  /**
   * Only an out-of-range shot is refused now: the wheel can be throttled for a
   * close shot and the drum keeps cycling on its own timer, so a held trigger
   * never needs to be tapped again. Warn once every second and a half.
   */
  private reportFireLock(): void {
    const now = performance.now()
    if (now < this.fireWarnUntil) return
    const shot = this.fuel.shotStatus(this.player)
    // Outside the ALLIANCE ZONE the trigger is not locked, it is illegal: the
    // piece still leaves the launcher, the HUB glass turns it away at the rim and
    // the alliance pays 15 points for the launch (G407).
    if (!shot.legalZone) {
      this.fireWarnUntil = now + 1600
      this.notify('OUTSIDE ALLIANCE ZONE — THE HUB GLASS WILL REJECT IT', 'warn', 1.8)
      return
    }
    if (shot.zone !== 'far') return
    this.fireWarnUntil = now + 1600
    this.notify('FIRE LOCKED — MOVE INSIDE YOUR HUB BAND', 'warn', 1.6)
  }

  /**
   * Push a notification. Toasts stack (newest last, at most three) and expire on
   * their own, so a burst of scored volleys and a shift warning can coexist
   * instead of overwriting each other. `message` keeps the latest one for any
   * older consumer.
   */
  private notify(text: string, tone: 'info' | 'good' | 'warn' = 'info', seconds = 2.4): void {
    const until = performance.now() + seconds * 1000
    this.message = { text, tone, until }
    this.toasts.push({ id: (this.toastSeq += 1), text, tone, until })
    while (this.toasts.length > 3) this.toasts.shift()
    this.emit()
  }

  /** Open or close the controls sheet (H, or the pause menu button). */
  toggleControls(open = !this.controlsOpen): void {
    this.controlsOpen = open
    this.emit()
  }

  /**
   * Kick the chase camera after a score. Skipped when the player asked for
   * reduced motion, and never applied to the strategic/driver views.
   */
  private pulseCamera(strength: number): void {
    if (this.reduceMotion) return
    this.cameraShake = Math.min(1, Math.max(this.cameraShake, strength))
  }

  /**
   * Adaptive graphics: hold the frame rate rather than the resolution. Steps down
   * one level after 2.5 s under 50 fps and back up after 6 s over 58 fps, with a
   * short settle window so it cannot oscillate between two levels.
   */
  private adaptQuality(dt: number): void {
    if (this.qualityHold > 0) {
      this.qualityHold = Math.max(0, this.qualityHold - dt)
      return
    }
    if (this.fps < 50) {
      this.lowFpsTime += dt
      this.highFpsTime = 0
    } else if (this.fps > 58) {
      this.highFpsTime += dt
      this.lowFpsTime = 0
    } else {
      this.lowFpsTime = 0
      this.highFpsTime = 0
    }
    if (this.lowFpsTime > 2.5 && this.qualityLevel < 2) {
      this.applyQuality((this.qualityLevel + 1) as QualityLevel)
    } else if (this.highFpsTime > 6 && this.qualityLevel > 0) {
      this.applyQuality((this.qualityLevel - 1) as QualityLevel)
    }
  }

  private applyQuality(level: QualityLevel): void {
    this.qualityLevel = level
    this.sceneBundle.setQuality(level)
    this.qualityHold = 3
    this.lowFpsTime = 0
    this.highFpsTime = 0
    this.notify(
      level === 2
        ? 'GRAPHICS LOWERED — SHADOWS OFF TO HOLD FRAME RATE'
        : level === 1
          ? 'GRAPHICS LOWERED TO HOLD FRAME RATE'
          : 'GRAPHICS RESTORED',
      'info',
      2,
    )
  }

  private emit(): void {
    if (this.disposed) return
    const now = performance.now()
    for (let i = this.toasts.length - 1; i >= 0; i -= 1) {
      if (this.toasts[i]!.until <= now) this.toasts.splice(i, 1)
    }
    if (this.message.until !== 0 && now > this.message.until) {
      this.message = { text: '', tone: 'info', until: 0 }
    }
    const pose = this.player.getPose()
    const match = this.match
    const autoWinner = match.autoWinnerTeam
    const hubLights: Record<TeamId, HubLightState> = {
      red: hubLightState(match.phase, match.timeRemaining, 'red', match.activeHub.red, autoWinner),
      blue: hubLightState(match.phase, match.timeRemaining, 'blue', match.activeHub.blue, autoWinner),
    }
    const snapshot: Snapshot = {
      status: this.status,
      introRemaining: this.introRemaining,
      estop: this.player.estop,
      muted: this.audio.muted,
      speedMs: pose.speedMs,
      headingDeg: formatHeading(pose.yaw),
      x: pose.x,
      z: pose.z,
      robotName: this.player.spec.name,
      robotId: this.player.spec.id,
      robotRole: this.player.spec.role,
      drivetrain: this.player.spec.drivetrain,
      hasTurret: this.player.spec.turret,
      turretDeg: Math.round((this.player.turretYaw * 180) / Math.PI),
      team: this.player.team,
      // The review window is not match time: the audience display holds 0:00.
      timeLabel: match.phase === 'review' ? '0:00' : formatClock(match.timeRemaining),
      phase: match.phase,
      phaseLabel: match.phaseLabel(),
      redScore: match.scores.red,
      blueScore: match.scores.blue,
      redFuel: match.fuelCounts.red,
      blueFuel: match.fuelCounts.blue,
      held: this.player.heldFuel,
      capacity: this.player.spec.fuelCapacity,
      volley: this.player.spec.volley,
      autoDriving: this.match.phase === 'auto',
      hubActive: { ...match.activeHub },
      hubLights,
      autoWinner,
      shiftSchedule: shiftSchedule(autoWinner),
      shiftIndex: shiftIndex(match.phase),
      timeline: timelineFor(this.game, autoWinner),
      timelineProgress: timelineProgress(
        this.game,
        match.phase,
        match.timeRemaining,
        autoWinner,
      ),
      breakdown: {
        red: scoreBreakdown(
          this.game,
          match.fuelCounts.red,
          match.autoFuel.red,
          match.towerPoints.red,
          match.foulPoints.red,
        ),
        blue: scoreBreakdown(
          this.game,
          match.fuelCounts.blue,
          match.autoFuel.blue,
          match.towerPoints.blue,
          match.foulPoints.blue,
        ),
      },
      fuelOnField: this.fuel.availableCount(),
      mode: this.mode,
      modeLabel: MODE_INFO[this.mode].label,
      message: this.message.text,
      messageTone: this.message.tone,
      outcome: match.outcome,
      aiCount: this.aiUnits.length,
      difficulty: AI_TUNING[this.difficulty].label,
      climbProgress:
        this.game.tower.climbHoldS > 0
          ? Math.min(1, this.player.climbProgress / this.game.tower.climbHoldS)
          : 0,
      shooter: this.fuel.shotStatus(this.player),
      cameraMode: this.cameraMode,
      fps: this.fps,
      gameName: this.game.name,
      game: this.game,
      scoreLimit: MODE_INFO[this.mode].targetScore ?? 0,
      autoFuel: { ...match.autoFuel },
      towerPoints: { ...match.towerPoints },
      foulPoints: { ...match.foulPoints },
      penalties: match.penalties(),
      reviewing: match.assessing,
      ranking: {
        red: rankingPointStatus(match.fuelCounts.red, match.towerPoints.red),
        blue: rankingPointStatus(match.fuelCounts.blue, match.towerPoints.blue),
      },
      opponentPresent: match.hasOpponent,
      toasts: this.toasts.map((toast) => ({
        id: toast.id,
        text: toast.text,
        tone: toast.tone,
      })),
      controlsOpen: this.controlsOpen,
      quality: this.qualityLevel,
      stats: { ...this.stats },
    }
    this.callbacks.onSnapshot(snapshot)
  }

  getPlayerPose() {
    return this.player.getPose()
  }

  getPlayer() {
    return this.player
  }

  getRobots() {
    return this.robots
  }

  getMatch() {
    return this.match
  }

  getStatus() {
    return this.status
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    window.removeEventListener('blur', this.onWindowBlur)
    this.resizeObserver?.disconnect()
    this.input.detach()
    this.fuel.dispose()
    for (const robot of this.robots) robot.dispose(this.world)
    this.field.dispose()
    this.sceneBundle.dispose()
    this.audio.dispose()
    this.world.free()
    if (import.meta.env.DEV) {
      const globalWindow = window as unknown as { __FRC_SIM__?: Simulation }
      if (globalWindow.__FRC_SIM__ === this) delete globalWindow.__FRC_SIM__
    }
  }
}
