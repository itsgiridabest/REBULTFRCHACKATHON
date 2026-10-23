import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { REBUILT } from '../game/rebuilt'
import { buildField } from './field'
import { FuelManager } from './fuel'
import { Robot } from './robot'
import { ROBOT_SPECS } from '../robots/specs'
import { createRobotMesh } from './robotMesh'
import { FIELD_BOUNDS } from './types'

const DT = 1 / 60

/**
 * The field, FUEL and robot visuals are built without a browser (no WebGL), so
 * they can be constructed headlessly. This keeps the rebuilt assets honest:
 * geometry builds, every FUEL slot is placed above the carpet, and hopper
 * packing still shows held pieces at the robot.
 */
describe('visual assets', () => {
  it('builds the field, one instanced FUEL batch and every robot model', async () => {
    await RAPIER.init()
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    world.timestep = DT
    const scene = new THREE.Scene()
    const field = buildField(world, scene, REBUILT)

    let meshes = 0
    field.group.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes += 1
    })
    expect(meshes).toBeGreaterThan(120)

    const trench = REBUILT.elements.find((element) => element.kind === 'trench')!
    expect(trench.size[2]).toBeCloseTo(1.668, 3)

    const robots = ROBOT_SPECS.map(
      (spec, index) =>
        new Robot(world, scene, spec, index % 2 === 0 ? 'red' : 'blue', {
          x: FIELD_BOUNDS.minX + 2.7 + index,
          z: -2.8 + index,
          yaw: 0,
        }),
    )

    for (const spec of ROBOT_SPECS) {
      const mesh = createRobotMesh(spec, 'red')
      expect(mesh.group.children.length).toBeGreaterThan(0)
      mesh.updateMotion(DT, 2, 0.5, 0.4)
      mesh.updateMechanism(DT, 1, 0.9, 0.3)
      mesh.setEstop(true)
      mesh.setEstop(false)
      mesh.dispose()
    }

    const fuel = new FuelManager(world, scene, REBUILT, {
      onScore: () => 1,
      onInactive: () => undefined,
    })
    const instanced = scene.children.find((child) => child.name === 'fuel')
    expect(instanced).toBeInstanceOf(THREE.InstancedMesh)
    const batch = instanced as THREE.InstancedMesh
    expect(batch.count).toBe(REBUILT.piece.count)

    for (let step = 0; step < 240; step += 1) {
      for (const robot of robots) robot.step(DT)
      world.step()
      fuel.update(DT, robots)
    }

    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    let visible = 0
    for (let slot = 0; slot < batch.count; slot += 1) {
      batch.getMatrixAt(slot, matrix)
      position.setFromMatrixPosition(matrix)
      scale.setFromMatrixScale(matrix)
      if (position.y < -1) continue
      visible += 1
      expect(position.y).toBeGreaterThanOrEqual(-0.1)
      expect(scale.x).toBeGreaterThan(0.5)
    }
    expect(visible).toBe(REBUILT.piece.count)

    // Held pieces must render inside the hopper, not parked off-stage.
    const robot = robots[0]!
    expect(fuel.preload(robot, 8)).toBe(8)
    fuel.update(DT, robots)
    let inHopper = 0
    for (let slot = 0; slot < batch.count; slot += 1) {
      batch.getMatrixAt(slot, matrix)
      position.setFromMatrixPosition(matrix)
      if (position.y > 0.2 && position.y < 0.5) inHopper += 1
    }
    expect(inHopper).toBeGreaterThanOrEqual(8)

    fuel.dispose()
    for (const unit of robots) unit.dispose(world)
    field.dispose()
    world.free()
  })
})
