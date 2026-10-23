import * as THREE from 'three'

export interface SceneBundle {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  resize: (width: number, height: number) => void
  dispose: () => void
}

export function createScene(canvas: HTMLCanvasElement): SceneBundle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(canvas.clientWidth || 1, canvas.clientHeight || 1, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x070b10)
  scene.fog = new THREE.Fog(0x070b10, 23, 46)

  const camera = new THREE.PerspectiveCamera(
    54,
    (canvas.clientWidth || 1) / (canvas.clientHeight || 1),
    0.1,
    120,
  )
  camera.position.set(-9, 6, 7)

  // Arena ambience: cool bounce from the stands, warm key from the truss.
  scene.add(new THREE.HemisphereLight(0xb8dcff, 0x1c2420, 0.75))
  scene.add(new THREE.AmbientLight(0x6f8296, 0.22))

  const sun = new THREE.DirectionalLight(0xfff1dd, 2.5)
  sun.position.set(6.5, 16, 7.5)
  sun.target.position.set(0, 0, 0)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -12
  sun.shadow.camera.right = 12
  sun.shadow.camera.top = 10
  sun.shadow.camera.bottom = -10
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 34
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.022
  sun.shadow.radius = 2.5
  scene.add(sun)
  scene.add(sun.target)

  const fill = new THREE.DirectionalLight(0x9fc8ff, 0.65)
  fill.position.set(-9, 8, -8)
  scene.add(fill)

  const rim = new THREE.DirectionalLight(0x8fe3ff, 0.4)
  rim.position.set(0, 5, 12)
  scene.add(rim)

  const resize = (width: number, height: number) => {
    if (width === 0 || height === 0) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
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

  return { renderer, scene, camera, resize, dispose }
}
