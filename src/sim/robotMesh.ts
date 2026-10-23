import * as THREE from 'three'
import type { RobotSpec, TeamId } from './types'
import { TEAM_COLORS } from './field'

export interface RobotMesh {
  group: THREE.Group
  dispose: () => void
}

/**
 * The visual model is intentionally independent from physics and control.
 * It uses simple, reusable primitives; optional licensed GLB models are layered
 * on top of this placeholder in later versions.
 */
export function createRobotMesh(spec: RobotSpec, team: TeamId): RobotMesh {
  const group = new THREE.Group()
  const accentColor = TEAM_COLORS[team]

  const chassis = new THREE.MeshLambertMaterial({ color: spec.chassisColor })
  const accent = new THREE.MeshLambertMaterial({ color: accentColor })
  const dark = new THREE.MeshLambertMaterial({ color: 0x232b33 })
  const tyre = new THREE.MeshLambertMaterial({ color: 0x14181c })
  const rim = new THREE.MeshLambertMaterial({ color: 0x9aa7b4 })
  const light = new THREE.MeshBasicMaterial({ color: 0xfff4c2 })

  const width = spec.widthM
  const length = spec.lengthM
  const bumperThickness = 0.055

  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }

  // Chassis and top plate.
  add(new THREE.BoxGeometry(width * 0.82, 0.24, length * 0.82), chassis, 0, -0.02, 0)
  add(new THREE.BoxGeometry(width * 0.6, 0.035, length * 0.6), dark, 0, 0.12, -0.04)

  // Bumpers on all four sides so the front and rear read clearly.
  add(
    new THREE.BoxGeometry(width + bumperThickness * 2, 0.1, bumperThickness),
    accent,
    0,
    -0.06,
    length / 2,
  )
  add(
    new THREE.BoxGeometry(width + bumperThickness * 2, 0.1, bumperThickness),
    accent,
    0,
    -0.06,
    -length / 2,
  )
  add(
    new THREE.BoxGeometry(bumperThickness, 0.1, length + bumperThickness * 2),
    accent,
    width / 2,
    -0.06,
    0,
  )
  add(
    new THREE.BoxGeometry(bumperThickness, 0.1, length + bumperThickness * 2),
    accent,
    -width / 2,
    -0.06,
    0,
  )

  // Four wheels / swerve modules.
  const wheelGeometry = new THREE.CylinderGeometry(0.075, 0.075, 0.062, 12)
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const wheel = add(
        wheelGeometry,
        tyre,
        x * (width / 2 - 0.015),
        -0.085,
        z * (length / 2 - 0.11),
      )
      wheel.rotation.z = Math.PI / 2
      add(
        new THREE.BoxGeometry(0.09, 0.09, 0.09),
        spec.drivetrain === 'swerve' ? rim : dark,
        x * (width / 2 - 0.03),
        -0.02,
        z * (length / 2 - 0.11),
      )
    }
  }

  // Front light bar and rear marker lights make orientation readable.
  add(new THREE.BoxGeometry(0.3, 0.035, 0.015), light, 0, 0.045, length / 2 + 0.03)
  add(new THREE.BoxGeometry(0.16, 0.045, 0.02), accent, -0.25, 0.02, -length / 2 - 0.035)
  add(new THREE.BoxGeometry(0.16, 0.045, 0.02), accent, 0.25, 0.02, -length / 2 - 0.035)

  // Rear antenna flag: a simple orientation cue visible above the robot.
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 6), dark, -width / 2 + 0.06, 0.31, -length / 2 + 0.06)
  add(
    new THREE.BoxGeometry(0.01, 0.16, 0.2),
    accent,
    -width / 2 + 0.06,
    0.55,
    -length / 2 + 0.16,
  )

  // Intake mouth and roller at the front.
  add(new THREE.BoxGeometry(width * 0.76, 0.06, 0.09), dark, 0, -0.13, length / 2 + 0.03)
  const roller = add(
    new THREE.CylinderGeometry(0.04, 0.04, width * 0.7, 10),
    accent,
    0,
    -0.15,
    length / 2 + 0.06,
  )
  roller.rotation.z = Math.PI / 2

  // Angled launcher tube (visual only; FUEL launch is handled by the game logic).
  const launcher = add(
    new THREE.CylinderGeometry(0.065, 0.085, 0.34, 10, 1, true),
    accent,
    0,
    0.12,
    0.06,
  )
  launcher.rotation.x = Math.PI / 3
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10), dark, 0, 0.2, 0.18)

  const dispose = () => {
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()
        const mats = Array.isArray(object.material) ? object.material : [object.material]
        for (const mat of mats) mat.dispose()
      }
    })
  }

  return { group, dispose }
}
