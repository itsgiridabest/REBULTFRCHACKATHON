import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import {
  BUMP_LIP_M,
  BUMP_SIZE_M,
  BUMP_Z_M,
  HUB_OPENING_RADIUS_M,
  HUB_SIZE_M,
  REBUILT,
  TRENCH_CLEAR_HEIGHT_M,
  TRENCH_CLEAR_WIDTH_M,
  TRENCH_SIZE_M,
  TRENCH_Z_M,
} from '../game/rebuilt'
import {
  DRIVER_STATION,
  DRIVER_STATIONS_Z_M,
  GUARDRAIL,
  MARKINGS,
  TOWER,
  ZONES,
} from '../game/fieldSpec'
import { buildField } from './field'
import { FuelManager } from './fuel'
import { Robot } from './robot'
import { ROBOT_SPECS } from '../robots/specs'
import { createRobotMesh } from './robotMesh'
import { FIELD_BOUNDS } from './types'

const DT = 1 / 60

/**
 * Geometry locked to the official 2026 field dimension drawings (FE-2026 rev B)
 * and game manual §5, so a later visual tweak cannot silently drift off the
 * published arena again.
 */
describe('field geometry matches the official CAD and drawings', () => {
  it('uses the 651.22 in x 317.688 in playing surface', () => {
    expect(REBUILT.field.lengthM).toBeCloseTo(16.541, 3)
    expect(REBUILT.field.widthM).toBeCloseTo(8.0693, 3)
    expect(FIELD_BOUNDS.maxX).toBeCloseTo(8.2705, 3)
    expect(FIELD_BOUNDS.maxZ).toBeCloseTo(4.0346, 3)
    // The ALLIANCE ZONE tape sits 158.60 in in from each wall: |x| = 167.00 in.
    expect(ZONES.allianceLineM).toBeCloseTo(4.2418, 3)
    expect(REBUILT.field.lengthM / 2 - ZONES.allianceLineM).toBeCloseTo(4.0284, 3)
  })

  it('puts each HUB centre 182.11 in from its ALLIANCE WALL', () => {
    const red = REBUILT.elements.find((element) => element.kind === 'hub' && element.team === 'red')!
    expect(red.size).toEqual(HUB_SIZE_M)
    expect(HUB_SIZE_M[0]).toBeCloseTo(1.1938, 3) // 47.00 in
    expect(HUB_SIZE_M[1]).toBeCloseTo(1.8288, 3) // 72.000 in rim
    expect(HUB_OPENING_RADIUS_M).toBeCloseTo(0.5325, 3) // 41.932 in across flats
    expect(red.x).toBeCloseTo(-3.6449, 3) // 143.50 in from the centre line
    expect(REBUILT.field.lengthM / 2 - Math.abs(red.x)).toBeCloseTo(4.6256, 3) // 182.11 in
    // The HUB is entirely in the NEUTRAL ZONE: its alliance-side face is flush
    // with the ALLIANCE ZONE line, 23.50 in behind the HUB centre.
    expect(Math.abs(red.x) + HUB_SIZE_M[0] / 2).toBeCloseTo(ZONES.allianceLineM, 3)
    expect(REBUILT.hub.openingHeightM).toBeCloseTo(HUB_SIZE_M[1], 6)
    expect(REBUILT.hub.openingRadiusM).toBeCloseTo(HUB_OPENING_RADIUS_M, 6)
  })

  it('builds the BUMP as a 15 degree ridge with a 0.61 in lip', () => {
    expect(BUMP_SIZE_M[0]).toBeCloseTo(1.1278, 3) // 44.40 in deep
    expect(BUMP_SIZE_M[1]).toBeCloseTo(0.1654, 3) // 6.51 in crest
    expect(BUMP_SIZE_M[2]).toBeCloseTo(1.8562, 3) // 73.08 in wide
    expect(BUMP_LIP_M).toBeCloseTo(0.0155, 3) // 0.61 in
    const rampDeg = (Math.atan((BUMP_SIZE_M[1] - BUMP_LIP_M) / (BUMP_SIZE_M[0] / 2)) * 180) / Math.PI
    expect(rampDeg).toBeCloseTo(15, 0)
    // Two BUMPS per HUB, flush against the HUB's side face.
    const hub = REBUILT.elements.find((element) => element.kind === 'hub' && element.team === 'red')!
    const bumps = REBUILT.elements.filter(
      (element) => element.kind === 'bump' && element.team === 'red',
    )
    expect(bumps).toHaveLength(2)
    for (const bump of bumps) {
      // The BUMP is centred on the HUB along the drive-over axis, so the ramp
      // faces the ALLIANCE ZONE on one side and the CENTER LINE on the other.
      expect(bump.x).toBeCloseTo(hub.x, 6)
      // Its inner edge is 20.39 in off the CENTER LINE, 3.11 in clear of the HUB.
      expect(Math.abs(bump.z) - bump.size[2] / 2).toBeCloseTo(0.518, 3)
    }
  })

  it('builds the TRENCH as a 50.34 x 22.25 in underpass under a 40.25 in arm', () => {
    expect(TRENCH_SIZE_M[0]).toBeCloseTo(1.1938, 3) // 47.00 in deep
    expect(TRENCH_SIZE_M[1]).toBeCloseTo(1.0224, 3) // 40.25 in tall
    expect(TRENCH_SIZE_M[2]).toBeCloseTo(1.6675, 3) // 65.65 in across
    expect(TRENCH_CLEAR_WIDTH_M).toBeCloseTo(1.2786, 3) // 50.34 in
    expect(TRENCH_CLEAR_HEIGHT_M).toBeCloseTo(0.5652, 3) // 22.25 in
    // The arm reaches from the BUMP out past the long guardrail; the CAD leaves
    // the TRENCH's inner leg a few centimetres clear of the BUMP's outer edge.
    expect(TRENCH_Z_M + TRENCH_SIZE_M[2] / 2).toBeGreaterThan(REBUILT.field.widthM / 2)
    const bumpOuter = BUMP_Z_M + BUMP_SIZE_M[2] / 2
    expect(TRENCH_Z_M - TRENCH_SIZE_M[2] / 2).toBeGreaterThanOrEqual(bumpOuter)
    expect(TRENCH_Z_M - TRENCH_SIZE_M[2] / 2 - bumpOuter).toBeLessThan(0.1)
  })

  it('gates the guardrails and marks the carpet in 2 in tape', () => {
    // 20 in of clear polycarbonate, broken by FOUR 38 in gates (§5.2) — two in
    // each long side, so a gate list of four positions would double the field's
    // gate count and break the sealed barrier twice as often as the real one.
    expect(GUARDRAIL.heightM).toBeCloseTo(0.508, 3)
    expect(GUARDRAIL.gateWidthM).toBeCloseTo(0.9652, 3)
    expect(GUARDRAIL.gatesPerSide).toBe(2)
    expect(GUARDRAIL.gateCentersM).toHaveLength(GUARDRAIL.gatesPerSide)
    expect(GUARDRAIL.gateCount).toBe(GUARDRAIL.gateCentersM.length * 2)
    expect(GUARDRAIL.gateCount).toBe(4)
    for (const gate of GUARDRAIL.gateCentersM) {
      expect(Math.abs(gate)).toBeLessThan(REBUILT.field.lengthM / 2)
      // Each gate clears the HUB/TRENCH envelope at |x| = 3.05 .. 4.24 m, so a
      // gate never opens into a portal or the HUB's own footprint.
      expect(Math.abs(gate) < 3.0 || Math.abs(gate) > 4.3).toBe(true)
    }

    // Every field line is 2 in gaffer tape; the HUMAN STARTING LINE sits 24 in
    // off the ALLIANCE WALL (§5.3).
    expect(MARKINGS.tapeWidthM).toBeCloseTo(0.0508, 4)
    expect(MARKINGS.humanStartingLineM).toBeCloseTo(0.6096, 4)

    // Driver station: 36.8 in base, 42 in clear panel, sponsor panel top 42.9 in.
    expect(DRIVER_STATION.baseM).toBeCloseTo(0.9347, 3)
    expect(DRIVER_STATION.panelM).toBeCloseTo(1.0668, 3)
    expect(DRIVER_STATION.sponsorTopM).toBeCloseTo(1.0897, 3)
  })

  it('stacks the driver stations either side of the TOWER, turned 180 between ends', () => {
    // §5.8: the TOWER is integrated into each ALLIANCE WALL between DRIVER
    // STATION 2 and DRIVER STATION 3.
    expect(DRIVER_STATIONS_Z_M).toHaveLength(DRIVER_STATION.count)
    const halfWidth = REBUILT.field.widthM / 2
    const panelHalf = DRIVER_STATION.panelWidthM / 2
    const tower = REBUILT.elements.find((element) => element.kind === 'tower' && element.team === 'red')!
    const towerHalf = TOWER.widthM / 2

    // Station 2 and Station 3 flank the tower, and Station 1 sits beside Station 2.
    expect(DRIVER_STATIONS_Z_M[1] - panelHalf).toBeCloseTo(tower.z + towerHalf, 6)
    expect(DRIVER_STATIONS_Z_M[2] + panelHalf).toBeCloseTo(tower.z - towerHalf, 6)
    expect(DRIVER_STATIONS_Z_M[0] - DRIVER_STATIONS_Z_M[1]).toBeCloseTo(
      DRIVER_STATION.panelWidthM,
      6,
    )

    // Every 1.829 m sheet fits inside the 8.069 m wall, and Station 3 butts up
    // against the OUTPOST corner rather than floating in the middle.
    for (const station of DRIVER_STATIONS_Z_M) {
      expect(Math.abs(station) + panelHalf).toBeLessThanOrEqual(halfWidth)
    }
    const outpost = REBUILT.elements.find((element) => element.kind === 'outpost' && element.team === 'red')!
    expect(DRIVER_STATIONS_Z_M[2] - panelHalf).toBeCloseTo(outpost.z + outpost.size[2] / 2, 2)

    // The BLUE end is the same assembly turned 180 degrees: its tower, outpost
    // and stations are all negated, never reflected onto the same z as RED's.
    const blueTower = REBUILT.elements.find((element) => element.kind === 'tower' && element.team === 'blue')!
    const blueOutpost = REBUILT.elements.find((element) => element.kind === 'outpost' && element.team === 'blue')!
    expect(blueTower.z).toBeCloseTo(-tower.z, 6)
    expect(blueOutpost.z).toBeCloseTo(-outpost.z, 6)
    // All three |z| differ, so an end built by reflection instead of rotation
    // would put the stations, the timer and the sponsor panels in the wrong
    // order on one side of the field — visibly the defect this layout fixes.
    expect(new Set(DRIVER_STATIONS_Z_M.map((station) => Math.abs(station))).size).toBe(
      DRIVER_STATION.count,
    )
  })
})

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

    // Both alliance walls carry three clear sheets, and the BLUE set is the RED
    // set negated — a 180 degree turn rather than a mirror image. This is the
    // check that would have caught one end's stations sitting on the same z as
    // the other end's.
    const sheets: { x: number; z: number }[] = []
    field.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      if (!(object.geometry instanceof THREE.PlaneGeometry)) return
      const { x, y, z } = object.position
      if (Math.abs(y - 1.4681) > 0.02) return
      if (Math.abs(Math.abs(x) - (REBUILT.field.lengthM / 2 + 0.07 + 0.52)) > 0.02) return
      sheets.push({ x, z })
    })
    expect(sheets).toHaveLength(DRIVER_STATION.count * 2)
    const redSheets = sheets.filter((sheet) => sheet.x < 0).map((sheet) => sheet.z)
    const blueSheets = sheets.filter((sheet) => sheet.x > 0).map((sheet) => sheet.z)
    expect(blueSheets).toHaveLength(DRIVER_STATION.count)
    for (const station of DRIVER_STATIONS_Z_M) {
      expect(redSheets.some((z) => Math.abs(z - station) < 1e-6)).toBe(true)
      expect(blueSheets.some((z) => Math.abs(z + station) < 1e-6)).toBe(true)
    }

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
