import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { REBUILT } from '../game/rebuilt'
import { MatchController } from '../game/match'
import type { FieldElement, GameDefinition } from '../game/types'
import { getRobotSpec, DEFAULT_ROBOT_ID, AI_ROBOT_SPEC } from '../robots/specs'
import { formatClock, formatHeading } from '../lib/format'
import { CAMERA, PHYSICS } from './config'
import { buildField, type FieldBuild } from './field'
import { createScene, type SceneBundle } from './scene'
import { InputController } from './input'
import { Robot } from './robot'
import { FuelManager } from './fuel'
import { AiController, AI_TUNING, type AiDifficulty, type AiWorld } from './ai'
import { loadStats, recordMatch } from '../lib/stats'
import {
  MODE_INFO,
  type GameMode,
  type MatchPhase,
  type MatchStatsView,
  type SimCallbacks,
  type Snapshot,
} from './types'

interface AiUnit {
  robot: Robot
  brain: AiController
}

export interface SimulationOptions {
  robotId?: string
  mode?: GameMode
  difficulty?: AiDifficulty
}

const START_MESSAGE: Record<GameMode, string> = {
  practice: 'PRACTICE — free run. Press F to launch FUEL into your HUB.',
  challenge: 'CHALLENGE — score 30 points before the buzzer.',
  match: 'AUTO PERIOD — collect FUEL and score in your HUB.',
}

let rapierReady: Promise<void> | null = null
async function ensureRapier(): Promise<void> {
  if (!rapierReady) rapierReady = RAPIER.init()
  await rapierReady
}

const INITIAL_MESSAGE = 'Press W to drive. Collect FUEL and launch it into your HUB.'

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
  private readonly towers = new Map<string, FieldElement>()
  private readonly mode: GameMode
  private stats: MatchStatsView
  private recorded = false
  private difficulty: AiDifficulty = 'normal'

  private status: Snapshot['status'] = 'ready'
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
  private readonly lastHubActive = { red: true, blue: true }
  private message: { text: string; tone: Snapshot['messageTone']; until: number } = {
    text: INITIAL_MESSAGE,
    tone: 'info',
    until: 0,
  }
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
    const field = buildField(world, sceneBundle.scene, game)
    const mode = options.mode ?? 'match'
    const difficulty = options.difficulty ?? 'normal'
    const spec = getRobotSpec(options.robotId ?? DEFAULT_ROBOT_ID)
    const player = new Robot(world, sceneBundle.scene, spec, 'red', game.starts.red)
    const hasOpponent = MODE_INFO[mode].needsOpponent
    const aiRobot = hasOpponent
      ? new Robot(world, sceneBundle.scene, AI_ROBOT_SPEC, 'blue', game.starts.blue)
      : null
    const aiUnits: AiUnit[] = aiRobot
      ? [{ robot: aiRobot, brain: new AiController(aiRobot, game, difficulty) }]
      : []
    const robots = aiRobot ? [player, aiRobot] : [player]
    const match = new MatchController(game, hasOpponent)

    let simulation: Simulation | null = null
    const fuel = new FuelManager(world, sceneBundle.scene, game, {
      onScore: (team) => {
        const points = match.scoreFuel(team)
        if (points > 0) {
          simulation?.notify(
            `FUEL SCORED +${points} — ${team.toUpperCase()} ALLIANCE`,
            'good',
            2,
          )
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

  private readonly frame = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.frame)

    const rawDelta = (now - this.lastTimeMs) / 1000
    this.lastTimeMs = now
    const delta = Math.min(0.1, Math.max(0, rawDelta))
    this.handleActions()

    if (this.status === 'running') {
      this.accumulator += delta
      let steps = 0
      while (this.accumulator >= PHYSICS.fixedStepS && steps < PHYSICS.maxSubSteps) {
        this.stepFixed(PHYSICS.fixedStepS)
        this.accumulator -= PHYSICS.fixedStepS
        steps += 1
      }
      if (steps === PHYSICS.maxSubSteps) this.accumulator = 0
    }

    for (const robot of this.robots) robot.syncMesh()
    this.updateCamera(delta)
    this.sceneBundle.renderer.render(this.sceneBundle.scene, this.sceneBundle.camera)

    this.fpsAccumulator += delta
    this.fpsFrames += 1
    if (this.fpsAccumulator >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccumulator)
      this.fpsAccumulator = 0
      this.fpsFrames = 0
    }

    this.snapshotAccumulator += delta
    if (this.snapshotAccumulator >= 0.1) {
      this.snapshotAccumulator = 0
      this.emit()
    }
  }

  private stepFixed(dt: number): void {
    if (this.input.isDown('KeyF')) this.fuel.tryLaunch(this.player)

    for (const unit of this.aiUnits) {
      unit.brain.update(dt, this.aiWorld)
      if (unit.brain.wantsLaunch()) {
        this.fuel.tryLaunch(unit.robot)
        unit.brain.clearLaunch()
      }
    }

    for (const robot of this.robots) {
      if (robot === this.player) robot.setCommand(this.input.command())
      robot.step(dt)
    }

    this.world.step()
    this.fuel.update(dt, this.robots)
    this.updateClimb(dt)
    this.match.update(dt)
    this.handlePhaseChange()
    this.syncHubLights()

    if (this.match.complete && this.status === 'running') {
      this.status = 'finished'
      this.player.setCommand({ forward: 0, strafe: 0, omega: 0 })
      this.recordResult()
    }
  }

  private syncHubLights(force = false): void {
    for (const team of ['red', 'blue'] as const) {
      const active = this.match.activeHub[team]
      if (force || active !== this.lastHubActive[team]) {
        this.lastHubActive[team] = active
        this.field.setHubActive(team, active)
      }
    }
  }

  private handlePhaseChange(): void {
    if (this.match.phase === this.lastPhase) return
    this.lastPhase = this.match.phase
    const hub = this.match.activeHub
    switch (this.match.phase) {
      case 'transition':
        this.notify('AUTO COMPLETE — both HUBs active for the transition shift.', 'info', 3)
        break
      case 'shift1':
      case 'shift2':
      case 'shift3':
      case 'shift4': {
        const active = hub.red ? 'RED' : 'BLUE'
        this.notify(`${this.match.phaseLabel()} — ${active} HUB ACTIVE`, 'info', 2.6)
        break
      }
      case 'endgame':
        this.notify(
          'END GAME — both HUBs active. Hold in your TOWER zone to climb!',
          'warn',
          4,
        )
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
          this.notify(
            `${robot.team.toUpperCase()} TOWER CLIMB +${points}`,
            'good',
            3,
          )
        }
      }
    }
  }

  private handleActions(): void {
    if (this.input.consume('Escape')) {
      if (this.status === 'running') this.pause()
      else if (this.status === 'paused') this.resume()
    }
    if (this.input.consume('KeyR')) this.resetRobot()
    if (this.input.consume('Space')) this.toggleEstop()
    if (this.input.consume('KeyG')) {
      this.gridVisible = !this.gridVisible
      this.field.setGridVisible(this.gridVisible)
      this.notify(this.gridVisible ? 'Development grid on' : 'Development grid off')
    }
  }

  private gridVisible = true

  private updateCamera(delta: number, snap = false): void {
    const pose = this.player.getPose()
    const camera = this.sceneBundle.camera
    this.desiredCamera.set(
      pose.x - Math.sin(pose.yaw) * CAMERA.distanceM,
      CAMERA.heightM,
      pose.z - Math.cos(pose.yaw) * CAMERA.distanceM,
    )
    this.desiredLookAt.set(pose.x, CAMERA.lookAtHeightM, pose.z)
    if (snap || !this.cameraInitialized) {
      camera.position.copy(this.desiredCamera)
      this.lookAt.copy(this.desiredLookAt)
      this.cameraInitialized = true
    } else {
      const alpha = 1 - Math.exp(-CAMERA.smoothing * delta)
      camera.position.lerp(this.desiredCamera, alpha)
      this.lookAt.lerp(this.desiredLookAt, alpha)
    }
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
      this.notify(
        `MATCH COMPLETE — RED ${this.match.scores.red} : ${this.match.scores.blue} BLUE`,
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
    for (const robot of this.robots) this.fuel.releaseHeld(robot)
    this.fuel.reset()
    for (const robot of this.robots) robot.reset(this.game.starts[robot.team])
    for (const unit of this.aiUnits) unit.brain.reset()
    this.match.start()
    this.lastPhase = 'auto'
    this.status = 'running'
    this.syncHubLights(true)
    this.updateCamera(1, true)
    this.notify(START_MESSAGE[this.mode], this.mode === 'match' ? 'good' : 'info', 3)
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
    this.match.reset()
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

  private notify(text: string, tone: 'info' | 'good' | 'warn' = 'info', seconds = 2.4): void {
    this.message = { text, tone, until: performance.now() + seconds * 1000 }
    this.emit()
  }

  private emit(): void {
    if (this.disposed) return
    if (this.message.until !== 0 && performance.now() > this.message.until) {
      this.message = { text: '', tone: 'info', until: 0 }
    }
    const pose = this.player.getPose()
    const match = this.match
    const snapshot: Snapshot = {
      status: this.status,
      estop: this.player.estop,
      speedMs: pose.speedMs,
      headingDeg: formatHeading(pose.yaw),
      x: pose.x,
      z: pose.z,
      robotName: this.player.spec.name,
      robotId: this.player.spec.id,
      team: this.player.team,
      timeLabel: formatClock(match.timeRemaining),
      phase: match.phase,
      phaseLabel: match.phaseLabel(),
      redScore: match.scores.red,
      blueScore: match.scores.blue,
      redFuel: match.fuelCounts.red,
      blueFuel: match.fuelCounts.blue,
      held: this.player.heldFuel,
      capacity: this.player.spec.fuelCapacity,
      hubActive: { ...match.activeHub },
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
      fps: this.fps,
      gameName: this.game.name,
      game: this.game,
      scoreLimit: MODE_INFO[this.mode].targetScore ?? 0,
      autoFuel: { ...match.autoFuel },
      towerPoints: { ...match.towerPoints },
      opponentPresent: match.hasOpponent,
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
    this.resizeObserver?.disconnect()
    this.input.detach()
    this.fuel.dispose()
    for (const robot of this.robots) robot.dispose(this.world)
    this.field.dispose()
    this.sceneBundle.dispose()
    this.world.free()
    if (import.meta.env.DEV) {
      const globalWindow = window as unknown as { __FRC_SIM__?: Simulation }
      if (globalWindow.__FRC_SIM__ === this) delete globalWindow.__FRC_SIM__
    }
  }
}
