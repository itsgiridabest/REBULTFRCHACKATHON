import { beforeAll, describe, expect, it } from 'vitest'
import RAPIER from '@dimforge/rapier3d-compat'
import { AiController, type AiRobotLike, type AiWorld } from './ai'
import { MatchController } from '../game/match'
import { REBUILT } from '../game/rebuilt'
import type { DriveCommand, RobotSpec, TeamId } from './types'
import type { RobotPose } from './robot'
import { getRobotSpec } from '../robots/specs'
import { ZONES } from '../game/fieldSpec'

class FakeRobot implements AiRobotLike {
  readonly team: TeamId
  readonly fuelCapacity = 8
  spec?: RobotSpec
  heldFuel = 0
  pose: RobotPose = { x: 0, z: 0, yaw: Math.PI / 2, speedMs: 0 }
  command: DriveCommand = { forward: 0, strafe: 0, omega: 0 }

  constructor(team: TeamId = 'blue') {
    this.team = team
  }

  getPose(): RobotPose {
    return this.pose
  }

  setCommand(command: DriveCommand): void {
    this.command = command
  }
}

/**
 * Move the fake chassis the way the drivetrain would: field-frame velocity from
 * the command, a 4 m/s top speed and the commanded turn rate. Tests that only
 * care about the state machine never call this, so the robot stays put and the
 * stuck detector still gets its frozen-pose scenario.
 */
function integrate(robot: FakeRobot, dt: number): void {
  const { forward, strafe, omega } = robot.command
  const speed = 4
  const vx = (Math.sin(robot.pose.yaw) * forward + Math.cos(robot.pose.yaw) * strafe) * speed
  const vz = (Math.cos(robot.pose.yaw) * forward - Math.sin(robot.pose.yaw) * strafe) * speed
  robot.pose = {
    x: robot.pose.x + vx * dt,
    z: robot.pose.z + vz * dt,
    yaw: robot.pose.yaw + omega * 2.5 * dt,
    speedMs: Math.hypot(vx, vz),
  }
}

function blueHubElement() {
  const hub = REBUILT.elements.find(
    (element) => element.kind === 'hub' && element.team === 'blue',
  )
  if (!hub) throw new Error('REBUILT has no blue HUB')
  return hub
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

  it('heads to a legal firing spot in its own ALLIANCE ZONE when full', () => {
    const { robot, world } = createWorld()
    const blueHub = blueHubElement()
    robot.heldFuel = robot.fuelCapacity
    // 3.0 m out from the HUB on the blue side: |x| > 4.2418 m, so the bumpers
    // are inside the ALLIANCE ZONE (G407) and the robot faces back at the rim.
    robot.pose = { x: blueHub.x + 3.0, z: 0, yaw: -Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'normal')
    let launched = false
    for (let i = 0; i < 180; i += 1) {
      ai.update(1 / 60, world)
      if (ai.wantsLaunch()) {
        launched = true
        ai.clearLaunch()
      }
    }
    expect(ai.getState()).toBe('score')
    expect(launched).toBe(true)
  })

  it('never launches from the NEUTRAL ZONE: it drives into its own zone first', () => {
    const { robot, world } = createWorld()
    robot.heldFuel = robot.fuelCapacity
    // Dead on the CENTER LINE with a full hopper is the tempting shot that
    // G407 forbids: the HUB is only 3.6 m away, but no part of the robot is in
    // the ALLIANCE ZONE, so the routine must drive out to its own side. The fake
    // chassis is integrated here so the drive is real, not a frozen pose.
    robot.pose = { x: 0, z: 0, yaw: Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'hard')
    const step = 1 / 60
    let launched = false
    let illegalLaunch = false
    for (let i = 0; i < 480 && !launched; i += 1) {
      ai.update(step, world)
      if (ai.wantsLaunch()) {
        launched = true
        ai.clearLaunch()
        // Blues' ALLIANCE ZONE is +x, so a shot from x < 4.2418 m is a G407 foul.
        if (robot.pose.x < ZONES.allianceLineM) illegalLaunch = true
      }
      integrate(robot, step)
    }
    expect(launched).toBe(true)
    expect(illegalLaunch).toBe(false)
    expect(robot.pose.x).toBeGreaterThan(ZONES.allianceLineM)
  })

  it('holds FUEL while its HUB is inactive instead of dumping it', () => {
    const { robot, match, world } = createWorld()
    const blueHub = blueHubElement()
    robot.heldFuel = robot.fuelCapacity
    robot.pose = { x: blueHub.x + 3.0, z: 0, yaw: -Math.PI / 2, speedMs: 0 }
    match.activeHub.blue = false
    const ai = new AiController(robot, REBUILT, 'hard')
    let launched = false
    for (let i = 0; i < 240; i += 1) {
      ai.update(1 / 60, world)
      if (ai.wantsLaunch()) {
        launched = true
        ai.clearLaunch()
      }
    }
    expect(launched).toBe(false)
    expect(ai.getState()).not.toBe('score')
  })

  it('keeps the autonomous routine on its own half of the field', () => {
    const { robot, world } = createWorld()
    robot.heldFuel = 0
    // The only nearby FUEL is across the CENTER LINE, where G403 says an AUTO
    // robot must not plan to go.
    world.fuel.nearestPiece = () => ({ x: -2, z: 0 })
    const ai = new AiController(robot, REBUILT, 'normal', { auto: true })
    ai.update(1 / 60, world)
    expect(ai.getState()).not.toBe('collect')
  })

  it('fires a dumper from a legal spot in its own ALLIANCE ZONE', () => {
    const { robot, world } = createWorld()
    // A dumper's own drag-corrected band is short: from 3.0 m it scores, but
    // only from the ALLIANCE ZONE side of the HUB.
    robot.spec = getRobotSpec('dumper-swerve')
    robot.heldFuel = 4
    const blueHub = blueHubElement()
    robot.pose = { x: blueHub.x + 3.0, z: 0, yaw: -Math.PI / 2, speedMs: 0 }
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

  it('needs its bumpers inside the zone before it fires near the line (G407)', () => {
    const { robot, world } = createWorld()
    const spec = getRobotSpec('turret-swerve')
    robot.spec = spec
    robot.heldFuel = robot.fuelCapacity
    // Chassis centre is inside the painted zone, but its bumpers still hang
    // over the line, so a launch right now would be a G407 MAJOR FOUL.
    const limit = ZONES.allianceLineM + spec.lengthM / 2
    robot.pose = { x: limit - 0.15, z: 0, yaw: -Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'hard')
    const step = 1 / 60
    let launched = false
    let illegal = false
    for (let i = 0; i < 300; i += 1) {
      ai.update(step, world)
      if (ai.wantsLaunch()) {
        launched = true
        if (robot.pose.x < limit) illegal = true
        ai.clearLaunch()
      }
      integrate(robot, step)
    }
    expect(launched).toBe(true)
    expect(illegal).toBe(false)
    expect(robot.pose.x).toBeGreaterThanOrEqual(limit - 1e-6)
  })

  it('roams on its own side during AUTO instead of parking on the CENTER LINE (G403)', () => {
    const { robot, world, setPiece } = createWorld()
    setPiece(null)
    robot.heldFuel = 0
    robot.pose = { x: 6.0, z: 0, yaw: -Math.PI / 2, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'normal', { auto: true })
    const step = 1 / 60
    for (let i = 0; i < 600; i += 1) {
      ai.update(step, world)
      integrate(robot, step)
    }
    // Blue's half is +x, so the routine settles on its own side, never at x = 0.
    expect(robot.pose.x).toBeGreaterThan(0.5)
  })

  it('backs away from a stationary opponent instead of pinning it (G418)', () => {
    const robot = new FakeRobot('blue')
    const opponent = new FakeRobot('red')
    const match = new MatchController(REBUILT, true)
    match.start()
    const world: AiWorld = {
      game: REBUILT,
      match,
      fuel: { nearestPiece: () => null },
      robots: [robot, opponent],
    }
    robot.heldFuel = 8
    // Too close to its own HUB to score from here, so the routine must drive out
    // to its firing spot — straight through a parked opponent. Driving through
    // would be a G418 pin, so it has to give way first.
    robot.pose = { x: 4.6, z: 0, yaw: Math.PI / 2, speedMs: 1 }
    opponent.pose = { x: 5.15, z: 0, yaw: 0, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'hard')
    const step = 1 / 60
    let maxGap = 0
    for (let i = 0; i < 180; i += 1) {
      ai.update(step, world)
      integrate(robot, step)
      maxGap = Math.max(
        maxGap,
        Math.hypot(robot.pose.x - opponent.pose.x, robot.pose.z - opponent.pose.z),
      )
    }
    expect(maxGap).toBeGreaterThan(1.2)
  })

  it('stays out of the opponent TOWER keep-out in the last 30 seconds (G420)', () => {
    const robot = new FakeRobot('red')
    const opponent = new FakeRobot('blue')
    const match = new MatchController(REBUILT, true)
    match.start()
    match.phase = 'endgame'
    match.timeRemaining = 60
    const tower = REBUILT.elements.find(
      (element) => element.kind === 'tower' && element.team === 'blue',
    )!
    opponent.pose = { x: tower.x, z: tower.z, yaw: 0, speedMs: 0 }
    const bait = { x: tower.x - 1.0, z: tower.z }
    const world: AiWorld = {
      game: REBUILT,
      match,
      fuel: { nearestPiece: () => bait },
      robots: [robot, opponent],
    }
    robot.heldFuel = 0
    robot.pose = { x: tower.x - 3.2, z: tower.z, yaw: 0, speedMs: 0 }
    const ai = new AiController(robot, REBUILT, 'hard')
    const step = 1 / 60
    let minGap = Infinity
    for (let i = 0; i < 300; i += 1) {
      ai.update(step, world)
      integrate(robot, step)
      minGap = Math.min(
        minGap,
        Math.hypot(robot.pose.x - tower.x, robot.pose.z - tower.z),
      )
    }
    // Bumper contact is about 0.5 m; 0.85 m keeps the buffer while collecting
    // the FUEL staged beside the TOWER.
    expect(minGap).toBeGreaterThan(0.85)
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
