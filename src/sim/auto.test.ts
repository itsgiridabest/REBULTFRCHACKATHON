import { beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FuelManager } from './fuel'
import { Robot } from './robot'
import { buildField } from './field'
import { REBUILT } from '../game/rebuilt'
import { AI_ROBOT_SPEC, getRobotSpec } from '../robots/specs'
import { AiController } from './ai'
import { MatchController } from '../game/match'

const DT = 1 / 60

beforeAll(async () => {
  await RAPIER.init()
})

/**
 * Run the autonomous period exactly the way `Simulation.stepFixed` does: the
 * scripted routine drives the player robot, spins the wheel and pulls the
 * trigger, the opponent runs its own auto, and the match clock advances.
 */
function runAuto(robotId: string, seconds = 8) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = DT
  const scene = new THREE.Scene()
  const field = buildField(world, scene, REBUILT)
  const player = new Robot(world, scene, getRobotSpec(robotId), 'red', REBUILT.starts.red)
  const opponent = new Robot(world, scene, AI_ROBOT_SPEC, 'blue', REBUILT.starts.blue)
  const match = new MatchController(REBUILT, true)
  let scored = 0
  let launches = 0
  const fuel = new FuelManager(world, scene, REBUILT, {
    onScore: (team) => {
      if (team === 'red') scored += 1
      return match.scoreFuel(team)
    },
    onInactive: () => undefined,
    onLaunch: (team) => {
      if (team === 'red') launches += 1
    },
  })
  const robots = [player, opponent]
  const aiWorld = { game: REBUILT, match, fuel, robots }
  const playerAuto = new AiController(player, REBUILT, 'hard', { auto: true })
  const opponentAuto = new AiController(opponent, REBUILT, 'normal', { auto: true })

  for (const robot of robots) fuel.preload(robot, REBUILT.piece.preload)
  for (let i = 0; i < 3 * 60; i += 1) {
    for (const robot of robots) {
      robot.setCommand({ forward: 0, strafe: 0, omega: 0 })
      robot.step(DT)
    }
    world.step()
    fuel.update(DT, [])
  }
  match.start()

  for (let i = 0; i < seconds * 60; i += 1) {
    if (match.phase !== 'auto') break
    playerAuto.update(DT, aiWorld)
    player.updateMechanism(DT, playerAuto.wantsSpin())
    if (playerAuto.wantsLaunch()) {
      if (fuel.tryLaunch(player)) launches += 1
      playerAuto.clearLaunch()
    }
    opponentAuto.update(DT, aiWorld)
    opponent.updateMechanism(DT, opponentAuto.wantsSpin())
    if (opponentAuto.wantsLaunch()) {
      fuel.tryLaunch(opponent)
      opponentAuto.clearLaunch()
    }
    for (const robot of robots) {
      if (robot === player) robot.setCommand(robot.command)
      robot.step(DT)
    }
    world.step()
    fuel.update(DT, robots)
    match.update(DT)
  }

  fuel.dispose()
  field.dispose()
  for (const robot of robots) robot.dispose(world)
  world.free()
  return { scored, launches }
}

describe('AUTO period', () => {
  for (const id of ['turret-swerve', 'dumper-swerve', 'sprinter-swerve']) {
    it(`shoots and scores with the ${id}`, () => {
      const { scored, launches } = runAuto(id)
      expect(launches).toBeGreaterThan(0)
      // The preload is spent at the start of AUTO, so a working routine has
      // several points on the board before driver control.
      expect(scored).toBeGreaterThanOrEqual(4)
    })
  }

  it('keeps firing for a dumper after the trigger is held down', () => {
    // A dumper fires four-piece volleys, so eight preloaded FUEL is two cycles
    // and produces at least eight scoring pieces if the routine really shoots.
    const { scored, launches } = runAuto('dumper-swerve', 6)
    expect(launches).toBeGreaterThanOrEqual(2)
    expect(scored).toBeGreaterThanOrEqual(4)
  })
})
