import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { FieldElement, GameDefinition } from '../game/types'
import type { TeamId } from './types'

const TEAM_COLORS: Record<TeamId, number> = { red: 0xd7263d, blue: 0x2f6bff }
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
  parent.add(mesh)
  return mesh
}

function addLine(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  d: number,
  x: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, 0.015, z)
  parent.add(mesh)
  return mesh
}

function wedgeGeometry(depth: number, height: number, width: number): THREE.BufferGeometry {
  const hd = depth / 2
  const hw = width / 2
  const positions = [
    // -x ramp
    -hd, 0, -hw, 0, height, -hw, 0, height, hw,
    -hd, 0, -hw, 0, height, hw, -hd, 0, hw,
    // +x ramp
    hd, 0, hw, 0, height, hw, 0, height, -hw,
    hd, 0, hw, 0, height, -hw, hd, 0, -hw,
    // caps
    -hd, 0, -hw, hd, 0, -hw, 0, height, -hw,
    -hd, 0, hw, 0, height, hw, hd, 0, hw,
    // bottom
    -hd, 0, -hw, -hd, 0, hw, hd, 0, hw,
    -hd, 0, -hw, hd, 0, hw, hd, 0, -hw,
  ]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

export interface FieldBuild {
  group: THREE.Group
  grid: THREE.Group
  setHubActive: (team: TeamId, active: boolean) => void
  setGridVisible: (visible: boolean) => void
  dispose: () => void
}

export function buildField(
  world: RAPIER.World,
  scene: THREE.Scene,
  game: GameDefinition,
): FieldBuild {
  const group = new THREE.Group()
  scene.add(group)

  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const materials = new Map<string, THREE.MeshLambertMaterial>()
  const material = (color: number, opacity = 1, emissive = 0) => {
    const key = `${color}:${opacity}:${emissive}`
    let mat = materials.get(key)
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({
        color,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1,
        emissive,
        emissiveIntensity: 0.6,
      })
      materials.set(key, mat)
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

  // Carpet and base collider.
  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(game.field.lengthM, game.field.widthM),
    material(0x1e6b3c),
  )
  carpet.rotation.x = -Math.PI / 2
  group.add(carpet)
  addCollider(halfLength + 2, 0.05, halfWidth + 2, 0, -0.05, 0, 0.9, 0.02)

  // Alliance zone tints.
  for (const [team, x] of [
    ['red', -halfLength + 2.015],
    ['blue', halfLength - 2.015],
  ] as const) {
    const tint = new THREE.Mesh(
      new THREE.PlaneGeometry(4.03, game.field.widthM),
      material(TEAM_COLORS[team], 0.13),
    )
    tint.rotation.x = -Math.PI / 2
    tint.position.set(x, 0.01, 0)
    group.add(tint)
  }

  // Markings.
  const white = material(0xe8f0f2, 0.85)
  addLine(group, white, 0.06, game.field.widthM, 0, 0)
  for (const [team, x] of [
    ['red', -halfLength + 4.03],
    ['blue', halfLength - 4.03],
  ] as const) {
    addLine(group, material(TEAM_COLORS[team], 0.9), 0.09, game.field.widthM, x, 0)
  }
  addLine(group, material(0xdfe9ee, 0.5), 0.04, game.field.widthM, -3.595, 0)
  addLine(group, material(0xdfe9ee, 0.5), 0.04, game.field.widthM, 3.595, 0)

  // Development grid (1 m cells).
  const grid = new THREE.Group()
  const gridPositions: number[] = []
  for (let x = -Math.floor(halfLength); x <= Math.floor(halfLength); x += 1) {
    gridPositions.push(x, 0.022, -halfWidth, x, 0.022, halfWidth)
  }
  for (let z = -Math.floor(halfWidth); z <= Math.floor(halfWidth); z += 1) {
    gridPositions.push(-halfLength, 0.022, z, halfLength, 0.022, z)
  }
  const gridGeometry = new THREE.BufferGeometry()
  gridGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(gridPositions, 3),
  )
  grid.add(
    new THREE.LineSegments(
      gridGeometry,
      new THREE.LineBasicMaterial({ color: 0x8fc6e8, transparent: true, opacity: 0.16 }),
    ),
  )
  group.add(grid)

  // Guardrails and alliance walls.
  const guardrail = material(0x8fd3ff, 0.18)
  const truss = material(0x39434c)
  for (const z of [-halfWidth - 0.06, halfWidth + 0.06]) {
    addBox(group, truss, game.field.lengthM + 0.3, 0.09, 0.1, 0, 0.57, z)
    addBox(group, guardrail, game.field.lengthM, game.field.wallHeightM, 0.03, 0, 0.3, z)
    addCollider(halfLength + 0.15, 0.35, 0.06, 0, 0.35, z, 0.4, 0.15)
  }
  for (const x of [-halfLength - 0.06, halfLength + 0.06]) {
    const team: TeamId = x < 0 ? 'red' : 'blue'
    addBox(group, material(0x18222b), 0.12, 1.15, game.field.widthM, x, 0.575, 0)
    addBox(group, material(TEAM_COLORS[team], 0.95), 0.14, 0.08, game.field.widthM, x, 1.08, 0)
    addCollider(0.08, 0.6, halfWidth + 0.1, x, 0.6, 0, 0.5, 0.08)
  }

  // Hub ring placeholders, toggled by match state.
  const hubRings = new Map<TeamId, THREE.MeshBasicMaterial>()
  const hubElements = game.elements.filter((el) => el.kind === 'hub')

  const trimFor = (team: TeamId) => material(TEAM_COLORS[team], 0.95, TEAM_COLORS[team])

  const buildHub = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [w, h, d] = el.size
    const wall = material(0x39424a)
    const trim = trimFor(team)
    const thickness = 0.06

    // Hollow hub: four walls leave the top opening open.
    addBox(group, wall, thickness, h, d, el.x - (w / 2 - thickness / 2), h / 2, el.z)
    addBox(group, wall, thickness, h, d, el.x + (w / 2 - thickness / 2), h / 2, el.z)
    addBox(group, wall, w - thickness * 2, h, thickness, el.x, h / 2, el.z - (d / 2 - thickness / 2))
    addBox(group, wall, w - thickness * 2, h, thickness, el.x, h / 2, el.z + (d / 2 - thickness / 2))

    addCollider(thickness / 2, h / 2, d / 2, el.x - (w / 2 - thickness / 2), h / 2, el.z)
    addCollider(thickness / 2, h / 2, d / 2, el.x + (w / 2 - thickness / 2), h / 2, el.z)
    addCollider(w / 2 - thickness, h / 2, thickness / 2, el.x, h / 2, el.z - (d / 2 - thickness / 2))
    addCollider(w / 2 - thickness, h / 2, thickness / 2, el.x, h / 2, el.z + (d / 2 - thickness / 2))

    // Team trim bands.
    addBox(group, trim, w + 0.02, 0.1, 0.04, el.x, h - 0.16, el.z - d / 2 - 0.02)
    addBox(group, trim, w + 0.02, 0.1, 0.04, el.x, h - 0.16, el.z + d / 2 + 0.02)
    addBox(group, trim, 0.04, 0.1, d, el.x - w / 2 - 0.02, h - 0.16, el.z)
    addBox(group, trim, 0.04, 0.1, d, el.x + w / 2 + 0.02, h - 0.16, el.z)

    // Top rim around the 1.06 m opening.
    const rim = 0.065
    const rimHeight = 0.17
    const rimY = h + rimHeight / 2
    addBox(group, trim, rim, rimHeight, d, el.x - (w / 2 - rim / 2), rimY, el.z)
    addBox(group, trim, rim, rimHeight, d, el.x + (w / 2 - rim / 2), rimY, el.z)
    addBox(group, trim, w - rim * 2, rimHeight, rim, el.x, rimY, el.z - (d / 2 - rim / 2))
    addBox(group, trim, w - rim * 2, rimHeight, rim, el.x, rimY, el.z + (d / 2 - rim / 2))
    addCollider(rim / 2, rimHeight / 2, d / 2, el.x - (w / 2 - rim / 2), rimY, el.z)
    addCollider(rim / 2, rimHeight / 2, d / 2, el.x + (w / 2 - rim / 2), rimY, el.z)
    addCollider(w / 2 - rim, rimHeight / 2, rim / 2, el.x, rimY, el.z - (d / 2 - rim / 2))
    addCollider(w / 2 - rim, rimHeight / 2, rim / 2, el.x, rimY, el.z + (d / 2 - rim / 2))

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    })
    hubRings.set(team, ringMaterial)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.028, 6, 28), ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(el.x, h + 0.2, el.z)
    group.add(ring)
  }

  for (const hub of hubElements) buildHub(hub)

  const buildTower = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const trim = trimFor(team)
    const metal = material(0x4a545d)
    const towardField = el.x < 0 ? 1 : -1
    const baseY = 0.025
    addBox(group, metal, 1.0, 0.05, 1.148, el.x, baseY, el.z)
    addCollider(0.5, 0.05, 0.574, el.x, 0.05, el.z, 0.6, 0.1)

    for (const dz of [-0.41, 0.41]) {
      addBox(group, trim, 0.075, 1.83, 0.075, el.x, 0.965, el.z + dz)
      addCollider(0.04, 0.915, 0.04, el.x, 0.915, el.z + dz, 0.5, 0.1)
    }
    for (const y of [0.686, 1.143, 1.6]) {
      const rung = new THREE.Mesh(
        new THREE.CylinderGeometry(0.021, 0.021, 0.82, 8),
        trim,
      )
      rung.rotation.x = Math.PI / 2
      rung.position.set(el.x, y, el.z)
      group.add(rung)
    }
    addBox(group, material(0x1b242c), 0.07, 1.988, 1.251, el.x - towardField * 0.54, 0.994, el.z)
    addCollider(0.04, 0.994, 0.62, el.x - towardField * 0.54, 0.994, el.z, 0.5, 0.1)

    // Simplified tower docking zone on the carpet.
    const zone = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.2),
      new THREE.MeshBasicMaterial({
        color: TEAM_COLORS[team],
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    )
    zone.rotation.x = -Math.PI / 2
    zone.position.set(el.x + towardField * 1.05, 0.018, el.z)
    group.add(zone)
  }

  const buildDepot = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const trim = material(TEAM_COLORS[team], 0.9)
    addBox(group, material(0x2c353d), el.size[0], 0.02, el.size[2], el.x, 0.02, el.z)
    addBox(group, trim, 0.04, 0.1, el.size[2], el.x + el.size[0] / 2, 0.05, el.z)
    addBox(group, trim, 0.04, 0.1, el.size[2], el.x - el.size[0] / 2, 0.05, el.z)
    addBox(group, trim, el.size[0], 0.1, 0.04, el.x, 0.05, el.z + el.size[2] / 2)
  }

  const buildBump = (el: FieldElement) => {
    const team = el.team === 'neutral' ? 'red' : el.team
    const [depth, height, width] = el.size
    const mesh = new THREE.Mesh(wedgeGeometry(depth, height, width), material(0x2a5f8a))
    mesh.position.set(el.x, 0, el.z)
    group.add(mesh)
    const trim = addBox(group, trimFor(team), depth * 0.3, 0.02, width * 0.94, el.x, height + 0.005, el.z)
    trim.rotation.z = 0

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
    addBox(group, material(0x232d36), w, h, d, el.x, h / 2, el.z)
    addBox(group, trimFor(team), w + 0.03, 0.12, d + 0.03, el.x, h - 0.18, el.z)
    addCollider(w / 2, h / 2, d / 2, el.x, h / 2, el.z, 0.6, 0.1)
  }

  const buildTrench = (el: FieldElement) => {
    const [w, h, d] = el.size
    const beam = material(0x50606d)
    addBox(group, beam, w, 0.06, d, el.x, h - 0.03, el.z)
    addBox(group, material(0x2b343c), w, 0.08, d * 0.94, el.x, h - 0.1, el.z)
    const supportZ = el.z + Math.sign(el.z) * (d / 2 - 0.06)
    for (const dx of [-w / 2 + 0.06, w / 2 - 0.06]) {
      addBox(group, material(0x35424c), 0.07, h, 0.07, el.x + dx, h / 2, supportZ)
      addCollider(0.05, h / 2, 0.05, el.x + dx, h / 2, supportZ, 0.5, 0.05)
    }
  }

  for (const element of game.elements) {
    switch (element.kind) {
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
      case 'hub':
        break
    }
  }

  const setHubActive = (team: TeamId, active: boolean) => {
    const ring = hubRings.get(team)
    if (!ring) return
    ring.color.setHex(active ? TEAM_COLORS[team] : 0x44505b)
    ring.opacity = active ? 0.9 : 0.3
  }

  const dispose = () => {
    scene.remove(group)
    group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose()
        const mats = Array.isArray(object.material) ? object.material : [object.material]
        for (const mat of mats) mat.dispose()
      }
    })
    for (const mat of materials.values()) mat.dispose()
    for (const mat of hubRings.values()) mat.dispose()
  }

  return {
    group,
    grid,
    setHubActive,
    setGridVisible: (visible: boolean) => {
      grid.visible = visible
    },
    dispose,
  }
}

export { TEAM_COLORS }
