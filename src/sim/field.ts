import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import {
  BUMP_LIP_M,
  TRENCH_CLEAR_HEIGHT_M,
  TRENCH_CLEAR_WIDTH_M,
} from '../game/rebuilt'
import { DRIVER_STATION, DRIVER_STATIONS_Z_M, GUARDRAIL, HUB, MARKINGS, ZONES } from '../game/fieldSpec'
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

/**
 * BUMP cross-section, GE-26100: a 0.61 in vertical lip at each edge, then a 15°
 * HDPE ramp rising to the 6.56 in crest on the centre line. 44.40 in deep and
 * 73.00 in wide, extruded along the field's cross axis.
 */
function bumpGeometry(
  depth: number,
  height: number,
  width: number,
  lip: number,
): THREE.BufferGeometry {
  const hd = depth / 2
  const shape = new THREE.Shape()
  shape.moveTo(-hd, 0)
  shape.lineTo(-hd, lip)
  shape.lineTo(0, height)
  shape.lineTo(hd, lip)
  shape.lineTo(hd, 0)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    curveSegments: 1,
  })
  geometry.translate(0, 0, -width / 2)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Yaw of the HUB's six clear funnel panels, in radians.
 *
 * The funnel is a six-panel polycarbonate cone whose flats face +-z, which puts
 * a panel JOINT — the longest point of the rim — on the +-x axis, i.e. pointing
 * at the CENTER LINE and at the ALLIANCE WALL. A six-segment cylinder from
 * three.js starts half a panel round from that, so the glass used to be drawn 30
 * degrees out of phase with the barrier it stands for: the rim's tallest point
 * facing the middle of the field was drawn as an open panel edge instead of the
 * corner that sits there in the CAD. Rotating the glass by half a panel puts
 * every glass corner back on a panel joint, so the lip that a shot from the
 * CENTER LINE hits is the one you can see.
 */
const FUNNEL_GLASS_YAW = -Math.PI / 6

/** Top deck of a HUB: a square plate with the hexagonal FUEL opening cut out. */
function hubTopPlate(width: number, depth: number, openingRadius: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(-width / 2, -depth / 2)
  shape.lineTo(width / 2, -depth / 2)
  shape.lineTo(width / 2, depth / 2)
  shape.lineTo(-width / 2, depth / 2)
  shape.closePath()
  const hole = new THREE.Path()
  // Cut in phase with the funnel: the plate's corners sit on the same joints as
  // the glass, which after `FUNNEL_GLASS_YAW` is on the +-x axis.
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3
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
  // Low-pile event carpet: neutral warm gray, never tinted with alliance color.
  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(game.field.lengthM, game.field.widthM),
    new THREE.MeshStandardMaterial({
      color: 0x77797a,
      map: carpetTexture,
      roughness: 0.98,
      metalness: 0.02,
    }),
  )
  carpet.rotation.x = -Math.PI / 2
  carpet.receiveShadow = true
  group.add(carpet)
  addCollider(halfLength + 2, 0.05, halfWidth + 2, 0, -0.05, 0, 0.9, 0.02)

  // Field markings are 2 in (0.051 m) gaffer tape on neutral carpet, exactly
  // as on the real field: a white CENTER LINE, red/blue ALLIANCE ZONE tape at
  // |x| = 167.00 in (158.60 in in from each ALLIANCE WALL), a white HUMAN
  // STARTING LINE 24 in off each wall and alliance-area boundary tape. No broad
  // alliance-colored floor zones.
  const TAPE = MARKINGS.tapeWidthM
  const tape = material(0xe4eaef, 1, 0.02)
  addPlane(group, tape, TAPE, game.field.widthM, 0, 0)
  for (const [team, x] of [
    ['red', -ZONES.allianceLineM],
    ['blue', ZONES.allianceLineM],
  ] as const) {
    addPlane(group, material(TEAM_COLORS[team], 0.9, 0.05), TAPE, game.field.widthM, x, 0)
  }
  // White HUMAN STARTING LINE, its near edge 24 in off each ALLIANCE WALL.
  for (const side of [-1, 1] as const) {
    addPlane(
      group,
      tape,
      TAPE,
      game.field.widthM - 0.5,
      side * (halfLength - MARKINGS.humanStartingLineM - TAPE / 2),
      0,
    )
  }
  for (const [team, side] of [
    ['red', -1],
    ['blue', 1],
  ] as const) {
    for (const edge of [-1, 1] as const) {
      // Alliance-area boundary tape, perpendicular to the driver stations.
      addPlane(
        group,
        material(TEAM_COLORS[team], 0.9, 0.05),
        1.55,
        TAPE,
        side * (halfLength - 0.9),
        edge * (halfWidth - 1.42),
      )
    }
  }
  for (const x of [-6.2, -2.1, 2.1, 6.2]) {
    for (const z of [-halfWidth + 0.45, halfWidth - 0.45]) {
      addPlane(group, tape, 0.5, 0.04, x, z)
    }
  }

  // Carpet is laid in rolls, so the floor has seams and a darker apron outside
  // the guardrails. Without them one giant plane reads as a video-game floor
  // rather than an event carpet.
  const seam = material(0x64686b, 1, 0.02)
  for (const x of [-6.9, -3.45, 3.45, 6.9]) {
    addPlane(group, seam, 0.022, game.field.widthM, x, 0, 0.0125)
  }
  for (const side of [-1, 1] as const) {
    addPlane(
      group,
      material(0x4b4f52, 1, 0.02),
      game.field.lengthM + 0.6,
      1.15,
      0,
      side * (halfWidth + 0.65),
      0.008,
    )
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
  // A pane of polycarbonate has a front and a back, and both are lit differently:
  // the front face catches the arena lights and shows a highlight, the back face
  // reads flat. Build every pane with its front turned toward the field, so the
  // two long guardrails and the two alliance walls match instead of one of each
  // pair sitting back-to-front. PlaneGeometry's front face is +z, so the yaw is
  // picked from the requested inward direction.
  const addPane = (
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
    normalX: -1 | 0 | 1,
    normalZ: -1 | 0 | 1,
  ): THREE.Mesh => {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), glassMaterial)
    pane.rotation.y =
      normalZ > 0 ? 0 : normalZ < 0 ? Math.PI : normalX > 0 ? Math.PI / 2 : -Math.PI / 2
    pane.position.set(x, y, z)
    group.add(pane)
    return pane
  }

  // 20 in (0.508 m) clear polycarbonate between aluminium rails, on posts, broken
  // by FOUR 38 in gates (manual §5.2), two in each long side. Gates are closed and
  // shielded during a match, so each one is a glazed, latched panel with a solid
  // collider: the rails, glass and colliders are built as spans between the gate
  // frames.
  const gateHalf = GUARDRAIL.gateWidthM / 2
  const railSpans: Array<[number, number]> = []
  {
    const openings = GUARDRAIL.gateCentersM
      .map((gate) => [gate - gateHalf, gate + gateHalf] as [number, number])
      .sort((a, b) => a[0] - b[0])
    let cursor = -halfLength - 0.25
    for (const [start, end] of openings) {
      if (start > cursor) railSpans.push([cursor, start])
      cursor = Math.max(cursor, end)
    }
    if (cursor < halfLength + 0.25) railSpans.push([cursor, halfLength + 0.25])
  }
  for (const side of [-1, 1] as const) {
    const z = side * (halfWidth + 0.07)
    for (const [start, end] of railSpans) {
      const span = end - start
      const mid = (start + end) / 2
      addBox(group, railMaterial, span, 0.056, 0.1, mid, 0.028, z)
      addBox(group, railMaterial, span, 0.05, 0.1, mid, 0.483, z)
      // Front face inward, so both long sides light the same way.
      addPane(span, 0.4, mid, 0.25, z, 0, side > 0 ? -1 : 1)
      addCollider(span / 2, 0.35, 0.07, mid, 0.35, z, 0.4, 0.15)
      for (let x = start + 0.5; x < end - 0.25; x += 1.85) {
        addBox(group, railMaterial, 0.055, 0.46, 0.1, x, 0.24, z)
      }
    }
    for (const gateX of GUARDRAIL.gateCentersM) {
      // Gate frame: a post at each edge, a top rail, a glazed shield and a latch.
      for (const edge of [-1, 1] as const) {
        addBox(group, railMaterial, 0.075, 0.55, 0.13, gateX + edge * gateHalf, 0.275, z)
      }
      addBox(group, railMaterial, GUARDRAIL.gateWidthM, 0.05, 0.13, gateX, 0.483, z)
      addPane(
        GUARDRAIL.gateWidthM - 0.07,
        0.38,
        gateX,
        0.25,
        z + side * 0.03,
        0,
        side > 0 ? -1 : 1,
      )
      for (const edge of [-1, 1] as const) {
        addBox(
          group,
          material(0x7f8b95, 0.35, 0.7),
          0.05,
          0.09,
          0.05,
          gateX + edge * (gateHalf - 0.07),
          0.42,
          z + side * 0.03,
        )
      }
      addBox(group, basic(0xf2c230), 0.05, 0.07, 0.03, gateX, 0.31, z + side * 0.05)
      // Closed for the match: the barrier stays sealed across the opening.
      addCollider(gateHalf, 0.35, 0.07, gateX, 0.35, z, 0.4, 0.15)
    }
  }

  // ---------------------------------------------------------------------------
  // Alliance walls, TOWER walls and driver stations behind each end.
  //
  // The two ends are one assembly turned 180 degrees, not mirrored. A mirrored
  // end still looks right in isolation, but it puts the three DRIVER STATIONS,
  // their sponsor panels and the match timer in the wrong order on one side of
  // the field, and it leaves that side's polycarbonate facing the wrong way. All
  // z values below are the RED end's; BLUE negates them.
  // ---------------------------------------------------------------------------
  for (const team of ['red', 'blue'] as const) {
    const x = (team === 'red' ? -1 : 1) * (halfLength + 0.07)
    const outward = team === 'red' ? -1 : 1
    /** +1 on the RED end, -1 on BLUE: the 180 degree turn of the whole assembly. */
    const turn = team === 'red' ? 1 : -1
    addBox(group, material(CARBON, 0.6, 0.3), 0.12, 1.05, game.field.widthM, x, 0.525, 0)
    addBox(group, material(TEAM_COLORS[team], 0.45, 0.35), 0.15, 0.075, game.field.widthM, x, 1.03, 0)
    addCollider(0.08, 0.6, halfWidth + 0.1, x, 0.6, 0, 0.5, 0.08)

    // Three DRIVER STATIONS per wall (§5.9): a 36.8 in (0.935 m) diamond-plate
    // base, a 42 x 72 in (1.067 x 1.829 m) clear sheet and a top rail, with the
    // TOWER between Station 2 and Station 3 (§5.8).
    const panelW = DRIVER_STATION.panelWidthM
    const panelY = DRIVER_STATION.baseM + DRIVER_STATION.panelM / 2
    for (const [station, stationZ] of DRIVER_STATIONS_Z_M.map((z) => z * turn).entries()) {
      const sx = x + outward * DRIVER_STATION.setbackM
      addBox(group, material(0x4b555f, 0.5, 0.6), 0.5, DRIVER_STATION.baseM, panelW, sx, DRIVER_STATION.baseM / 2, stationZ)
      // Clear sheet, front face toward the field on both ends.
      addPane(panelW, DRIVER_STATION.panelM, sx, panelY, stationZ, outward > 0 ? -1 : 1, 0)
      addBox(group, railMaterial, 0.06, 0.06, panelW + 0.06, sx, panelY + DRIVER_STATION.panelM / 2 + 0.03, stationZ)
      // Operator console shelf and monitor.
      addBox(group, material(0x2c353e, 0.55, 0.5), 0.36, 0.05, panelW - 0.08, sx + outward * 0.34, 1.02, stationZ)
      addBox(group, basic(0x2bd4ff), 0.03, 0.3, 0.52, sx + outward * 0.52, 1.22, stationZ)
      // Team sign mounted on the field-facing side of the alliance wall.
      addBox(group, material(0xe8eef2, 1, 0.02), 0.04, 0.32, panelW - 0.3, x - outward * 0.09, 0.76, stationZ)
      addBox(group, material(TEAM_COLORS[team], 0.4, 0.3), 0.05, 0.05, panelW - 0.3, x - outward * 0.09, 0.95, stationZ)
      // 6 in sponsor panel, its top 42.9 in above the carpet (§5.9.1).
      addBox(
        group,
        material(0x1b232b, 0.8, 0.15),
        0.05,
        DRIVER_STATION.sponsorPanelM,
        panelW,
        x - outward * 0.1,
        DRIVER_STATION.sponsorTopM - DRIVER_STATION.sponsorPanelM / 2,
        stationZ,
      )
      addBox(
        group,
        material(TEAM_COLORS[team], 0.5, 0.3),
        0.012,
        0.03,
        panelW - 0.2,
        x - outward * 0.128,
        DRIVER_STATION.sponsorTopM - 0.05,
        stationZ,
      )
      // Driver Station 2 carries the match timer.
      if (station === 1) {
        addBox(group, material(0x05080a, 1, 0.05), 0.03, 0.24, 0.46, sx - outward * 0.04, 1.72, stationZ)
        const timer = addBox(
          group,
          basic(0xffb347),
          0.014,
          0.16,
          0.36,
          sx - outward * 0.058,
          1.72,
          stationZ,
        )
        timer.castShadow = false
      }
      // LED stack: two alliance robot-status lights above an amber E-stop.
      for (const [index, color] of [
        [0, TEAM_COLORS[team]],
        [1, TEAM_COLORS[team]],
        [2, 0xffb347],
      ] as const) {
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), basic(color))
        led.position.set(sx - outward * 0.05, 2.16 - index * 0.11, stationZ)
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
    const [w, , d] = el.size
    const towardNeutral = el.x < 0 ? 1 : -1
    const wall = material(GRAPHITE, 0.55, 0.35)
    const trim = material(TEAM_COLORS[team], 0.4, 0.35, 1, TEAM_DEEP[team])
    const thickness = 0.07

    // GE-26300, measured from the CAD: the four walls top out at 50.12 in
    // (1.2730 m), a 39.83 in riser box carries the roof deck at 59.64 in
    // (1.5149 m), and the funnel rises from a 30 x 27 in throat at 56.44 in to
    // the 72.00 in (1.8288 m) rim. `el.size[1]` is that rim height.
    const wallH = HUB.wallHeightM
    const riserH = HUB.riserHeightM
    const riserW = HUB.riserWidthM
    const funnelBase = HUB.funnelBaseM
    const rimH = HUB.rimHeightM
    const apothem = HUB.openingApothemM
    // A regular hexagon measured across flats 2a has circumradius 2a / sqrt(3).
    const rimCircum = (apothem * 2) / Math.sqrt(3)
    const throatApothem = HUB.throatM[0] / 2 - 0.08
    const throatCircum = (throatApothem * 2) / Math.sqrt(3)

    addBox(group, wall, thickness, wallH, d, el.x - (w / 2 - thickness / 2), wallH / 2, el.z)
    addBox(group, wall, thickness, wallH, d, el.x + (w / 2 - thickness / 2), wallH / 2, el.z)
    addBox(group, wall, w - thickness * 2, wallH, thickness, el.x, wallH / 2, el.z - (d / 2 - thickness / 2))
    addBox(group, wall, w - thickness * 2, wallH, thickness, el.x, wallH / 2, el.z + (d / 2 - thickness / 2))

    addCollider(thickness / 2, wallH / 2, d / 2, el.x - (w / 2 - thickness / 2), wallH / 2, el.z)
    addCollider(thickness / 2, wallH / 2, d / 2, el.x + (w / 2 - thickness / 2), wallH / 2, el.z)
    addCollider(w / 2 - thickness, wallH / 2, thickness / 2, el.x, wallH / 2, el.z - (d / 2 - thickness / 2))
    addCollider(w / 2 - thickness, wallH / 2, thickness / 2, el.x, wallH / 2, el.z + (d / 2 - thickness / 2))

    // Riser box: 39.83 in square, from the wall top to the roof deck. The step-in
    // leaves the open slot all round the top of the walls that scored FUEL exits
    // through, so it is a gap in the collider too.
    for (const [sx, sz] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const px = el.x + sx * (riserW / 2 - thickness / 2)
      const pz = el.z + sz * (riserW / 2 - thickness / 2)
      const bw = sx === 0 ? riserW - thickness : thickness
      const bd = sx === 0 ? thickness : riserW
      addBox(group, wall, bw, riserH - wallH, bd, px, (wallH + riserH) / 2, pz)
      addCollider(bw / 2, (riserH - wallH) / 2, bd / 2, px, (wallH + riserH) / 2, pz)
    }

    // Team trim bands.
    for (const y of [0.22, wallH - 0.16]) {
      addBox(group, trim, w + 0.02, 0.055, 0.035, el.x, y, el.z - d / 2 - 0.018)
      addBox(group, trim, w + 0.02, 0.055, 0.035, el.x, y, el.z + d / 2 + 0.018)
      addBox(group, trim, 0.035, 0.055, d, el.x - w / 2 - 0.018, y, el.z)
      addBox(group, trim, 0.035, 0.055, d, el.x + w / 2 + 0.018, y, el.z)
    }

    // Vinyl wall panels proud of the frame, as on the real HUB skin.
    const panelMaterial = material(0x4d5a66, 0.62, 0.16)
    for (const face of [-1, 1] as const) {
      addBox(group, panelMaterial, w - 0.19, 0.9, 0.012, el.x, 0.68, el.z + face * (d / 2 + 0.007))
      addBox(group, panelMaterial, 0.012, 0.9, d - 0.19, el.x + face * (w / 2 + 0.007), 0.68, el.z)
    }

    // Roof deck at 59.64 in, with the funnel cut out of it. The hole matches the
    // funnel's base rather than the throat, so nothing sits over the opening.
    const plate = new THREE.Mesh(
      hubTopPlate(riserW, riserW, rimCircum * 0.92),
      material(0x39434d, 0.5, 0.4),
    )
    plate.rotation.x = -Math.PI / 2
    plate.position.set(el.x, riserH, el.z)
    plate.castShadow = true
    plate.receiveShadow = true
    group.add(plate)

    // The six-panel funnel: 41.932 in across flats at the 72.00 in rim, tapering
    // to the 30 x 27 in throat. A six-segment cylinder puts a flat on +-z, which
    // is how the CAD has it oriented; `FUNNEL_GLASS_YAW` spins the glass half a
    // panel so its corners land on the panel joints the colliders below use.
    // Clear polycarbonate, not a dark cone: the interior and the six-panel
    // construction read through it from the chase camera.
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(rimCircum, throatCircum, rimH - funnelBase, 6, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xdcecf6,
        roughness: 0.1,
        metalness: 0.06,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    funnel.position.set(el.x, (funnelBase + rimH) / 2, el.z)
    funnel.rotation.y = FUNNEL_GLASS_YAW
    funnel.castShadow = false
    group.add(funnel)

    // Aluminium edge extrusion at each of the six panel joints, so the clear
    // funnel still reads as six panels rather than a glass cone.
    const edgeMaterial = material(0x9aa7b2, 0.35, 0.75)
    const slant = new THREE.Vector3()
    const upAxis = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i < 6; i += 1) {
      // One extrusion on each joint of the rotated glass (see FUNNEL_GLASS_YAW).
      const phi = (i * Math.PI) / 3
      const baseX = el.x + Math.cos(phi) * throatCircum
      const baseZ = el.z + Math.sin(phi) * throatCircum
      const topX = el.x + Math.cos(phi) * rimCircum
      const topZ = el.z + Math.sin(phi) * rimCircum
      slant.set(topX - baseX, rimH - funnelBase, topZ - baseZ)
      const length = slant.length()
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.026, length, 0.026), edgeMaterial)
      edge.position.set((baseX + topX) / 2, (funnelBase + rimH) / 2, (baseZ + topZ) / 2)
      edge.quaternion.setFromUnitVectors(upAxis, slant.normalize())
      edge.castShadow = false
      group.add(edge)
    }

    // Hexagonal rim band, so the opening reads from the chase camera.
    const rimBand = new THREE.Mesh(
      new THREE.CylinderGeometry(rimCircum + 0.014, rimCircum + 0.014, 0.04, 6, 1, false),
      material(0x2b353f, 0.5, 0.5),
    )
    rimBand.position.set(el.x, rimH - 0.02, el.z)
    rimBand.rotation.y = FUNNEL_GLASS_YAW
    rimBand.castShadow = false
    group.add(rimBand)

    // Physics for the funnel: six panels around the opening, so a FUEL thrown
    // short bounces off the funnel instead of passing through it while the
    // middle stays open for scoring. Close to vertical is deliberate — a 13
    // degree lean changes nothing a robot can feel. The panels are in phase with
    // the glass, so the rim's corner faces the CENTER LINE, and each one is
    // sized off its own apothem so the six of them close the ring: sized off the
    // smaller scoring apothem they left a 4 cm notch at every corner.
    const panelThickness = 0.035
    // Sit the panels just outside the scoring radius, and stop them a little
    // below the rim, so a FUEL that clears the rim is never clipped by a collider
    // it cannot see.
    const panelApothem = apothem + 0.035
    const panelWidth = (panelApothem * 2) / Math.sqrt(3)
    const panelHeight = rimH - funnelBase - 0.09
    for (let i = 0; i < 6; i += 1) {
      const phi = Math.PI / 6 + (i * Math.PI) / 3
      const quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, Math.PI / 2 - phi, 0),
      )
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(panelWidth / 2, panelHeight / 2, panelThickness / 2)
          .setTranslation(
            el.x + Math.cos(phi) * panelApothem,
            funnelBase + panelHeight / 2,
            el.z + Math.sin(phi) * panelApothem,
          )
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
          .setFriction(0.4)
          .setRestitution(0.25),
        ground,
      )
    }

    // Rear net: aesthetic, hung on the net poles behind the HUB.
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.86, 1.5),
      new THREE.MeshStandardMaterial({
        color: 0x0c1116,
        roughness: 1,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      }),
    )
    net.rotation.y = Math.PI / 2
    net.position.set(el.x - towardNeutral * (w / 2 + 0.04), wallH + 0.5, el.z)
    group.add(net)

    // Scored FUEL leaves through the open slot between the wall top (50.12 in) and
    // the roof deck (59.64 in). The CAD carries a diffuser on all four faces there
    // (GE-26309..26311), so the slot runs all the way round with the counter's
    // amber light showing inside it.
    const slotHeight = riserH - wallH - 0.05
    const slotY = (wallH + riserH) / 2
    for (const face of [-1, 1] as const) {
      addBox(
        group,
        material(0x05080a, 1, 0.05),
        thickness * 1.3,
        slotHeight,
        w * 0.92,
        el.x + face * (w / 2 - thickness / 2),
        slotY,
        el.z,
      )
      addBox(
        group,
        material(0x05080a, 1, 0.05),
        w * 0.92,
        slotHeight,
        thickness * 1.3,
        el.x,
        slotY,
        el.z + face * (d / 2 - thickness / 2),
      )
    }
    for (const face of [-1, 1] as const) {
      for (const offset of [-0.4, -0.13, 0.13, 0.4]) {
        const glowStrip = addBox(
          group,
          basic(0xffc62e),
          0.012,
          0.05,
          0.16,
          el.x + face * (w / 2 - 0.02),
          slotY,
          el.z + offset,
        )
        glowStrip.castShadow = false
      }
    }

    // The four FUEL exits are at the BASE of the HUB on the NEUTRAL-ZONE face
    // (manual §5.4), where `fuel.ts` drops a processed piece back onto the carpet
    // at y = 0.34 m: a dark mouth with an amber lamp along its top edge.
    const exitFaceX = el.x + towardNeutral * (w / 2 + 0.008)
    for (const offset of [-0.42, -0.14, 0.14, 0.42]) {
      addBox(group, material(0x05080a, 1, 0.05), 0.016, 0.22, 0.3, exitFaceX, 0.2, el.z + offset)
      const lamp = addBox(
        group,
        basic(0xffc62e),
        0.012,
        0.035,
        0.24,
        exitFaceX + towardNeutral * 0.004,
        0.13,
        el.z + offset,
      )
      lamp.castShadow = false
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
        // Tag centers are 44.25 in (1.124 m) above the carpet.
        addTag(el.x + offset, HUB.tagHeightM, el.z + face * (d / 2 + 0.012), face > 0 ? 0 : Math.PI)
        addTag(el.x + face * (w / 2 + 0.012), HUB.tagHeightM, el.z + offset, face > 0 ? Math.PI / 2 : -Math.PI / 2)
      }
    }

    // DMX light bars along the top angles, one material per bar.
    const bars: THREE.MeshBasicMaterial[] = []
    const glows: THREE.SpriteMaterial[] = []
    const barHeight = wallH + 0.035
    // Four ~40 in bars on the top angles, centred on their faces (§5.4).
    const barLength = HUB.lightBarM
    const barPositions: [number, number, number, number, number, number][] = [
      [barLength, 0.05, 0.07, 0, barHeight, -d / 2 - 0.035],
      [barLength, 0.05, 0.07, 0, barHeight, d / 2 + 0.035],
      [0.07, 0.05, barLength, -w / 2 - 0.035, barHeight, 0],
      [0.07, 0.05, barLength, w / 2 + 0.035, barHeight, 0],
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
    stateLight.position.set(el.x, rimH + 0.45, el.z)
    group.add(stateLight)

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rimCircum + 0.06, 0.02, 6, 40), ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(el.x, rimH + 0.02, el.z)
    group.add(ring)

    const shockMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const shock = new THREE.Mesh(new THREE.TorusGeometry(rimCircum + 0.06, 0.045, 8, 44), shockMaterial)
    shock.rotation.x = -Math.PI / 2
    shock.position.set(el.x, rimH + 0.14, el.z)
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

    // 39 x 45.18 in powder-coated floor plate with an alliance-colored edge.
    addBox(group, material(0x3a444e, 0.45, 0.55), 0.99, 0.05, 1.148, el.x, 0.03, el.z)
    addBox(group, trim, 0.99, 0.014, 0.045, el.x, 0.062, el.z - 0.552)
    addBox(group, trim, 0.99, 0.014, 0.045, el.x, 0.062, el.z + 0.552)
    addCollider(0.495, 0.05, 0.574, el.x, 0.05, el.z, 0.6, 0.1)

    for (const dz of [-0.41, 0.41]) {
      // Alliance-colored powder-coated uprights, inside the 1.988 m envelope.
      addBox(group, trim, 0.084, 1.93, 0.089, el.x, 0.99, el.z + dz)
      addCollider(0.042, 0.915, 0.045, el.x, 0.915, el.z + dz, 0.5, 0.1)
      // Upright LED strip.
      const led = addBox(group, basic(TEAM_COLORS[team]), 0.02, 1.78, 0.03, el.x + towardField * 0.045, 1.0, el.z + dz)
      led.castShadow = false
    }
    for (const y of [0.686, 1.143, 1.6]) {
      // 1¼ in Schedule 40 pipe: 1.66 in outside diameter (0.021 m radius).
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.9, 10), trim)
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
    // Second fiducial on the TOWER WALL, higher up.
    addBox(group, material(0xf4f7f8, 0.9, 0), 0.02, 0.2, 0.2, el.x - towardField * 0.585, 1.62, el.z)
    addBox(group, material(0x0b0f12, 0.9, 0), 0.01, 0.13, 0.13, el.x - towardField * 0.6, 1.62, el.z)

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
      // 3 in x 1 in steel barrier: about 1.125 in (0.029 m) installed height.
      addBox(group, material(0x5d6a75, 0.4, 0.7), bw, 0.029, bd, el.x + ox, 0.039, el.z + oz)
      addBox(group, basic(TEAM_COLORS[team]), bw * 0.96, 0.01, 0.008, el.x + ox, 0.054, el.z + oz + Math.sign(oz) * 0.036)
    }
  }

  const buildBump = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [depth, height, width] = el.size
    const lip = BUMP_LIP_M
    const mesh = new THREE.Mesh(
      bumpGeometry(depth, height, width, lip),
      material(TEAM_COLORS[team], 0.82, 0.06),
    )
    mesh.position.set(el.x, 0, el.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)

    // The BUMP is a plastic panel over a steel base assembly: a dark skirt along
    // each 73 in edge and the 0.61 in lip that tears crews' ankles.
    for (const side of [-1, 1] as const) {
      addBox(
        group,
        material(0x232c34, 0.7, 0.35),
        0.028,
        lip + 0.012,
        width - 0.02,
        el.x + side * (depth / 2 - 0.014),
        (lip + 0.012) / 2,
        el.z,
      )
    }
    // Seam where the two 22.20 in HDPE ramps meet at the crest.
    addBox(group, material(0x1d262d, 0.85, 0.1), 0.022, 0.012, width - 0.05, el.x, height, el.z)

    // Convex hull of the exact profile, so a robot rides the 15° ramps instead of
    // hitting a wall, and FUEL rolls off the crest the same way it does live.
    const hd = depth / 2
    const hw = width / 2
    const points: number[] = []
    for (const z of [-hw, hw]) {
      for (const [x, y] of [
        [-hd, 0],
        [-hd, lip],
        [0, height],
        [hd, lip],
        [hd, 0],
      ] as const) {
        points.push(x, y, z)
      }
    }
    const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(points))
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
    // Robot-access opening: 32 x 7 in, bottom 1.88 in (0.048 m) off the carpet.
    addBox(group, material(0x070b0e, 1, 0.1), 0.04, 0.178, 0.813, el.x + inward * (w / 2 + 0.01), 0.137, el.z)
    // Low CORRAL panels (8.13 in / 0.206 m) around the OUTPOST base.
    const corral = 0.206
    for (const dz of [-0.478, 0.478]) {
      addBox(group, glassMaterial, 0.955, corral, 0.018, el.x + inward * 0.12, corral / 2, el.z + dz)
    }
    addBox(group, glassMaterial, 0.018, corral, 0.94, el.x + inward * 0.575, corral / 2, el.z)
    addBox(group, material(0xf4f7f8, 0.9, 0), 0.02, 0.2, 0.2, el.x + inward * (w / 2 + 0.02), 0.56, el.z)
    addBox(group, material(0x0b0f12, 0.9, 0), 0.01, 0.13, 0.13, el.x + inward * (w / 2 + 0.035), 0.56, el.z)
  }

  const buildTrench = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [w, h, d] = el.size
    // GE-26200: 65.65 in overall across the field, 50.34 in clear between the two
    // legs, 22.25 in clear under the arm and 40.25 in to the top.
    const legThickness = (d - TRENCH_CLEAR_WIDTH_M) / 2
    const underpassHeight = TRENCH_CLEAR_HEIGHT_M
    const armHeight = h - underpassHeight
    const metal = material(0x4a545e, 0.45, 0.6)
    const trim = material(TEAM_COLORS[team], 0.45, 0.35, 1, TEAM_DEEP[team])
    for (const side of [-1, 1] as const) {
      const z = el.z + side * (d / 2 - legThickness / 2)
      addBox(group, metal, w, h, legThickness, el.x, h / 2, z)
      addCollider(w / 2, h / 2, legThickness / 2, el.x, h / 2, z)
    }
    // The arm is the overhead beam a robot drives under; 47 in deep along the
    // direction of travel, so it reads as a portal rather than a wall.
    addBox(group, metal, w, armHeight, TRENCH_CLEAR_WIDTH_M, el.x, underpassHeight + armHeight / 2, el.z)
    addCollider(w / 2, armHeight / 2, TRENCH_CLEAR_WIDTH_M / 2, el.x, underpassHeight + armHeight / 2, el.z)
    // Cap plate and alliance trim along the top of the arm.
    addBox(group, material(0x2b343d, 0.5, 0.4), w + 0.03, 0.045, d, el.x, h + 0.022, el.z)
    addBox(group, trim, w + 0.034, 0.02, d * 0.92, el.x, h + 0.055, el.z)
    for (const face of [-1, 1] as const) {
      addBox(group, trim, w + 0.02, armHeight * 0.86, 0.02, el.x, underpassHeight + armHeight / 2, el.z + face * (d / 2 + 0.012))
    }
    // Diagonal truss across the arm, as on the welded assembly.
    for (let i = 0; i < 4; i += 1) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.035, armHeight * 0.82, 0.035), metal)
      brace.position.set(
        el.x - w / 2 + 0.2 + (i * (w - 0.4)) / 3,
        (underpassHeight + h) / 2,
        el.z + (d / 2 - legThickness) - 0.03,
      )
      brace.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.5
      group.add(brace)
    }
    // AprilTag at 35 in (0.889 m) on each face of the arm, plus the underpass light.
    for (const face of [-1, 1] as const) {
      addBox(group, material(0xf4f7f8, 0.9, 0), 0.2, 0.2, 0.02, el.x, 0.889, el.z + face * (d / 2 + 0.008))
      addBox(group, material(0x0b0f12, 0.9, 0), 0.13, 0.13, 0.012, el.x, 0.889, el.z + face * (d / 2 + 0.02))
    }
    const strip = addBox(group, basic(TEAM_COLORS[team]), w * 0.9, 0.02, 0.02, el.x, underpassHeight - 0.03, el.z)
    strip.castShadow = false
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
