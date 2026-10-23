import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import type { TeamId } from './types'
import type { HubLightState } from './presentation'

export const TEAM_COLORS: Record<TeamId, number> = { red: 0xff3b4d, blue: 0x3d7bff }
const TEAM_DEEP: Record<TeamId, number> = { red: 0x8e1522, blue: 0x163c96 }
const ALUMINIUM = 0xa3b0bb
const GRAPHITE = 0x262f38
const CARBON = 0x11171d

const WHITE = new THREE.Color(0xf2f7fa)
const OFF_COLOR = new THREE.Color(0x394450)

function noiseTexture(): THREE.DataTexture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  let state = 0x9e3779b9
  for (let i = 0; i < size * size; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const speck = 148 + ((state >>> 24) % 58)
    data[i * 4] = speck
    data[i * 4 + 1] = speck + 2
    data[i * 4 + 2] = speck + 5
    data[i * 4 + 3] = 255
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(28, 14)
  texture.anisotropy = 4
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function glowTexture(): THREE.DataTexture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size * 2 - 1
      const ny = (y + 0.5) / size * 2 - 1
      const distance = Math.min(1, Math.hypot(nx, ny))
      const alpha = Math.pow(1 - distance, 2.4)
      const index = (y * size + x) * 4
      data[index] = 255
      data[index + 1] = 255
      data[index + 2] = 255
      data[index + 3] = Math.round(alpha * 255)
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function addBox(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function addPlane(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  d: number,
  x: number,
  z: number,
  y = 0.014,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, y, z)
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function wedgeGeometry(depth: number, height: number, width: number): THREE.BufferGeometry {
  const hd = depth / 2
  const hw = width / 2
  const positions = [
    -hd, 0, -hw, 0, height, -hw, 0, height, hw,
    -hd, 0, -hw, 0, height, hw, -hd, 0, hw,
    hd, 0, hw, 0, height, hw, 0, height, -hw,
    hd, 0, hw, 0, height, -hw, hd, 0, -hw,
    -hd, 0, -hw, hd, 0, -hw, 0, height, -hw,
    -hd, 0, hw, 0, height, hw, hd, 0, hw,
    -hd, 0, -hw, -hd, 0, hw, hd, 0, hw,
    -hd, 0, -hw, hd, 0, hw, hd, 0, -hw,
  ]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** Top deck of a HUB: a square plate with the hexagonal FUEL opening cut out. */
function hubTopPlate(width: number, depth: number, openingRadius: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(-width / 2, -depth / 2)
  shape.lineTo(width / 2, -depth / 2)
  shape.lineTo(width / 2, depth / 2)
  shape.lineTo(-width / 2, depth / 2)
  shape.closePath()
  const hole = new THREE.Path()
  for (let i = 0; i < 6; i += 1) {
    const angle = Math.PI / 6 + (i * Math.PI) / 3
    const x = Math.cos(angle) * openingRadius
    const y = Math.sin(angle) * openingRadius
    if (i === 0) hole.moveTo(x, y)
    else hole.lineTo(x, y)
  }
  hole.closePath()
  shape.holes.push(hole)
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.11,
    bevelEnabled: false,
    curveSegments: 6,
  })
}

interface HubVisual {
  team: TeamId
  bars: THREE.MeshBasicMaterial[]
  glows: THREE.SpriteMaterial[]
  light: THREE.PointLight
  ring: THREE.MeshBasicMaterial
  shock: THREE.Mesh
  shockMaterial: THREE.MeshBasicMaterial
  state: HubLightState
  pulse: number
  baseColor: THREE.Color
}

export interface FieldOptions {
  /** Scoring-distance band per alliance, painted on the carpet. */
  shootingBands?: Partial<Record<TeamId, { minM: number; maxM: number }>>
}

export interface FieldBuild {
  group: THREE.Group
  grid: THREE.Group
  setHubActive: (team: TeamId, active: boolean) => void
  setHubState: (team: TeamId, state: HubLightState) => void
  pulseHub: (team: TeamId) => void
  update: (dt: number, elapsed: number) => void
  setGridVisible: (visible: boolean) => void
  dispose: () => void
}

export function buildField(
  world: RAPIER.World,
  scene: THREE.Scene,
  game: GameDefinition,
  options: FieldOptions = {},
): FieldBuild {
  const group = new THREE.Group()
  scene.add(group)

  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const basicMaterials = new Map<string, THREE.MeshBasicMaterial>()
  const material = (
    color: number,
    roughness = 0.72,
    metalness = 0.08,
    opacity = 1,
    emissive = 0,
  ) => {
    const key = `${color}:${roughness}:${metalness}:${opacity}:${emissive}`
    let mat = materials.get(key)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1,
        emissive,
        emissiveIntensity: emissive ? 0.9 : 0,
      })
      materials.set(key, mat)
    }
    return mat
  }
  const basic = (color: number, opacity = 1) => {
    const key = `${color}:${opacity}`
    let mat = basicMaterials.get(key)
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1,
      })
      basicMaterials.set(key, mat)
    }
    return mat
  }

  const addCollider = (
    hx: number,
    hy: number,
    hz: number,
    x: number,
    y: number,
    z: number,
    friction = 0.7,
    restitution = 0.05,
  ) => {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setFriction(friction)
        .setRestitution(restitution),
      ground,
    )
  }

  const halfLength = game.field.lengthM / 2
  const halfWidth = game.field.widthM / 2

  // ---------------------------------------------------------------------------
  // Arena shell: dark floor, carpet, haze and the surrounding stands.
  // ---------------------------------------------------------------------------
  const arenaFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(64, 48),
    material(0x0a0f14, 0.95, 0.05),
  )
  arenaFloor.rotation.x = -Math.PI / 2
  arenaFloor.position.y = -0.04
  arenaFloor.receiveShadow = true
  group.add(arenaFloor)

  const carpetTexture = noiseTexture()
  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(game.field.lengthM, game.field.widthM),
    new THREE.MeshStandardMaterial({
      color: 0x5a646d,
      map: carpetTexture,
      roughness: 0.98,
      metalness: 0.02,
    }),
  )
  carpet.rotation.x = -Math.PI / 2
  carpet.receiveShadow = true
  group.add(carpet)
  addCollider(halfLength + 2, 0.05, halfWidth + 2, 0, -0.05, 0, 0.9, 0.02)

  for (const [team, x] of [
    ['red', -halfLength + 2.015],
    ['blue', halfLength - 2.015],
  ] as const) {
    const tint = new THREE.Mesh(
      new THREE.PlaneGeometry(4.03, game.field.widthM),
      new THREE.MeshBasicMaterial({
        color: TEAM_COLORS[team],
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
      }),
    )
    tint.rotation.x = -Math.PI / 2
    tint.position.set(x, 0.008, 0)
    group.add(tint)
  }

  // Field tape: center line, robot starting lines and neutral-zone hashes.
  const tape = material(0xdde7ed, 1, 0.02)
  addPlane(group, tape, 0.055, game.field.widthM, 0, 0)
  for (const [team, x] of [
    ['red', -halfLength + 4.03],
    ['blue', halfLength - 4.03],
  ] as const) {
    addPlane(group, material(TEAM_COLORS[team], 0.9, 0.05), 0.095, game.field.widthM, x, 0)
  }
  for (const x of [-6.2, -2.1, 2.1, 6.2]) {
    for (const z of [-halfWidth + 0.45, halfWidth - 0.45]) {
      addPlane(group, material(0xcdd8df, 0.95, 0.02), 0.5, 0.04, x, z)
    }
  }

  // Development grid (1 m cells), hidden during normal play.
  const grid = new THREE.Group()
  const gridPositions: number[] = []
  for (let x = -Math.floor(halfLength); x <= Math.floor(halfLength); x += 1) {
    gridPositions.push(x, 0.024, -halfWidth, x, 0.024, halfWidth)
  }
  for (let z = -Math.floor(halfWidth); z <= Math.floor(halfWidth); z += 1) {
    gridPositions.push(-halfLength, 0.024, z, halfLength, 0.024, z)
  }
  const gridGeometry = new THREE.BufferGeometry()
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3))
  grid.add(
    new THREE.LineSegments(
      gridGeometry,
      new THREE.LineBasicMaterial({ color: 0x8fc6e8, transparent: true, opacity: 0.16 }),
    ),
  )
  grid.visible = false
  group.add(grid)

  // ---------------------------------------------------------------------------
  // Guardrails: 20 in clear polycarbonate between aluminium rails.
  // ---------------------------------------------------------------------------
  const railMaterial = material(ALUMINIUM, 0.32, 0.85)
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0xc8e3f2,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  for (const side of [-1, 1] as const) {
    const z = side * (halfWidth + 0.07)
    addBox(group, railMaterial, game.field.lengthM + 0.5, 0.06, 0.1, 0, 0.03, z)
    addBox(group, railMaterial, game.field.lengthM + 0.5, 0.052, 0.1, 0, 0.53, z)
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(game.field.lengthM, 0.47), glassMaterial)
    panel.position.set(0, 0.28, z)
    group.add(panel)
    for (let x = -halfLength; x <= halfLength + 0.01; x += 1.85) {
      addBox(group, railMaterial, 0.06, 0.5, 0.1, x, 0.28, z)
    }
    addCollider(halfLength + 0.15, 0.35, 0.07, 0, 0.35, z, 0.4, 0.15)
  }

  // ---------------------------------------------------------------------------
  // Alliance walls, TOWER walls and driver stations behind each end.
  // ---------------------------------------------------------------------------
  for (const team of ['red', 'blue'] as const) {
    const x = (team === 'red' ? -1 : 1) * (halfLength + 0.07)
    const outward = team === 'red' ? -1 : 1
    addBox(group, material(CARBON, 0.6, 0.3), 0.12, 1.05, game.field.widthM, x, 0.525, 0)
    addBox(group, material(TEAM_COLORS[team], 0.45, 0.35), 0.15, 0.075, game.field.widthM, x, 1.03, 0)
    addCollider(0.08, 0.6, halfWidth + 0.1, x, 0.6, 0, 0.5, 0.08)

    for (const stationZ of [-2.85, -0.95, 1.0]) {
      const sx = x + outward * 0.52
      addBox(group, material(0x4b555f, 0.5, 0.6), 0.5, 0.94, 1.72, sx, 0.47, stationZ)
      const clear = new THREE.Mesh(
        new THREE.PlaneGeometry(1.72, 0.86),
        glassMaterial,
      )
      clear.rotation.y = Math.PI / 2
      clear.position.set(sx, 1.38, stationZ)
      group.add(clear)
      addBox(group, railMaterial, 0.06, 0.06, 1.78, sx, 1.82, stationZ)
      // Operator console shelf and monitor.
      addBox(group, material(0x2c353e, 0.55, 0.5), 0.36, 0.05, 1.7, sx + outward * 0.34, 1.02, stationZ)
      const screen = addBox(group, basic(0x2bd4ff), 0.03, 0.3, 0.52, sx + outward * 0.52, 1.22, stationZ)
      screen.rotation.y = 0
      // Team sign mounted on the field-facing side of the alliance wall.
      addBox(group, material(0xe8eef2, 1, 0.02), 0.04, 0.32, 1.42, x - outward * 0.09, 0.76, stationZ)
      addBox(group, material(TEAM_COLORS[team], 0.4, 0.3), 0.05, 0.05, 1.42, x - outward * 0.09, 0.95, stationZ)
      // LED stack: two alliance lights and an amber E-stop light.
      for (const [index, color] of [
        [0, TEAM_COLORS[team]],
        [1, TEAM_COLORS[team]],
        [2, 0xffb347],
      ] as const) {
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), basic(color))
        led.position.set(sx - outward * 0.05, 2.0 - index * 0.11, stationZ)
        group.add(led)
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Stands, crowd and overhead truss. Everything stays outside the glass.
  // ---------------------------------------------------------------------------
  const crowdGeometry = new THREE.BoxGeometry(0.32, 0.28, 0.24)
  const crowdMaterial = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })
  const crowdColors = [0x2a3742, 0x46525c, 0xd8dee3, 0xc0393f, 0x315fa8, 0xe0b23c]
  const rows = 6
  const columns = 44
  const crowd = new THREE.InstancedMesh(crowdGeometry, crowdMaterial, rows * columns * 2)
  const dummy = new THREE.Object3D()
  const crowdColor = new THREE.Color()
  let crowdIndex = 0
  let seed = 0x5eed1234
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < rows; row += 1) {
      const z = side * (halfWidth + 1.65 + row * 0.62)
      const y = 0.5 + row * 0.33
      addBox(group, material(0x182028, 0.9, 0.1), 20, 0.32, 0.62, 0, y - 0.16, z)
      for (let column = 0; column < columns; column += 1) {
        dummy.position.set(-9.2 + column * 0.43 + (random() - 0.5) * 0.1, y + 0.16, z)
        dummy.scale.setScalar(0.85 + random() * 0.3)
        dummy.updateMatrix()
        crowd.setMatrixAt(crowdIndex, dummy.matrix)
        crowdColor.setHex(crowdColors[Math.floor(random() * crowdColors.length)] ?? 0x2a3742)
        crowd.setColorAt(crowdIndex, crowdColor)
        crowdIndex += 1
      }
    }
    addBox(group, material(0x10161c, 0.95, 0.05), 21, 2.6, 0.25, 0, 1.6, side * (halfWidth + 5.55))
  }
  crowd.receiveShadow = true
  crowd.instanceMatrix.needsUpdate = true
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true
  group.add(crowd)

  for (const z of [-3.45, 3.45]) {
    addBox(group, material(0x1c242c, 0.55, 0.6), 19.5, 0.16, 0.16, 0, 6.9, z)
  }
  for (let x = -8; x <= 8; x += 4) {
    addBox(group, material(0x1c242c, 0.55, 0.6), 0.14, 0.14, 6.9, x, 6.9, 0)
    for (const z of [-1.7, 1.7]) {
      addBox(group, material(0x28323b, 0.5, 0.55), 0.5, 0.18, 0.32, x, 6.78, z)
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.24), basic(0xdff3ff))
      lamp.rotation.x = Math.PI / 2
      lamp.position.set(x, 6.68, z)
      group.add(lamp)
    }
  }

  // ---------------------------------------------------------------------------
  // Game elements.
  // ---------------------------------------------------------------------------
  const hubVisuals = new Map<TeamId, HubVisual>()
  const glow = glowTexture()

  const buildHub = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [w, h, d] = el.size
    const openingRadius = game.hub.openingRadiusM
    const towardNeutral = el.x < 0 ? 1 : -1
    const wall = material(GRAPHITE, 0.55, 0.35)
    const trim = material(TEAM_COLORS[team], 0.4, 0.35, 1, TEAM_DEEP[team])
    const thickness = 0.07

    addBox(group, wall, thickness, h - 0.11, d, el.x - (w / 2 - thickness / 2), (h - 0.11) / 2, el.z)
    addBox(group, wall, thickness, h - 0.11, d, el.x + (w / 2 - thickness / 2), (h - 0.11) / 2, el.z)
    addBox(group, wall, w - thickness * 2, h - 0.11, thickness, el.x, (h - 0.11) / 2, el.z - (d / 2 - thickness / 2))
    addBox(group, wall, w - thickness * 2, h - 0.11, thickness, el.x, (h - 0.11) / 2, el.z + (d / 2 - thickness / 2))

    addCollider(thickness / 2, (h - 0.11) / 2, d / 2, el.x - (w / 2 - thickness / 2), (h - 0.11) / 2, el.z)
    addCollider(thickness / 2, (h - 0.11) / 2, d / 2, el.x + (w / 2 - thickness / 2), (h - 0.11) / 2, el.z)
    addCollider(w / 2 - thickness, (h - 0.11) / 2, thickness / 2, el.x, (h - 0.11) / 2, el.z - (d / 2 - thickness / 2))
    addCollider(w / 2 - thickness, (h - 0.11) / 2, thickness / 2, el.x, (h - 0.11) / 2, el.z + (d / 2 - thickness / 2))

    // Team trim bands.
    for (const y of [0.22, h - 0.28]) {
      addBox(group, trim, w + 0.02, 0.055, 0.035, el.x, y, el.z - d / 2 - 0.018)
      addBox(group, trim, w + 0.02, 0.055, 0.035, el.x, y, el.z + d / 2 + 0.018)
      addBox(group, trim, 0.035, 0.055, d, el.x - w / 2 - 0.018, y, el.z)
      addBox(group, trim, 0.035, 0.055, d, el.x + w / 2 + 0.018, y, el.z)
    }

    // Top deck with the hexagonal opening.
    const plate = new THREE.Mesh(
      hubTopPlate(w, d, openingRadius + 0.01),
      material(0x39434d, 0.5, 0.4),
    )
    plate.rotation.x = -Math.PI / 2
    plate.position.set(el.x, h - 0.11, el.z)
    plate.castShadow = true
    plate.receiveShadow = true
    group.add(plate)

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(openingRadius + 0.015, 0.022, 6, 6),
      trim,
    )
    rim.rotation.x = -Math.PI / 2
    rim.position.set(el.x, h + 0.01, el.z)
    group.add(rim)

    // Physics rim around the opening.
    const rimThickness = 0.065
    const rimHeight = 0.16
    const rimY = h + rimHeight / 2 - 0.08
    addCollider(rimThickness / 2, rimHeight / 2, d / 2, el.x - (w / 2 - rimThickness / 2), rimY, el.z)
    addCollider(rimThickness / 2, rimHeight / 2, d / 2, el.x + (w / 2 - rimThickness / 2), rimY, el.z)
    addCollider(w / 2 - rimThickness, rimHeight / 2, rimThickness / 2, el.x, rimY, el.z - (d / 2 - rimThickness / 2))
    addCollider(w / 2 - rimThickness, rimHeight / 2, rimThickness / 2, el.x, rimY, el.z + (d / 2 - rimThickness / 2))

    // Rear net and four base exits facing the neutral zone.
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.86, h - 0.42),
      new THREE.MeshStandardMaterial({
        color: 0x0c1116,
        roughness: 1,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      }),
    )
    net.rotation.y = Math.PI / 2
    net.position.set(el.x - towardNeutral * (w / 2 + 0.005), h / 2 - 0.04, el.z)
    group.add(net)

    for (const zOffset of [-0.42, -0.14, 0.14, 0.42]) {
      addBox(
        group,
        material(0x080b0e, 1, 0.1),
        0.045,
        0.3,
        0.2,
        el.x + towardNeutral * (w / 2 + 0.02),
        0.18,
        el.z + zOffset,
      )
      const glowStrip = addBox(
        group,
        basic(0xffc62e),
        0.02,
        0.05,
        0.16,
        el.x + towardNeutral * (w / 2 + 0.045),
        0.08,
        el.z + zOffset,
      )
      glowStrip.castShadow = false
    }

    // AprilTags: two per face, as on the real HUB.
    const tagWhite = material(0xf4f7f8, 0.9, 0)
    const tagBlack = material(0x0b0f12, 0.9, 0)
    const addTag = (
      tagX: number,
      tagY: number,
      tagZ: number,
      rotationY: number,
    ) => {
      const nx = Math.sin(rotationY) * 0.006
      const nz = Math.cos(rotationY) * 0.006
      const back = addBox(group, tagWhite, 0.17, 0.17, 0.012, tagX, tagY, tagZ)
      back.rotation.y = rotationY
      back.castShadow = false
      const inner = addBox(group, tagBlack, 0.115, 0.115, 0.008, tagX + nx, tagY, tagZ + nz)
      inner.rotation.y = rotationY
      inner.castShadow = false
    }
    for (const face of [-1, 1] as const) {
      for (const offset of [-0.27, 0.27]) {
        addTag(el.x + offset, 1.12, el.z + face * (d / 2 + 0.012), face > 0 ? 0 : Math.PI)
        addTag(el.x + face * (w / 2 + 0.012), 1.12, el.z + offset, face > 0 ? Math.PI / 2 : -Math.PI / 2)
      }
    }

    // DMX light bars along the top angles, one material per bar.
    const bars: THREE.MeshBasicMaterial[] = []
    const glows: THREE.SpriteMaterial[] = []
    const barHeight = h + 0.1
    const barPositions: [number, number, number, number, number, number][] = [
      [w + 0.04, 0.05, 0.07, 0, barHeight, -d / 2 - 0.035],
      [w + 0.04, 0.05, 0.07, 0, barHeight, d / 2 + 0.035],
      [0.07, 0.05, d + 0.04, -w / 2 - 0.035, barHeight, 0],
      [0.07, 0.05, d + 0.04, w / 2 + 0.035, barHeight, 0],
    ]
    for (const [bw, bh, bd, ox, oy, oz] of barPositions) {
      const barMaterial = new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team] })
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), barMaterial)
      bar.position.set(el.x + ox, oy, el.z + oz)
      bar.castShadow = false
      group.add(bar)
      bars.push(barMaterial)

      const glowMaterial = new THREE.SpriteMaterial({
        map: glow,
        color: TEAM_COLORS[team],
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const sprite = new THREE.Sprite(glowMaterial)
      sprite.position.set(el.x + ox, oy + 0.03, el.z + oz)
      sprite.scale.set(1.9, 1.4, 1)
      group.add(sprite)
      glows.push(glowMaterial)
    }

    const stateLight = new THREE.PointLight(TEAM_COLORS[team], 7, 7.5, 2)
    stateLight.position.set(el.x, h + 0.5, el.z)
    group.add(stateLight)

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.02, 6, 40), ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(el.x, h + 0.14, el.z)
    group.add(ring)

    const shockMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const shock = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.045, 8, 44), shockMaterial)
    shock.rotation.x = -Math.PI / 2
    shock.position.set(el.x, h + 0.16, el.z)
    group.add(shock)

    hubVisuals.set(team, {
      team,
      bars,
      glows,
      light: stateLight,
      ring: ringMaterial,
      shock,
      shockMaterial,
      state: 'off',
      pulse: 0,
      baseColor: new THREE.Color(TEAM_COLORS[team]),
    })
  }

  const buildTower = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const trim = material(TEAM_COLORS[team], 0.38, 0.35, 1, TEAM_DEEP[team])
    const metal = material(0x4d5862, 0.4, 0.65)
    const towardField = el.x < 0 ? 1 : -1

    addBox(group, material(0x3a444e, 0.45, 0.55), 0.99, 0.05, 1.148, el.x, 0.03, el.z)
    addCollider(0.495, 0.05, 0.574, el.x, 0.05, el.z, 0.6, 0.1)

    for (const dz of [-0.41, 0.41]) {
      addBox(group, trim, 0.084, 1.831, 0.089, el.x, 0.965, el.z + dz)
      addCollider(0.042, 0.915, 0.045, el.x, 0.915, el.z + dz, 0.5, 0.1)
      // Upright LED strip.
      const led = addBox(group, basic(TEAM_COLORS[team]), 0.02, 1.7, 0.03, el.x + towardField * 0.045, 0.96, el.z + dz)
      led.castShadow = false
    }
    for (const y of [0.686, 1.143, 1.6]) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.9, 10), trim)
      rung.rotation.x = Math.PI / 2
      rung.position.set(el.x, y, el.z)
      rung.castShadow = true
      group.add(rung)
      for (const dz of [-0.45, 0.45]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), metal)
        cap.rotation.x = Math.PI / 2
        cap.position.set(el.x, y, el.z + dz)
        group.add(cap)
      }
    }
    // Tower wall and support struts.
    addBox(group, material(0x1c242b, 0.65, 0.25), 0.075, 1.988, 1.251, el.x - towardField * 0.54, 0.994, el.z)
    addCollider(0.04, 0.994, 0.62, el.x - towardField * 0.54, 0.994, el.z, 0.5, 0.1)
    for (const y of [0.8, 1.02]) {
      addBox(group, metal, 0.06, 0.045, 0.78, el.x - towardField * 0.27, y, el.z)
    }
    addBox(group, material(0xf4f7f8, 0.9, 0), 0.02, 0.2, 0.2, el.x - towardField * 0.585, 0.56, el.z)
    addBox(group, material(0x0b0f12, 0.9, 0), 0.01, 0.13, 0.13, el.x - towardField * 0.6, 0.56, el.z)

    // Docking zone on the carpet.
    const zoneMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
    })
    const zone = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2), zoneMaterial)
    zone.rotation.x = -Math.PI / 2
    zone.position.set(el.x + towardField * 1.05, 0.02, el.z)
    group.add(zone)
    for (const dz of [-0.6, 0.6]) {
      addPlane(group, basic(TEAM_COLORS[team], 0.65), 1.5, 0.035, el.x + towardField * 1.05, el.z + dz, 0.022)
    }
  }

  const buildDepot = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [w, , d] = el.size
    addBox(group, material(0x2c353d, 0.8, 0.25), w, 0.025, d, el.x, 0.012, el.z)
    const barrier = 0.076
    for (const [bw, bd, ox, oz] of [
      [w, barrier, 0, d / 2],
      [w, barrier, 0, -d / 2],
      [barrier, d, w / 2, 0],
      [barrier, d, -w / 2, 0],
    ] as const) {
      addBox(group, material(0x5d6a75, 0.4, 0.7), bw, 0.045, bd, el.x + ox, 0.034, el.z + oz)
      addBox(group, basic(TEAM_COLORS[team]), bw * 0.96, 0.012, 0.01, el.x + ox, 0.058, el.z + oz + Math.sign(oz) * 0.036)
    }
  }

  const buildBump = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [depth, height, width] = el.size
    const mesh = new THREE.Mesh(
      wedgeGeometry(depth, height, width),
      material(TEAM_COLORS[team], 0.85, 0.05),
    )
    mesh.position.set(el.x, 0, el.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    addBox(group, material(0xd7e2e9, 0.95, 0.02), depth * 0.24, 0.012, width * 0.97, el.x, height + 0.008, el.z)
    for (const side of [-1, 1] as const) {
      addBox(group, material(0x1f2a33, 0.7, 0.4), depth, height * 0.9, 0.04, el.x, height * 0.45, el.z + side * (width / 2 + 0.02))
    }

    const hd = depth / 2
    const hw = width / 2
    const points = new Float32Array([
      -hd, 0, -hw, hd, 0, -hw, 0, height, -hw,
      -hd, 0, hw, hd, 0, hw, 0, height, hw,
    ])
    const desc = RAPIER.ColliderDesc.convexHull(points)
    if (desc) {
      world.createCollider(
        desc.setTranslation(el.x, 0, el.z).setFriction(0.75).setRestitution(0.05),
        ground,
      )
    }
  }

  const buildOutpost = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [w, h, d] = el.size
    const inward = el.x < 0 ? 1 : -1
    addBox(group, material(0x232d36, 0.6, 0.3), w, h, d, el.x, h / 2, el.z)
    addCollider(w / 2, h / 2, d / 2, el.x, h / 2, el.z, 0.6, 0.1)
    addBox(group, material(TEAM_COLORS[team], 0.4, 0.35, 1, TEAM_DEEP[team]), w + 0.03, 0.1, d + 0.03, el.x, h - 0.12, el.z)

    // 15 degree chute facing the field, plus the low corral opening.
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.76), material(0x37434d, 0.45, 0.4))
    chute.rotation.z = inward * (15 * Math.PI) / 180
    chute.position.set(el.x + inward * 0.55, h * 0.66, el.z)
    chute.castShadow = true
    group.add(chute)
    addBox(group, material(0x070b0e, 1, 0.1), 0.04, 0.18, 0.7, el.x + inward * (w / 2 + 0.01), h * 0.72, el.z)
    addBox(group, basic(0xf2c230), 0.02, 0.14, 0.62, el.x + inward * (w / 2 + 0.035), h * 0.72, el.z)
    addBox(group, material(0x070b0e, 1, 0.1), 0.04, 0.17, 0.72, el.x + inward * (w / 2 + 0.01), 0.13, el.z)
    for (const dz of [-0.5, 0.5]) {
      addBox(group, glassMaterial, 0.02, 0.21, 0.5, el.x + inward * 0.45, 0.105, el.z + dz)
    }
    addBox(group, material(0xf4f7f8, 0.9, 0), 0.02, 0.2, 0.2, el.x + inward * (w / 2 + 0.02), 0.56, el.z)
    addBox(group, material(0x0b0f12, 0.9, 0), 0.01, 0.13, 0.13, el.x + inward * (w / 2 + 0.035), 0.56, el.z)
  }

  const buildTrench = (el: FieldElement) => {
    const [w, h, d] = el.size
    const legThickness = 0.08
    const underpassHeight = 0.565
    const armHeight = h - underpassHeight
    const metal = material(0x4a545e, 0.45, 0.6)
    for (const side of [-1, 1] as const) {
      const z = el.z + side * (d / 2 - legThickness / 2)
      addBox(group, metal, w, h, legThickness, el.x, h / 2, z)
      addCollider(w / 2, h / 2, legThickness / 2, el.x, h / 2, z)
    }
    addBox(group, metal, w, armHeight, d - legThickness * 2, el.x, underpassHeight + armHeight / 2, el.z)
    addBox(group, material(0x2b343d, 0.5, 0.4), w + 0.02, 0.04, d, el.x, h + 0.02, el.z)
    addCollider(w / 2, armHeight / 2, (d - legThickness * 2) / 2, el.x, underpassHeight + armHeight / 2, el.z)
    // Diagonal truss across the arm.
    for (let i = 0; i < 4; i += 1) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.035), metal)
      brace.position.set(el.x - w / 2 + 0.2 + i * (w - 0.4) / 3, (underpassHeight + h) / 2, el.z + (d / 2 - legThickness) - 0.02)
      brace.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.5
      group.add(brace)
    }
    const team = el.team === 'neutral' ? 'red' : el.team
    addBox(group, basic(TEAM_COLORS[team]), w * 0.92, 0.03, 0.03, el.x, h + 0.05, el.z - (d / 2 - legThickness))
    addBox(group, material(0xf4f7f8, 0.9, 0), 0.2, 0.2, 0.02, el.x, 0.89, el.z + (d / 2 - legThickness + 0.02))
    addBox(group, material(0x0b0f12, 0.9, 0), 0.13, 0.13, 0.01, el.x, 0.89, el.z + (d / 2 - legThickness + 0.035))
  }

  for (const element of game.elements) {
    switch (element.kind) {
      case 'hub':
        buildHub(element)
        break
      case 'tower':
        buildTower(element)
        break
      case 'depot':
        buildDepot(element)
        break
      case 'bump':
        buildBump(element)
        break
      case 'outpost':
        buildOutpost(element)
        break
      case 'trench':
        buildTrench(element)
        break
    }
  }

  // ---------------------------------------------------------------------------
  // Scoring bands: the distance ring a robot can legally lob FUEL into its HUB
  // from, clipped to the carpet. This is a simulator aid, not a field marking.
  // ---------------------------------------------------------------------------
  for (const [team, band] of Object.entries(options.shootingBands ?? {}) as Array<
    [TeamId, { minM: number; maxM: number } | undefined]
  >) {
    const hub = game.elements.find((element) => element.kind === 'hub' && element.team === team)
    if (!hub || !band || band.maxM <= band.minM) continue
    const segments = 144
    const positions: number[] = []
    const edge = 0.09
    const inside = (x: number, z: number) =>
      Math.abs(x) <= halfLength - edge && Math.abs(z) <= halfWidth - edge
    const step = (Math.PI * 2) / segments
    for (let i = 0; i < segments; i += 1) {
      const a0 = i * step
      const a1 = a0 + step
      const x0 = hub.x + Math.cos(a0) * band.minM
      const z0 = hub.z + Math.sin(a0) * band.minM
      const x1 = hub.x + Math.cos(a1) * band.minM
      const z1 = hub.z + Math.sin(a1) * band.minM
      const x2 = hub.x + Math.cos(a1) * band.maxM
      const z2 = hub.z + Math.sin(a1) * band.maxM
      const x3 = hub.x + Math.cos(a0) * band.maxM
      const z3 = hub.z + Math.sin(a0) * band.maxM
      if (![x0, x1, x2, x3].every((x, index) => inside(x, [z0, z1, z2, z3][index]!))) {
        continue
      }
      positions.push(
        x0, 0.011, z0,
        x1, 0.011, z1,
        x2, 0.011, z2,
        x0, 0.011, z0,
        x2, 0.011, z2,
        x3, 0.011, z3,
      )
    }
    if (positions.length === 0) continue
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    const fill = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: TEAM_COLORS[team],
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    fill.renderOrder = 1
    group.add(fill)

    // Thin boundary rings at the minimum and maximum scoring distance.
    for (const radius of [band.minM, band.maxM]) {
      const points: THREE.Vector3[] = []
      for (let i = 0; i <= segments; i += 1) {
        const angle = (i / segments) * Math.PI * 2
        const x = hub.x + Math.cos(angle) * radius
        const z = hub.z + Math.sin(angle) * radius
        if (inside(x, z)) points.push(new THREE.Vector3(x, 0.012, z))
        else if (points.length > 1) break
        else points.length = 0
      }
      if (points.length < 2) continue
      const ring = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({
          color: TEAM_COLORS[team],
          transparent: true,
          opacity: 0.3,
        }),
      )
      ring.renderOrder = 2
      group.add(ring)
    }
  }

  const setHubState = (team: TeamId, state: HubLightState) => {
    const hub = hubVisuals.get(team)
    if (hub) hub.state = state
  }

  const pulseHub = (team: TeamId) => {
    const hub = hubVisuals.get(team)
    if (hub) hub.pulse = 1
  }

  const update = (dt: number, elapsed: number) => {
    for (const hub of hubVisuals.values()) {
      const warningPhase = 0.45 + 0.55 * ((Math.sin(elapsed * 10) + 1) / 2)
      let opacity = 0.9
      let color = hub.baseColor
      if (hub.state === 'warning') {
        opacity = warningPhase
      } else if (hub.state === 'chase') {
        opacity = 1
      } else if (hub.state === 'off') {
        opacity = 0.18
        color = OFF_COLOR
      }
      hub.bars.forEach((bar, index) => {
        if (hub.state === 'chase') {
          // White chase along the bars: the real field's "inactive in Shift 1" cue.
          const chase = (Math.floor(elapsed * 6) + index) % 2 === 0
          bar.color.copy(chase ? WHITE : hub.baseColor)
          bar.opacity = 1
        } else {
          bar.color.copy(color)
          bar.opacity = opacity
        }
        bar.transparent = bar.opacity < 1
        bar.depthWrite = bar.opacity >= 1
      })
      for (const glowMaterial of hub.glows) {
        glowMaterial.color.copy(hub.state === 'chase' ? WHITE : hub.baseColor)
        glowMaterial.opacity =
          hub.state === 'off' ? 0 : hub.state === 'warning' ? 0.18 + warningPhase * 0.42 : 0.55
      }
      hub.light.color.copy(hub.baseColor)
      hub.light.intensity =
        hub.state === 'off' ? 0.4 : hub.state === 'warning' ? 4 + warningPhase * 7 : 8
      hub.ring.color.copy(hub.baseColor)
      hub.ring.opacity =
        hub.state === 'off' ? 0.12 : hub.state === 'warning' ? 0.3 + warningPhase * 0.4 : 0.5

      if (hub.pulse > 0) {
        hub.pulse = Math.max(0, hub.pulse - dt / 0.9)
        const growth = 1 - hub.pulse
        hub.shock.scale.setScalar(0.8 + growth * 2.6)
        hub.shockMaterial.opacity = hub.pulse * 0.85
      } else {
        hub.shockMaterial.opacity = 0
        hub.shock.scale.setScalar(1)
      }
    }
  }

  const dispose = () => {
    scene.remove(group)
    group.traverse((object) => {
      if (
        object instanceof THREE.Mesh ||
        object instanceof THREE.Line ||
        object instanceof THREE.Sprite
      ) {
        object.geometry.dispose()
        const mats = Array.isArray(object.material) ? object.material : [object.material]
        for (const mat of mats) mat.dispose()
      }
    })
    for (const mat of materials.values()) mat.dispose()
    for (const mat of basicMaterials.values()) mat.dispose()
    glow.dispose()
    carpetTexture.dispose()
    glassMaterial.dispose()
  }

  return {
    group,
    grid,
    setHubActive: (team: TeamId, active: boolean) => setHubState(team, active ? 'active' : 'off'),
    setHubState,
    pulseHub,
    update,
    setGridVisible: (visible: boolean) => {
      grid.visible = visible
    },
    dispose,
  }
}
