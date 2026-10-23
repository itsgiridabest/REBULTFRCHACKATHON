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

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b1016)

  const camera = new THREE.PerspectiveCamera(
    55,
    (canvas.clientWidth || 1) / (canvas.clientHeight || 1),
    0.1,
    120,
  )
  camera.position.set(-9, 6, 7)

  scene.add(new THREE.HemisphereLight(0xdff1ff, 0x1d2a1f, 1.35))
  const sun = new THREE.DirectionalLight(0xffffff, 1.9)
  sun.position.set(6, 14, 9)
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0x9fc8ff, 0.5)
  fill.position.set(-8, 7, -6)
  scene.add(fill)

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
