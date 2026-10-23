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
/** Bumper covers are 5.9 in (0.15 m) tall in REBUILT-era rules. */
const BUMPER_HEIGHT = 0.15
const BUMPER_THICKNESS = 0.062

/**
 * Fictional team numbers for the three archetypes. Real bumpers carry white
 * Arabic numerals at least 3.75 in (0.095 m) tall in three locations about
 * 90 degrees apart (R412); this sim borrows the rule, not any team's number.
 */
const ROBOT_NUMBERS: Record<string, string> = {
  TURRET: '254',
  DUMPER: '973',
  CYCLER: '604',
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

/**
 * White bumper digits on a transparent canvas. Returns null under Node (tests)
 * where there is no 2D canvas to draw into, in which case the model simply has
 * plain bumpers.
 */
function numberMaterial(
  number: string,
): { material: THREE.MeshBasicMaterial; texture: THREE.Texture } | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const context = canvas.getContext('2d')
  if (!context) return null
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#ffffff'
  context.font = '700 78px "Arial Narrow", Arial, Helvetica, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(number, canvas.width / 2, canvas.height / 2 + 3)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  return { material, texture }
}

/**
 * Original low-poly REBUILT robot: a modular frame with swerve modules, a
 * segmented alliance bumper with numerals, an intake roller, a hopper cage and
 * either a rotating turret or a wide drum launcher. The model is independent
 * from physics and control; optional licensed GLB models can still be layered
 * on top in a later version.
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
    roughness: 0.46,
    metalness: 0.12,
    emissive: accentColor,
    emissiveIntensity: 0.06,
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
  const ledMaterial = new THREE.MeshBasicMaterial({ color: accentColor, toneMapped: false })
  const headlight = new THREE.MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false })
  const screen = new THREE.MeshBasicMaterial({ color: 0x2bd4ff, toneMapped: false })

  const width = spec.widthM
  const length = spec.lengthM
  const bumperThickness = BUMPER_THICKNESS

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

  // ---------------------------------------------------------------------------
  // Frame: belly pan, four rails, top deck and electronics.
  // ---------------------------------------------------------------------------
  add(body, new THREE.BoxGeometry(width * 0.86, 0.14, length * 0.86), dark, 0, -0.05, 0)
  for (const sx of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(0.04, 0.085, length * 0.9), plate, sx * (width * 0.42), 0.03, 0)
    add(body, new THREE.BoxGeometry(0.045, 0.09, length * 0.92), plate, sx * (width * 0.43), 0.01, 0)
  }
  for (const sz of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(width * 0.84, 0.08, 0.04), plate, 0, 0.03, sz * (length * 0.42))
  }
  // Top deck uses the archetype's chassis colour, so the three robots read
  // apart even before their mechanism or alliance colour is visible.
  add(body, new THREE.BoxGeometry(width * 0.64, 0.032, length * 0.44), chassis, 0, 0.105, 0.02)
  add(body, new THREE.CylinderGeometry(0.048, 0.048, 0.12, 10), dark, -width * 0.16, 0.09, length * 0.16)
  add(body, new THREE.BoxGeometry(0.19, 0.1, 0.15), dark, -0.14, 0.075, 0.14)
  add(body, new THREE.BoxGeometry(0.15, 0.07, 0.09), screen, 0.1, 0.1, 0.15)
  add(body, new THREE.BoxGeometry(0.075, 0.06, 0.075), dark, 0.24, 0.095, 0.05)
  for (const sx of [-1, 1] as const) {
    add(body, new THREE.BoxGeometry(0.022, 0.05, 0.05), plate, sx * (width * 0.3), 0.13, -length * 0.12)
  }

  // ---------------------------------------------------------------------------
  // Alliance bumpers: four faces, segmented corners, dark lower edge.
  // ---------------------------------------------------------------------------
  const bumperY = -0.045
  const bumperSegmentWidth = width * 0.47
  const bumperSegmentLength = length * 0.47
  const bumperZ = length / 2
  const bumperX = width / 2
  for (const side of [-1, 1] as const) {
    for (const segment of [-1, 1] as const) {
      add(
        body,
        new THREE.BoxGeometry(bumperSegmentWidth, BUMPER_HEIGHT, bumperThickness),
        accent,
        segment * (width * 0.235),
        bumperY,
        side * bumperZ,
      )
      add(
        body,
        new THREE.BoxGeometry(bumperThickness, BUMPER_HEIGHT, bumperSegmentLength),
        accent,
        side * bumperX,
        bumperY,
        segment * (length * 0.235),
      )
      // Dark lower lip of each bumper face, so the covers read as fabric panels.
      add(
        body,
        new THREE.BoxGeometry(bumperSegmentWidth * 0.96, 0.018, bumperThickness * 0.9),
        dark,
        segment * (width * 0.235),
        bumperY - BUMPER_HEIGHT / 2 + 0.008,
        side * bumperZ,
      )
      add(
        body,
        new THREE.BoxGeometry(bumperThickness * 0.9, 0.018, bumperSegmentLength * 0.96),
        dark,
        side * bumperX,
        bumperY - BUMPER_HEIGHT / 2 + 0.008,
        segment * (length * 0.235),
      )
    }
  }

  // White numerals on three faces, about 90 degrees apart (R412).
  const number = ROBOT_NUMBERS[spec.role.toUpperCase()] ?? '254'
  const numeral = numberMaterial(number)
  if (numeral) {
    const numeralGeometry = new THREE.PlaneGeometry(0.36, 0.135)
    const decal = (x: number, z: number, rotationY: number) => {
      const mesh = new THREE.Mesh(numeralGeometry, numeral.material)
      mesh.position.set(x, bumperY, z)
      mesh.rotation.y = rotationY
      mesh.renderOrder = 2
      body.add(mesh)
    }
    decal(0, bumperZ + bumperThickness / 2 + 0.003, 0)
    decal(-bumperX - bumperThickness / 2 - 0.003, 0, -Math.PI / 2)
    decal(bumperX + bumperThickness / 2 + 0.003, 0, Math.PI / 2)
  }

  // ---------------------------------------------------------------------------
  // Swerve modules: steering housing, wheel and tread blocks.
  // ---------------------------------------------------------------------------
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
      const wheel = add(
        spin,
        new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.058, 14),
        tyre,
        0,
        0,
        0,
      )
      wheel.rotation.z = Math.PI / 2
      const hub = add(spin, new THREE.CylinderGeometry(0.034, 0.034, 0.062, 8), rim, 0, 0, 0)
      hub.rotation.z = Math.PI / 2
      for (const tread of [-0.034, 0.034]) {
        const block = add(
          spin,
          new THREE.BoxGeometry(0.062, 0.009, 0.022),
          plate,
          tread,
          WHEEL_RADIUS - 0.002,
          0,
        )
        block.castShadow = false
      }

      modules.push({ steer, spin, x, z, angle: 0 })
    }
  }

  // ---------------------------------------------------------------------------
  // Front intake: polycarbonate side plates, roller and belts.
  // ---------------------------------------------------------------------------
  for (const sx of [-1, 1] as const) {
    const plateMesh = add(
      body,
      new THREE.BoxGeometry(0.022, 0.19, 0.26),
      polycarbonate,
      sx * (width * 0.44),
      -0.06,
      length / 2 - 0.05,
    )
    plateMesh.castShadow = false
  }
  const intakeRoller = new THREE.Group()
  intakeRoller.position.set(0, -0.12, length / 2 + 0.035)
  body.add(intakeRoller)
  const roller = add(
    intakeRoller,
    new THREE.CylinderGeometry(0.038, 0.038, width * 0.8, 10),
    accent,
    0,
    0,
    0,
  )
  roller.rotation.z = Math.PI / 2
  const rollerMarker = add(
    intakeRoller,
    new THREE.BoxGeometry(width * 0.72, 0.012, 0.012),
    dark,
    0,
    0.038,
    0,
  )
  rollerMarker.castShadow = false
  for (const sx of [-1, 1] as const) {
    const belt = add(body, new THREE.BoxGeometry(0.02, 0.02, 0.2), dark, sx * 0.16, -0.1, length / 2 - 0.03)
    belt.rotation.x = 0.25
  }

  // ---------------------------------------------------------------------------
  // Rear hopper cage: open top so stored FUEL stays visible.
  // ---------------------------------------------------------------------------
  const hopperX = width * 0.34
  const hopperZ = -length * 0.14
  const hopperFloor = 0.16
  const hopperHeight = spec.fuelCapacity >= 30 ? 0.36 : 0.24
  add(body, new THREE.BoxGeometry(hopperX * 2, 0.02, length * 0.38), plate, 0, hopperFloor, hopperZ)
  for (const sx of [-1, 1] as const) {
    const side = add(
      body,
      new THREE.BoxGeometry(0.026, hopperHeight, length * 0.38),
      polycarbonate,
      sx * hopperX,
      hopperFloor + hopperHeight / 2,
      hopperZ,
    )
    side.castShadow = false
    add(
      body,
      new THREE.BoxGeometry(0.02, 0.03, length * 0.38),
      accent,
      sx * hopperX,
      hopperFloor + hopperHeight,
      hopperZ,
    )
  }
  add(body, new THREE.BoxGeometry(hopperX * 2, hopperHeight, 0.026), polycarbonate, 0, hopperFloor + hopperHeight / 2, hopperZ - length * 0.19)
  add(body, new THREE.BoxGeometry(hopperX * 2, hopperHeight - 0.02, 0.026), accent, 0, hopperFloor + hopperHeight / 2, hopperZ + length * 0.19)
  add(body, new THREE.BoxGeometry(hopperX * 2, 0.03, length * 0.38), dark, 0, hopperFloor - 0.015, hopperZ)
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

  // ---------------------------------------------------------------------------
  // Launcher: rotating turret with twin flywheels, or a wide rear drum.
  // ---------------------------------------------------------------------------
  const turret = spec.turret
  const shooterPivot = new THREE.Group()
  if (turret) {
    shooterPivot.position.set(0, 0.56, -length * 0.06)
    body.add(shooterPivot)
    add(shooterPivot, new THREE.CylinderGeometry(0.15, 0.17, 0.03, 16), plate, 0, -0.06, 0)
    add(shooterPivot, new THREE.CylinderGeometry(0.115, 0.115, 0.07, 16), rim, 0, -0.02, 0)
    for (const sx of [-1, 1] as const) {
      add(shooterPivot, new THREE.BoxGeometry(0.02, 0.17, 0.22), accent, sx * 0.14, 0.07, -0.02)
    }
    add(shooterPivot, new THREE.BoxGeometry(0.3, 0.014, 0.02), plate, 0, 0.16, 0.06)
  } else {
    shooterPivot.position.set(0, 0.24, -length * 0.3)
    body.add(shooterPivot)
  }

  const flywheelSpins: THREE.Group[] = []
  for (const sx of [-1, 1] as const) {
    const spin = new THREE.Group()
    spin.position.set(sx * 0.075, turret ? 0.05 : 0, turret ? 0.01 : 0)
    shooterPivot.add(spin)
    const flywheel = add(spin, new THREE.CylinderGeometry(0.055, 0.055, 0.035, 12), rim, 0, 0, 0)
    flywheel.rotation.z = Math.PI / 2
    const spoke = add(spin, new THREE.BoxGeometry(0.09, 0.008, 0.012), dark, 0, 0.04, 0)
    spoke.castShadow = false
    flywheelSpins.push(spin)
  }
  if (!turret && spec.fuelCapacity >= 30) {
    const drum = add(
      shooterPivot,
      new THREE.CylinderGeometry(0.08, 0.08, width * 0.62, 16),
      rim,
      0,
      0.05,
      0.02,
    )
    drum.rotation.z = Math.PI / 2
    for (const sx of [-1, 1] as const) {
      add(
        shooterPivot,
        new THREE.BoxGeometry(0.024, 0.19, 0.24),
        accent,
        sx * (width * 0.33),
        0.06,
        0.02,
      )
    }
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

  // ---------------------------------------------------------------------------
  // Alliance identification: LED rails, rear accent panel, mast light.
  // ---------------------------------------------------------------------------
  for (const sx of [-1, 1] as const) {
    const rail = add(
      body,
      new THREE.BoxGeometry(0.014, 0.02, length * 0.52),
      ledMaterial,
      sx * (width / 2 + 0.037),
      0.02,
      0.02,
    )
    rail.castShadow = false
  }
  add(body, new THREE.BoxGeometry(width * 0.42, 0.028, 0.014), headlight, 0, 0.045, length / 2 + 0.04)
  add(body, new THREE.BoxGeometry(width * 0.5, 0.05, 0.014), accent, 0, 0.02, -length / 2 - 0.04)
  add(body, new THREE.CylinderGeometry(0.007, 0.007, 0.26, 5), dark, -width * 0.4, 0.24, -length * 0.38)
  const mastLight = add(
    body,
    new THREE.SphereGeometry(0.016, 8, 6),
    ledMaterial,
    -width * 0.4,
    0.38,
    -length * 0.38,
  )
  mastLight.castShadow = false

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
    if (numeral) {
      numeral.texture.dispose()
      numeral.material.dispose()
    }
  }

  return { group, updateMotion, updateMechanism, setEstop, dispose }
}
