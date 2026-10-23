import { beforeAll, describe, expect, it } from 'vitest'
import RAPIER from '@dimforge/rapier3d-compat'
import { AiController, type AiRobotLike, type AiWorld } from './ai'
import { MatchController } from '../game/match'
import { REBUILT } from '../game/rebuilt'
import type { DriveCommand, RobotSpec, TeamId } from './types'
import type { RobotPose } from './robot'
import { getRobotSpec } from '../robots/specs'

class FakeRobot implements AiRobotLike {
  readonly team: TeamId = 'blue'
  readonly fuelCapacity = 8
  spec?: RobotSpec
  heldFuel = 0
  pose: RobotPose = { x: 0, z: 0, yaw: Math.PI / 2, speedMs: 0 }
  command: DriveCommand = { forward: 0, strafe: 0, omega: 0 }

  getPose(): RobotPose {
    return this.pose
  }

  setCommand(command: DriveCommand): void {
    this.command = command
  }
}

function createWorld() {
  const robot = new FakeRobot()
  const match = new MatchController(REBUILT, true)
  match.start()
  let piece: { x: number; z: number } | null = { x: 2.5, z: 0 }
  const world: AiWorld = {
    game: REBUILT,
    match,
    fuel: {
      nearestPiece: () => piece,
    },
    robots: [robot],
  }
  return {
    robot,
    match,
    world,
    setPiece: (next: { x: number; z: number } | null) => {
      piece = next
    },
  }
}

beforeAll(async () => {
  await RAPIER.init()
})

describe('AiController', () => {
  it('starts in a deterministic collect state and drives toward FUEL', () => {
    const { robot, world } = createWorld()
    const ai = new AiController(robot, REBUILT, 'normal')
    for (let i = 0; i < 20; i += 1) ai.update(1 / 60, world)
    expect(ai.getState()).toBe('collect')
    expect(Math.abs(robot.command.forward) + Math.abs(robot.command.strafe)).toBeGreaterThan(0.1)
  })

  it('heads to the hub and queues a shot when full', () => {
    const { robot, world } = createWorld()
    robot.heldFuel = robot.fuelCapacity
    robot.pose = { x: 0.5, z: 0, yaw: Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'normal')
    let launched = false
    for (let i = 0; i < 120; i += 1) {
      ai.update(1 / 60, world)
      if (ai.wantsLaunch()) {
        launched = true
        ai.clearLaunch()
      }
    }
    expect(ai.getState()).toBe('score')
    expect(launched).toBe(true)
  })

  it('fires a dumper from its own 3 m firing spot', () => {
    const { robot, world } = createWorld()
    // The old hard-coded 3.5-6.6 m window suppressed exactly this shot: a
    // dumper's own HUB is about 3.0 m from its firing spot, so the routine
    // parked with a full hopper and never pulled the trigger.
    robot.spec = getRobotSpec('dumper-swerve')
    robot.heldFuel = 4
    const blueHub = REBUILT.elements.find(
      (element) => element.kind === 'hub' && element.team === 'blue',
    )!
    robot.pose = { x: blueHub.x - 3.0, z: 0, yaw: Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'hard', { auto: true })

    let launched = false
    for (let i = 0; i < 240 && !launched; i += 1) {
      ai.update(1 / 60, world)
      if (ai.wantsLaunch()) {
        launched = true
        ai.clearLaunch()
      }
    }

    expect(ai.getState()).toBe('score')
    expect(launched).toBe(true)
  })

  it('runs a scoring-first autonomous routine', () => {
    const { robot, world } = createWorld()
    robot.heldFuel = 4
    // A nearer FUEL piece would send a teleop bot collecting; an auto bot spends
    // its preloads first.
    world.fuel.nearestPiece = () => ({ x: 1.4, z: 0 })
    const ai = new AiController(robot, REBUILT, 'normal', { auto: true })
    ai.update(1 / 60, world)
    expect(ai.getState()).toBe('score')

    // The same auto brain outside AUTO collects first like any teleop bot.
    world.match.phase = 'shift1'
    const teleop = new AiController(robot, REBUILT, 'normal', { auto: true })
    expect(teleop.getState()).toBe('idle')
    teleop.update(1 / 60, world)
    expect(teleop.getState()).toBe('collect')

    // An empty auto hopper has nothing to spend, so it goes collecting too.
    world.match.phase = 'auto'
    robot.heldFuel = 0
    const empty = new AiController(robot, REBUILT, 'normal', { auto: true })
    empty.update(1 / 60, world)
    expect(empty.getState()).toBe('collect')
  })

  it('enters recovery when it cannot make progress', () => {
    const { robot, world } = createWorld()
    const ai = new AiController(robot, REBUILT, 'normal')
    let recovered = false
    let reversing = false
    for (let i = 0; i < 150; i += 1) {
      ai.update(1 / 60, world)
      if (ai.getState() === 'recover') {
        recovered = true
        if (robot.command.forward < 0) reversing = true
      }
    }
    expect(recovered).toBe(true)
    expect(reversing).toBe(true)
  })

  it('goes for the tower late in END GAME', () => {
    const { robot, match, world } = createWorld()
    match.phase = 'endgame'
    match.timeRemaining = 18
    robot.heldFuel = 2
    const ai = new AiController(robot, REBUILT, 'normal')
    ai.update(1 / 60, world)
    expect(ai.getState()).toBe('climb')
  })

  it('switches difficulty tuning without rebuilding', () => {
    const { robot, world } = createWorld()
    const ai = new AiController(robot, REBUILT, 'easy')
    expect(ai.getDifficulty()).toBe('easy')
    ai.setDifficulty('hard')
    expect(ai.getDifficulty()).toBe('hard')
    for (let i = 0; i < 30; i += 1) ai.update(1 / 60, world)
    expect(['collect', 'score', 'roam']).toContain(ai.getState())
  })
})
