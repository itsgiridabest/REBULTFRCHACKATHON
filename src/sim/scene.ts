import * as THREE from 'three'

export interface SceneBundle {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  resize: (width: number, height: number) => void
  /** 0 = full quality, 1 = reduced pixel ratio, 2 = also no shadows. */
  setQuality: (level: QualityLevel) => void
  getQuality: () => QualityLevel
  dispose: () => void
}

/** Adaptive graphics levels, stepped by the frame loop when it cannot hold 50 fps. */
export type QualityLevel = 0 | 1 | 2

const ARENA_BACKGROUND = 0x05080b
/** Field is ~16.54 x 8.07 m; fog starts beyond the stands so carpet stays clean. */
const FOG_NEAR = 26
const FOG_FAR = 62

const SIZE_SCRATCH = new THREE.Vector2()

export function createScene(canvas: HTMLCanvasElement): SceneBundle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(canvas.clientWidth || 1, canvas.clientHeight || 1, false)
  let quality: QualityLevel = 0
  renderer.outputColorSpace = THREE.SRGBColorSpace
  // ACES keeps the carpet from clipping while holding yellow FUEL and the
  // alliance red/blue bumpers at a saturated, readable hue.
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.18
  renderer.shadowMap.enabled = true
  // three r182+ deprecated PCFSoftShadowMap; PCFShadowMap is the soft
  // filtered path on current builds.
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(ARENA_BACKGROUND)
  scene.fog = new THREE.Fog(ARENA_BACKGROUND, FOG_NEAR, FOG_FAR)

  const camera = new THREE.PerspectiveCamera(
    54,
    (canvas.clientWidth || 1) / (canvas.clientHeight || 1),
    0.1,
    120,
  )
  camera.position.set(-9, 6, 7)

  // ---------------------------------------------------------------------------
  // Competition lighting rig. Bright, neutral overhead light over a neutral-gray
  // carpet, a cool bounce from the dark stands, and only game-status lights (the
  // HUB DMX bars, owned by field.ts) carrying alliance color. Lights are kept to
  // six so the forward renderer stays cheap with 240 instanced FUEL plus robots.
  // ---------------------------------------------------------------------------

  // Arena bounce: cool sky from the roof, warm-gray carpet kick from below.
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x4a4741, 1.05))
  scene.add(new THREE.AmbientLight(0x8fa2b4, 0.18))

  // Key light: the truss bank over the field. Single shadow caster, frustum fit
  // to the carpet plus a margin for robot height and their cast shadows.
  const key = new THREE.DirectionalLight(0xfff4e2, 2.55)
  key.position.set(5.5, 18, 8.5)
  key.target.position.set(0, 0, 0)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -9.5
  key.shadow.camera.right = 9.5
  key.shadow.camera.top = 6.5
  key.shadow.camera.bottom = -6.5
  key.shadow.camera.near = 0.5
  key.shadow.camera.far = 40
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias = -0.0001
  key.shadow.normalBias = 0.02
  key.shadow.radius = 1.6
  scene.add(key)
  scene.add(key.target)

  // Cool fill from the far stands keeps shadowed robot sides from going black
  // without tinting the carpet.
  const fill = new THREE.DirectionalLight(0x9cc8ff, 0.5)
  fill.position.set(-9, 9, -9)
  scene.add(fill)

  // Shadow-free truss pools: soft warm-white wash down each half of the field,
  // physically decaying so the carpet center stays evenly lit.
  for (const z of [-2.4, 2.4]) {
    const pool = new THREE.PointLight(0xf3f7ff, 42, 18, 2)
    pool.position.set(0, 7.2, z)
    pool.castShadow = false
    scene.add(pool)
  }

  /**
   * Resolution and shadow budget. Dropping the pixel ratio is the cheapest large
   * win on a laptop GPU; the shadow cascade is the next step because a 2048 map
   * with a filtered 4-light setup is the other expensive part of the frame.
   */
  const pixelRatioFor = (level: QualityLevel): number => {
    const device = window.devicePixelRatio || 1
    if (level === 0) return Math.min(device, 2)
    if (level === 1) return Math.min(device, 1.5)
    return 1
  }

  const applyPixelRatio = () => {
    renderer.setPixelRatio(pixelRatioFor(quality))
    const size = renderer.getSize(SIZE_SCRATCH)
    renderer.setSize(size.x, size.y, false)
  }

  const setQuality = (level: QualityLevel) => {
    if (level === quality) return
    quality = level
    applyPixelRatio()
    const shadowsOn = level < 2
    if (renderer.shadowMap.enabled !== shadowsOn) {
      renderer.shadowMap.enabled = shadowsOn
      renderer.shadowMap.needsUpdate = true
    }
    if (!shadowsOn) return
    const mapSize = level === 0 ? 2048 : 1024
    if (key.shadow.mapSize.x !== mapSize) {
      key.shadow.mapSize.set(mapSize, mapSize)
      key.shadow.map?.dispose()
      key.shadow.map = null
      key.shadow.needsUpdate = true
    }
  }

  const resize = (width: number, height: number) => {
    if (width === 0 || height === 0) return
    renderer.setPixelRatio(pixelRatioFor(quality))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  const dispose = () => {
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of materials) material.dispose()
      }
    })
    renderer.dispose()
  }

  return {
    renderer,
    scene,
    camera,
    resize,
    setQuality,
    getQuality: () => quality,
    dispose,
  }
}
