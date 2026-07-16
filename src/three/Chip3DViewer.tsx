import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import {
  cameraSettingsFromPose,
  resolveScene3D,
  type Scene3DCameraSettings,
  type Scene3DSettings,
} from '../domain/scene3d/scene3d'
import { glowPulseAt, turntableAzimuthAt } from '../visual/chip3d/chip3dAnimation'
import type { Chip3DModel } from '../visual/chip3d/chip3dModel'
import { buildChip3DScene, disposeChip3DScene } from './chip3dScene'
import { applyResolvedLights, createShowcaseEnvironment } from './chip3dStage'

const UP = new THREE.Vector3(0, 1, 0)

export default function Chip3DViewer({
  model,
  onSaveCamera,
  onResetCamera,
}: {
  model: Chip3DModel
  onSaveCamera?: (camera: Scene3DCameraSettings) => void
  onResetCamera?: () => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const saveCurrentViewRef = useRef<() => void>(() => undefined)
  const [playing, setPlaying] = useState(false)
  const settingsRef = useRef(model.scene3d)
  const structuralModel = useMemo<Chip3DModel>(
    () => ({
      pieces: model.pieces,
      center: model.center,
      extent: model.extent,
      environment: model.environment,
      scene3d: undefined,
    }),
    [model.center, model.environment, model.extent, model.pieces],
  )

  useEffect(() => {
    // A model change rebuilds the scene and cancels its animation in cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlaying(false)
  }, [structuralModel])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let resolved = resolveScene3D(settingsRef.current, {
      extent: structuralModel.extent,
      environment: structuralModel.environment,
    })

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = resolved.environment.exposure
    host.append(renderer.domElement)

    const scene = new THREE.Scene()

    let environment = createShowcaseEnvironment(renderer, resolved.environment)
    scene.environment = environment.texture

    const chip = buildChip3DScene(structuralModel)
    scene.add(chip)

    const pulsers: { material: THREE.MeshStandardMaterial; base: number }[] = []
    chip.traverse((object) => {
      if (
        object instanceof THREE.Mesh &&
        object.material instanceof THREE.MeshStandardMaterial &&
        object.material.emissiveIntensity > 0
      ) {
        pulsers.push({ material: object.material, base: object.material.emissiveIntensity })
      }
    })

    applyResolvedLights(scene, resolved.lights)

    const cam = resolved.camera
    const camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far)
    const initialPosition = new THREE.Vector3(cam.position[0], cam.position[1], cam.position[2])
    camera.position.copy(initialPosition)

    const controls = new OrbitControls(camera, renderer.domElement)
    const target = new THREE.Vector3(cam.target[0], cam.target[1], cam.target[2])
    controls.target.copy(target)
    controls.enableDamping = false
    controls.minDistance = cam.minDistance
    controls.maxDistance = cam.maxDistance
    controls.update()

    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(scene, camera))
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      resolved.environment.bloom.strength,
      resolved.environment.bloom.radius,
      resolved.environment.bloom.threshold,
    )
    composer.addPass(bloom)

    const render = () => composer.render()

    let raf = 0
    let startTime = 0
    const baseOffset = new THREE.Vector3()
    const frameOffset = new THREE.Vector3()
    const animate = () => {
      const elapsed = (performance.now() - startTime) / 1000
      frameOffset.copy(baseOffset)
      if (resolved.animation.turntable.enabled) {
        frameOffset.applyAxisAngle(UP, turntableAzimuthAt(elapsed, resolved.animation.turntable))
      }
      camera.position.copy(target).add(frameOffset)
      camera.lookAt(target)
      const pulse = resolved.animation.glow.enabled
        ? glowPulseAt(elapsed, resolved.animation.glow)
        : 1
      for (const pulser of pulsers) {
        pulser.material.emissiveIntensity = pulser.base * pulse
      }
      render()
      raf = requestAnimationFrame(animate)
    }
    const play = () => {
      if (raf) return
      baseOffset.copy(camera.position).sub(target)
      startTime = performance.now()
      controls.enabled = false
      animate()
    }
    const pause = () => {
      if (!raf) return
      cancelAnimationFrame(raf)
      raf = 0
      for (const pulser of pulsers) {
        pulser.material.emissiveIntensity = pulser.base
      }
      controls.enabled = true
      controls.update()
      render()
    }
    saveCurrentViewRef.current = () => {
      pause()
      onSaveCamera?.(
        cameraSettingsFromPose(
          {
            position: [camera.position.x, camera.position.y, camera.position.z],
            target: [controls.target.x, controls.target.y, controls.target.z],
            fov: camera.fov,
          },
          { extent: structuralModel.extent },
        ),
      )
    }
    const onSetPlay = (event: Event) => {
      if ((event as CustomEvent<boolean>).detail) play()
      else pause()
    }
    let cameraKey = JSON.stringify(settingsRef.current?.camera)
    let lightingKey = JSON.stringify(settingsRef.current?.lighting)
    let environmentColorsKey = JSON.stringify({
      topColor: resolved.environment.topColor,
      bottomColor: resolved.environment.bottomColor,
    })
    const onUpdateSettings = (event: Event) => {
      const settings = (event as CustomEvent<Scene3DSettings | undefined>).detail
      const next = resolveScene3D(settings, {
        extent: structuralModel.extent,
        environment: structuralModel.environment,
      })
      const nextLightingKey = JSON.stringify(settings?.lighting)
      if (nextLightingKey !== lightingKey) {
        for (const child of [...scene.children]) {
          if (child instanceof THREE.Light) scene.remove(child)
        }
        applyResolvedLights(scene, next.lights)
        lightingKey = nextLightingKey
      }
      const nextEnvironmentColorsKey = JSON.stringify({
        topColor: next.environment.topColor,
        bottomColor: next.environment.bottomColor,
      })
      if (nextEnvironmentColorsKey !== environmentColorsKey) {
        const previousEnvironment = environment
        environment = createShowcaseEnvironment(renderer, next.environment)
        scene.environment = environment.texture
        previousEnvironment.dispose()
        environmentColorsKey = nextEnvironmentColorsKey
      }
      renderer.toneMappingExposure = next.environment.exposure
      bloom.threshold = next.environment.bloom.threshold
      bloom.strength = next.environment.bloom.strength
      bloom.radius = next.environment.bloom.radius

      const nextCameraKey = JSON.stringify(settings?.camera)
      if (nextCameraKey !== cameraKey) {
        const nextCamera = next.camera
        initialPosition.set(nextCamera.position[0], nextCamera.position[1], nextCamera.position[2])
        camera.position.copy(initialPosition)
        target.set(nextCamera.target[0], nextCamera.target[1], nextCamera.target[2])
        controls.target.copy(target)
        camera.fov = nextCamera.fov
        camera.near = nextCamera.near
        camera.far = nextCamera.far
        camera.updateProjectionMatrix()
        controls.minDistance = nextCamera.minDistance
        controls.maxDistance = nextCamera.maxDistance
        controls.update()
        cameraKey = nextCameraKey
      }
      resolved = next
      if (!raf) render()
    }

    const resize = () => {
      const width = host.clientWidth || 640
      const height = host.clientHeight || 420
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      composer.setSize(width, height)
      bloom.setSize(width, height)
      render()
    }
    const resetView = () => {
      if (raf) {
        baseOffset.copy(initialPosition).sub(target)
        startTime = performance.now()
      } else {
        camera.position.copy(initialPosition)
        controls.target.copy(target)
        controls.update()
        render()
      }
    }

    const observer = new ResizeObserver(resize)
    observer.observe(host)
    controls.addEventListener('change', render)
    host.addEventListener('chip3d:reset-view', resetView)
    host.addEventListener('chip3d:set-play', onSetPlay)
    host.addEventListener('chip3d:update-settings', onUpdateSettings)
    resize()

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      controls.removeEventListener('change', render)
      host.removeEventListener('chip3d:reset-view', resetView)
      host.removeEventListener('chip3d:set-play', onSetPlay)
      host.removeEventListener('chip3d:update-settings', onUpdateSettings)
      saveCurrentViewRef.current = () => undefined
      controls.dispose()
      disposeChip3DScene(chip)
      environment.dispose()
      composer.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [structuralModel, onSaveCamera])

  useEffect(() => {
    settingsRef.current = model.scene3d
    hostRef.current?.dispatchEvent(
      new CustomEvent<Scene3DSettings | undefined>('chip3d:update-settings', {
        detail: model.scene3d,
      }),
    )
  }, [model.scene3d])

  const resetView = () => {
    hostRef.current?.dispatchEvent(new Event('chip3d:reset-view'))
  }
  const togglePlay = () => {
    const next = !playing
    setPlaying(next)
    hostRef.current?.dispatchEvent(new CustomEvent('chip3d:set-play', { detail: next }))
  }
  const saveCurrentView = () => {
    saveCurrentViewRef.current()
    setPlaying(false)
  }

  return (
    <div className="chip-3d-viewer-shell">
      <div ref={hostRef} className="chip-3d-viewer" data-testid="chip-3d-viewer" />
      <button className="chip-3d-viewer__play" type="button" onClick={togglePlay}>
        {playing ? 'Pause' : 'Play turntable'}
      </button>
      <div className="chip-3d-viewer__actions">
        <button className="chip-3d-viewer__action" type="button" onClick={resetView}>
          Reset view
        </button>
        {onSaveCamera ? (
          <button className="chip-3d-viewer__action" type="button" onClick={saveCurrentView}>
            Save current view
          </button>
        ) : null}
        {onResetCamera ? (
          <button className="chip-3d-viewer__action" type="button" onClick={onResetCamera}>
            Reset 3D default
          </button>
        ) : null}
      </div>
    </div>
  )
}
