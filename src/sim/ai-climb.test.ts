import { describe, expect, it } from 'vitest'
import { AiController, type AiRobotLike, type AiWorld } from './ai'
import { MatchController } from '../game/match'
import { REBUILT } from '../game/rebuilt'
import type { DriveCommand, TeamId } from './types'
import type { RobotPose } from './robot'

class FakeRobot implements AiRobotLike {
  readonly team: TeamId = 'blue'
  readonly fuelCapacity = 8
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

describe('AiController hub awareness', () => {
  it('holds FUEL instead of shooting at an inactive hub', () => {
    const robot = new FakeRobot()
    robot.heldFuel = robot.fuelCapacity
    const match = new MatchController(REBUILT, true)
    match.start()
    match.phase = 'shift1'
    match.activeHub.red = true
    match.activeHub.blue = false
    const world: AiWorld = {
      game: REBUILT,
      match,
      fuel: { nearestPiece: () => null },
      robots: [robot],
    }
    const ai = new AiController(robot, REBUILT, 'hard')
    let launched = false
    let roamed = false
    for (let i = 0; i < 180; i += 1) {
      ai.update(1 / 60, world)
      if (ai.wantsLaunch()) launched = true
      if (ai.getState() === 'roam') roamed = true
    }
    expect(launched).toBe(false)
    expect(roamed).toBe(true)
  })
})
