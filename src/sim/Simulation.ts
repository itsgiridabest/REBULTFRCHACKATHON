import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { REBUILT } from '../game/rebuilt'
import { getRobotSpec, DEFAULT_ROBOT_ID } from '../robots/specs'
import { formatClock, formatHeading } from '../lib/format'
import { CAMERA, PHYSICS } from './config'
import { buildField, type FieldBuild } from './field'
import { createScene, type SceneBundle } from './scene'
import { InputController } from './input'
import { Robot } from './robot'
import type { MatchPhase, MatchOutcome, SimCallbacks, Snapshot } from './types'
import type { GameDefinition } from '../game/types'

let rapierReady: Promise<void> | null = null
async function ensureRapier(): Promise<void> {
  if (!rapierReady) rapierReady = RAPIER.init()
  await rapierReady
}

const INITIAL_MESSAGE = 'Press W to drive. Q / E turn the robot.'

export class Simulation {
  private readonly sceneBundle: SceneBundle
  private readonly world: RAPIER.World
  private readonly field: FieldBuild
  private readonly input = new InputController()
  private readonly player: Robot
  private readonly callbacks: SimCallbacks
  private readonly game: GameDefinition

  private status: Snapshot['status'] = 'ready'
  private raf = 0
  private lastTimeMs = 0
  private accumulator = 0
  private snapshotAccumulator = 0
  private sessionTime = 0
  private cameraInitialized = false
  private disposed = false
  private fps = 60
  private fpsAccumulator = 0
  private fpsFrames = 0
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
    player: Robot,
    game: GameDefinition,
    callbacks: SimCallbacks,
  ) {
    this.sceneBundle = sceneBundle
    this.world = world
    this.field = field
    this.player = player
    this.game = game
    this.callbacks = callbacks
  }

  static async create(
    canvas: HTMLCanvasElement,
    callbacks: SimCallbacks,
    robotId: string = DEFAULT_ROBOT_ID,
  ): Promise<Simulation> {
    await ensureRapier()
    const sceneBundle = createScene(canvas)
    const world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 })
    world.timestep = PHYSICS.fixedStepS
    const game = REBUILT
    const field = buildField(world, sceneBundle.scene, game)
    const spec = getRobotSpec(robotId)
    const player = new Robot(world, sceneBundle.scene, spec, 'red', game.starts.red)

    const simulation = new Simulation(sceneBundle, world, field, player, game, callbacks)
    simulation.attach(canvas)
    simulation.emit()
    callbacks.onReady()
    return simulation
  }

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
  }

  private resizeObserver: ResizeObserver | null = null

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
        this.player.setCommand(this.input.command())
        this.player.step(PHYSICS.fixedStepS)
        this.world.step()
        this.accumulator -= PHYSICS.fixedStepS
        steps += 1
        this.sessionTime += PHYSICS.fixedStepS
      }
      if (steps === PHYSICS.maxSubSteps) this.accumulator = 0
    }

    this.player.syncMesh()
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

  start(): void {
    if (this.disposed) return
    this.status = 'running'
    this.sessionTime = 0
    this.resetRobot(false)
    this.notify('Field live — drive the robot.', 'good')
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

  private notify(text: string, tone: 'info' | 'good' | 'warn' = 'info', seconds = 2.4): void {
    this.message = { text, tone, until: performance.now() + seconds * 1000 }
    this.emit()
  }

  private phaseLabel(): string {
    if (this.status === 'ready') return 'PRE-MATCH'
    if (this.status === 'paused') return 'PAUSED'
    if (this.status === 'finished') return 'MATCH COMPLETE'
    return 'FREE PRACTICE'
  }

  private emit(): void {
    if (this.disposed) return
    if (this.message.until !== 0 && performance.now() > this.message.until) {
      this.message = { text: '', tone: 'info', until: 0 }
    }
    const pose = this.player.getPose()
    const hubActive = { red: true, blue: true }
    const snapshot: Snapshot = {
      status: this.status,
      estop: this.player.estop,
      speedMs: pose.speedMs,
      headingDeg: formatHeading(pose.yaw),
      x: pose.x,
      z: pose.z,
      robotName: this.player.spec.name,
      robotId: this.player.spec.id,
      team: 'red',
      timeLabel: formatClock(this.sessionTime),
      phase: 'none' as MatchPhase,
      phaseLabel: this.phaseLabel(),
      redScore: 0,
      blueScore: 0,
      redFuel: 0,
      blueFuel: 0,
      held: this.player.heldFuel,
      capacity: this.game.piece.capacity,
      hubActive,
      modeLabel: 'FREE PRACTICE',
      message: this.message.text,
      messageTone: this.message.tone,
      outcome: 'in-progress' as MatchOutcome,
      aiCount: 0,
      climbProgress: this.player.climbProgress,
      fps: this.fps,
      gameName: this.game.name,
      game: this.game,
      scoreLimit: this.game.parScore,
      autoFuel: { red: 0, blue: 0 },
    }
    this.callbacks.onSnapshot(snapshot)
  }

  getPlayerPose() {
    return this.player.getPose()
  }

  getPlayer() {
    return this.player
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
    this.player.dispose(this.world)
    this.field.dispose()
    this.sceneBundle.dispose()
    this.world.free()
  }
}
