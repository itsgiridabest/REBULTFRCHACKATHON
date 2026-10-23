import * as THREE from 'three'
import type { RobotSpec, TeamId } from './types'
import { TEAM_COLORS } from './field'

export interface RobotMesh {
  group: THREE.Group
  /** Animate steering modules, wheel spin and chassis roll. */
  updateMotion: (dt: number, forwardSpeed: number, rightSpeed: number, omega: number) => void
  /** Animate the intake roller, flywheels, hood angle and turret. */
  updateMechanism: (
    dt: number,
    shooterRpm: number,
    hoodAngleRad?: number,
    turretYaw?: number,
  ) => void
  setEstop: (active: boolean) => void
  dispose: () => void
}

interface Module {
  steer: THREE.Group
  spin: THREE.Group
  x: number
  z: number
  angle: number
}

const WHEEL_RADIUS = 0.075

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

/**
 * Original low-poly REBUILT-style robot: swerve modules with visible steering,
 * bumper segments, a hopper cage, intake roller and a twin-flywheel shooter.
 * The model is independent from physics and control; optional licensed GLB
 * models can still be layered on top in a later version.
 */
export function createRobotMesh(spec: RobotSpec, team: TeamId): RobotMesh {
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const accentColor = TEAM_COLORS[team]

  const chassis = new THREE.MeshStandardMaterial({
    color: spec.chassisColor,
    roughness: 0.42,
    metalness: 0.55,
  })
  const accent = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.4,
    metalness: 0.2,
  })
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c242b, roughness: 0.65, metalness: 0.35 })
  const plate = new THREE.MeshStandardMaterial({ color: 0x5b6773, roughness: 0.5, metalness: 0.5 })
  const tyre = new THREE.MeshStandardMaterial({ color: 0x0d1114, roughness: 0.95, metalness: 0 })
  const rim = new THREE.MeshStandardMaterial({ color: 0xc3ccd4, roughness: 0.32, metalness: 0.85 })
  const polycarbonate = new THREE.MeshStandardMaterial({
    color: 0xb7d8e8,
    roughness: 0.12,
    metalness: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const ledMaterial = new THREE.MeshBasicMaterial({ color: accentColor })
  const headlight = new THREE.MeshBasicMaterial({ color: 0xfff3cf })
  const screen = new THREE.MeshBasicMaterial({ color: 0x2bd4ff })
  const white = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.7, metalness: 0.05 })

  const width = spec.widthM
  const length = spec.lengthM
  const bumperThickness = 0.062

  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // Chassis stack: belly pan, frame rails, top deck and electronics.
  add(body, new THREE.BoxGeometry(width * 0.84, 0.16, length * 0.84), dark, 0, -0.04, 0)
  add(body, new THREE.BoxGeometry(width * 0.9, 0.055, length * 0.9), chassis, 0, 0.06, 0)
  for (const x of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(0.045, 0.1, length * 0.92), plate, x * (width * 0.42), 0.01, 0)
  }
  add(body, new THREE.BoxGeometry(width * 0.62, 0.035, length * 0.46), plate, 0, 0.11, 0.03)
  add(body, new THREE.BoxGeometry(0.2, 0.11, 0.14), dark, -0.14, 0.085, 0.16)
  add(body, new THREE.BoxGeometry(0.16, 0.075, 0.1), screen, 0.12, 0.1, 0.17)
  add(body, new THREE.BoxGeometry(0.09, 0.12, 0.09), dark, 0.26, 0.09, 0.06)

  // Bumpers, segmented so the corners read like real welded bumper sections.
  for (const side of [-1, 1] as const) {
    for (const segment of [-0.24, 0.24]) {
      add(
        body,
        new THREE.BoxGeometry(width * 0.48, 0.105, bumperThickness),
        accent,
        segment,
        -0.055,
        side * (length / 2),
      )
      add(
        body,
        new THREE.BoxGeometry(bumperThickness, 0.105, length * 0.48),
        accent,
        side * (width / 2),
        -0.055,
        segment,
      )
    }
  }
  // Front and rear number plates.
  add(body, new THREE.BoxGeometry(0.24, 0.12, 0.012), white, 0, -0.05, length / 2 + 0.035)
  add(body, new THREE.BoxGeometry(0.2, 0.08, 0.014), dark, 0, -0.05, length / 2 + 0.043)
  add(body, new THREE.BoxGeometry(0.2, 0.1, 0.012), white, 0, -0.02, -length / 2 - 0.035)

  const modules: Module[] = []
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const x = sx * (width / 2 - 0.02)
      const z = sz * (length / 2 - 0.12)
      const module = new THREE.Group()
      module.position.set(x, -0.03, z)
      body.add(module)

      add(module, new THREE.BoxGeometry(0.1, 0.04, 0.14), plate, 0, 0.09, 0)
      add(module, new THREE.CylinderGeometry(0.052, 0.052, 0.1, 10), dark, 0, 0.03, 0)
      add(module, new THREE.CylinderGeometry(0.032, 0.032, 0.11, 10), rim, 0, 0.045, 0)

      const steer = new THREE.Group()
      steer.position.y = -0.02
      module.add(steer)
      add(steer, new THREE.BoxGeometry(0.065, 0.055, 0.085), plate, 0, -0.02, 0)

      const spin = new THREE.Group()
      spin.position.y = -0.055
      steer.add(spin)
      const wheel = add(spin, new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.058, 14), tyre, 0, 0, 0)
      wheel.rotation.z = Math.PI / 2
      const hub = add(spin, new THREE.CylinderGeometry(0.034, 0.034, 0.062, 8), rim, 0, 0, 0)
      hub.rotation.z = Math.PI / 2
      const tread = add(spin, new THREE.BoxGeometry(0.062, 0.009, 0.02), plate, 0, WHEEL_RADIUS - 0.002, 0)
      tread.castShadow = false

      modules.push({ steer, spin, x, z, angle: 0 })
    }
  }

  // Intake at the front: side plates, roller and belts.
  for (const sx of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(0.028, 0.16, 0.24), plate, sx * (width * 0.43), -0.07, length / 2 - 0.06)
  }
  const intakeRoller = new THREE.Group()
  intakeRoller.position.set(0, -0.13, length / 2 + 0.03)
  body.add(intakeRoller)
  const roller = add(
    intakeRoller,
    new THREE.CylinderGeometry(0.038, 0.038, width * 0.78, 10),
    accent,
    0,
    0,
    0,
  )
  roller.rotation.z = Math.PI / 2
  const rollerMarker = add(
    intakeRoller,
    new THREE.BoxGeometry(width * 0.7, 0.012, 0.012),
    dark,
    0,
    0.038,
    0,
  )
  rollerMarker.castShadow = false
  for (const sx of [-1, 1] as const) {
    const belt = add(body, new THREE.BoxGeometry(0.02, 0.02, 0.2), dark, sx * 0.16, -0.11, length / 2 - 0.03)
    belt.rotation.x = 0.25
  }

  // Rear hopper cage: open top so stored FUEL is visible. Big hoppers (dumper,
  // turret) get taller sides and a retention net, like the real 30-50 FUEL bots.
  const hopperX = width * 0.34
  const hopperZ = -length * 0.14
  const hopperFloor = 0.16
  const hopperHeight = spec.fuelCapacity >= 30 ? 0.36 : 0.24
  add(body, new THREE.BoxGeometry(hopperX * 2, 0.02, length * 0.38), plate, 0, hopperFloor, hopperZ)
  for (const sx of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(0.026, hopperHeight, length * 0.38), polycarbonate, sx * hopperX, hopperFloor + hopperHeight / 2, hopperZ)
    add(body, new THREE.BoxGeometry(0.02, 0.03, length * 0.38), accent, sx * hopperX, hopperFloor + hopperHeight, hopperZ)
  }
  add(body, new THREE.BoxGeometry(hopperX * 2, hopperHeight, 0.026), polycarbonate, 0, hopperFloor + hopperHeight / 2, hopperZ - length * 0.19)
  add(body, new THREE.BoxGeometry(hopperX * 2, hopperHeight - 0.02, 0.026), accent, 0, hopperFloor + hopperHeight / 2, hopperZ + length * 0.19)
  if (spec.fuelCapacity >= 30) {
    const net = add(
      body,
      new THREE.BoxGeometry(hopperX * 2, 0.006, length * 0.38),
      dark,
      0,
      hopperFloor + hopperHeight + 0.02,
      hopperZ,
    )
    net.castShadow = false
  }

  // Shooter: twin flywheels and a hood on a turret bearing, or on the rear deck.
  const turret = spec.turret
  const shooterPivot = new THREE.Group()
  if (turret) {
    // Sits above the hopper rim so the bearing clears the cage.
    shooterPivot.position.set(0, 0.56, -length * 0.06)
    body.add(shooterPivot)
    // Bearing stack: the launcher rotates above the chassis.
    add(shooterPivot, new THREE.CylinderGeometry(0.15, 0.17, 0.03, 16), plate, 0, -0.06, 0)
    add(shooterPivot, new THREE.CylinderGeometry(0.115, 0.115, 0.07, 16), rim, 0, -0.02, 0)
    for (const sx of [-1, 1] as const) {
      add(shooterPivot, new THREE.BoxGeometry(0.02, 0.17, 0.22), accent, sx * 0.14, 0.07, -0.02)
    }
  } else {
    shooterPivot.position.set(0, 0.22, -length * 0.3)
    body.add(shooterPivot)
  }

  const flywheelSpins: THREE.Group[] = []
  for (const sx of [-1, 1] as const) {
    const spin = new THREE.Group()
    spin.position.set(sx * 0.075, turret ? 0.05 : 0, turret ? 0.01 : 0)
    shooterPivot.add(spin)
    const flywheel = add(
      spin,
      new THREE.CylinderGeometry(0.055, 0.055, 0.035, 12),
      rim,
      0,
      0,
      0,
    )
    flywheel.rotation.z = Math.PI / 2
    const spoke = add(spin, new THREE.BoxGeometry(0.09, 0.008, 0.012), dark, 0, 0.04, 0)
    spoke.castShadow = false
    flywheelSpins.push(spin)
  }
  if (!turret && spec.fuelCapacity >= 30) {
    // Wide drum shooter spanning most of the robot width.
    const drum = add(
      shooterPivot,
      new THREE.CylinderGeometry(0.075, 0.075, width * 0.62, 14),
      rim,
      0,
      0.05,
      0.02,
    )
    drum.rotation.z = Math.PI / 2
    add(shooterPivot, new THREE.BoxGeometry(width * 0.66, 0.02, 0.2), accent, 0, 0.14, 0.03)
  }
  const hoodPivot = new THREE.Group()
  hoodPivot.position.set(0, turret ? 0.13 : 0.07, turret ? 0.03 : length * 0.09)
  shooterPivot.add(hoodPivot)
  add(hoodPivot, new THREE.BoxGeometry(0.3, 0.02, 0.24), accent, 0, 0, 0)
  hoodPivot.rotation.x = -0.42
  let hoodTilt = 0.42
  let turretAngle = 0
  if (!turret) add(body, new THREE.BoxGeometry(0.34, 0.06, 0.04), dark, 0, 0.25, -length * 0.3)

  // LED rails and headlight.
  for (const sx of [-1, 1] as const) {
    const rail = add(body, new THREE.BoxGeometry(0.014, 0.02, length * 0.52), ledMaterial, sx * (width / 2 + 0.004), 0.03, 0.02)
    rail.castShadow = false
  }
  add(body, new THREE.BoxGeometry(width * 0.42, 0.028, 0.014), headlight, 0, 0.045, length / 2 + 0.04)
  add(body, new THREE.CylinderGeometry(0.007, 0.007, 0.22, 5), dark, -width * 0.4, 0.22, -length * 0.38)
  add(body, new THREE.SphereGeometry(0.013, 6, 5), ledMaterial, -width * 0.4, 0.34, -length * 0.38)
  add(body, new THREE.BoxGeometry(0.16, 0.045, 0.014), accent, 0, 0.03, -length / 2 - 0.04)

  let estop = false
  let blink = 0
  let roll = 0

  const updateMechanism = (
    dt: number,
    shooterRpm: number,
    hoodAngleRad?: number,
    turretYaw?: number,
  ) => {
    intakeRoller.rotation.x -= dt * 18
    for (const spin of flywheelSpins) {
      spin.rotation.x -= dt * 62 * Math.max(0, Math.min(1, shooterRpm))
    }
    if (turret && turretYaw !== undefined) {
      turretAngle += (turretYaw - turretAngle) * Math.min(1, dt * 12)
      shooterPivot.rotation.y = turretAngle
    }
    // The hood pitches to the solved launch angle, so a lob looks like a lob.
    if (hoodAngleRad !== undefined) {
      const target = Math.max(0.2, Math.min(1.45, hoodAngleRad))
      hoodTilt += (target - hoodTilt) * Math.min(1, dt * 9)
      hoodPivot.rotation.x = -hoodTilt
    }
  }

  const updateMotion = (dt: number, forwardSpeed: number, rightSpeed: number, omega: number) => {
    const swerve = spec.drivetrain === 'swerve'
    const halfTrack = width / 2
    for (const module of modules) {
      // Velocity of this corner = translation + omega x r.
      const moduleRight = rightSpeed + omega * module.z
      const moduleForward = forwardSpeed - omega * module.x
      let wheelSpeed: number
      if (swerve) {
        if (Math.hypot(moduleForward, moduleRight) > 0.05) {
          const target = Math.atan2(moduleRight, moduleForward)
          module.angle += wrapAngle(target - module.angle) * Math.min(1, dt * 14)
        }
        module.steer.rotation.y = module.angle
        wheelSpeed = moduleForward * Math.cos(module.angle) + moduleRight * Math.sin(module.angle)
      } else {
        const sideSpeed = module.x > 0 ? forwardSpeed + omega * halfTrack : forwardSpeed - omega * halfTrack
        wheelSpeed = sideSpeed
      }
      module.spin.rotation.x -= (wheelSpeed / WHEEL_RADIUS) * dt
    }

    // Chassis roll under lateral load, eased so it never looks twitchy.
    const targetRoll = THREE.MathUtils.clamp(-omega * 0.018 - rightSpeed * 0.006, -0.03, 0.03)
    roll += (targetRoll - roll) * Math.min(1, dt * 9)
    body.rotation.z = roll

    if (estop) {
      blink += dt
      const on = Math.sin(blink * 18) > 0
      ledMaterial.color.setHex(on ? 0xff2d3f : 0x3a0a10)
    }
  }

  const setEstop = (active: boolean) => {
    estop = active
    blink = 0
    if (!active) ledMaterial.color.setHex(accentColor)
  }

  const dispose = () => {
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()
        const mats = Array.isArray(object.material) ? object.material : [object.material]
        for (const mat of mats) mat.dispose()
      }
    })
  }

  return { group, updateMotion, updateMechanism, setEstop, dispose }
}
