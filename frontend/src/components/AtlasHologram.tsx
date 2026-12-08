import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { FrameQualityController, type GraphicsQuality } from '../modules/shieldNetwork'

export type AtlasVisualState =
  | 'idle' | 'listening' | 'transcribing' | 'reasoning'
  | 'searching' | 'executing' | 'synthesizing' | 'speaking'
  | 'interrupted' | 'error' | 'emergency'
  | 'standby' | 'privacy' | 'muted' | 'recording' | 'paused'

type Props = {
  state: AtlasVisualState
  compact?: boolean
  quality?: GraphicsQuality
  onRendererStatus?: (available: boolean) => void
  onQualityChange?: (quality: GraphicsQuality) => void
}

const palettes: Record<AtlasVisualState, [string, string]> = {
  idle: ['#75cfe1', '#315e68'],
  listening: ['#69e6d5', '#24766f'],
  transcribing: ['#86ddff', '#3d87a7'],
  reasoning: ['#54a8ff', '#725de9'],
  searching: ['#a87cff', '#5f55c7'],
  executing: ['#f0b75b', '#9f6840'],
  synthesizing: ['#71d8ed', '#4b78b7'],
  speaking: ['#58d5ea', '#4872dc'],
  interrupted: ['#f0b75b', '#a65368'],
  error: ['#d87582', '#723842'],
  emergency: ['#f04f62', '#742832'],
  standby: ['#e0af54', '#765a2c'],
  privacy: ['#ae92db', '#514273'],
  muted: ['#869399', '#3e4a4e'],
  recording: ['#ec727c', '#7b323c'],
  paused: ['#e0af54', '#765a2c'],
}

export default function AtlasHologram({
  state,
  compact = false,
  quality = 'balanced',
  onRendererStatus,
  onQualityChange,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.classList.remove('fallback')
    host.querySelector('.fallback-rings')?.remove()

    const qualitySettings: Record<GraphicsQuality, { pixelRatio: number; particleScale: number }> = {
      low: { pixelRatio: 0.8, particleScale: 0.42 },
      balanced: { pixelRatio: 1, particleScale: 0.72 },
      high: { pixelRatio: 1.35, particleScale: 1 },
    }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality !== 'low',
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      onRendererStatus?.(false)
      host.classList.add('fallback')
      const fallback = document.createElement('div')
      fallback.className = 'fallback-rings'
      fallback.innerHTML = '<i></i><i></i><i></i>'
      host.prepend(fallback)
      return
    }

    onRendererStatus?.(true)
    let activeQuality = quality
    const qualityController = new FrameQualityController(quality)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualitySettings[activeQuality].pixelRatio))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.setClearColor(0x000000, 0)
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 0.1, 30)
    camera.position.set(0, 0.15, 5.2)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.minDistance = 3.3
    controls.maxDistance = 7.5
    controls.rotateSpeed = 0.55

    const [primaryHex, secondaryHex] = palettes[state]
    const primary = new THREE.Color(primaryHex)
    const secondary = new THREE.Color(secondaryHex)
    const core = new THREE.Group()
    scene.add(core)

    const inner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.72, 2),
      new THREE.MeshBasicMaterial({ color: primary, wireframe: true, transparent: true, opacity: state === 'emergency' ? 0.58 : 0.32, blending: THREE.AdditiveBlending }),
    )
    core.add(inner)
    const innerDense = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.43, 1),
      new THREE.MeshBasicMaterial({ color: secondary, wireframe: true, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending }),
    )
    core.add(innerDense)

    const randomRange = (min: number, max: number) => min + Math.random() * (max - min)
    const ringCount = state === 'reasoning' || state === 'searching' ? 7 : 4
    const ringMotions: Array<{
      mesh: THREE.Mesh
      rotationSpeed: THREE.Vector3
      driftTarget: THREE.Vector3
      driftCurrent: THREE.Vector3
      nextDriftAt: number
    }> = []
    for (let i = 0; i < ringCount; i += 1) {
      const radius = 1.08 + i * 0.17 + randomRange(-0.08, 0.08)
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, randomRange(0.004, state === 'executing' ? 0.014 : 0.009), 6, Math.floor(randomRange(88, 132))),
        new THREE.MeshBasicMaterial({
          color: i % 2 ? primary : secondary,
          transparent: true,
          opacity: randomRange(state === 'emergency' ? 0.58 : 0.28, state === 'emergency' ? 0.78 : 0.52),
          blending: THREE.AdditiveBlending,
        }),
      )
      ring.rotation.set(
        randomRange(-1.1, 1.1),
        randomRange(-0.9, 0.9),
        randomRange(-1, 1),
      )
      core.add(ring)
      ringMotions.push({
        mesh: ring,
        rotationSpeed: new THREE.Vector3(
          randomRange(-0.09, 0.09),
          randomRange(-0.06, 0.06),
          randomRange(-0.1, 0.1),
        ),
        driftTarget: new THREE.Vector3(),
        driftCurrent: new THREE.Vector3(),
        nextDriftAt: randomRange(1.4, 4),
      })
    }

    const count = compact ? 110 : state === 'reasoning' || state === 'searching' ? 420 : 260
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const radius = 0.75 + ((i * 47) % 100) / 100 * 1.25
      const theta = i * 2.399963229728653
      const phi = Math.acos(1 - 2 * (i + 0.5) / count)
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta)
      positions[i * 3 + 2] = radius * Math.cos(phi)
    }
    const particleGeometry = new THREE.BufferGeometry()
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    particleGeometry.setDrawRange(0, Math.max(32, Math.floor(count * qualitySettings[activeQuality].particleScale)))
    const particles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({ color: primary, size: state === 'executing' ? 0.018 : 0.012, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, sizeAttenuation: true }),
    )
    core.add(particles)

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let elapsed = 0
    let lastFrame = performance.now()
    let frameId = 0
    const baseTurnSpeed = state === 'executing' ? 0.7 : state === 'searching' ? 0.42 : state === 'interrupted' ? 0.85 : 0.16
    let turnSpeed = baseTurnSpeed
    let turnSpeedTarget = baseTurnSpeed
    let nextTurnChangeAt = randomRange(3, 7)
    let pulseValue = 1
    let pulseTarget = 1
    let nextPulseChangeAt = randomRange(1.5, 3.5)

    const applyQuality = (nextQuality: GraphicsQuality) => {
      activeQuality = nextQuality
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualitySettings[activeQuality].pixelRatio))
      renderer.setSize(host.clientWidth, host.clientHeight)
      particleGeometry.setDrawRange(0, Math.max(32, Math.floor(count * qualitySettings[activeQuality].particleScale)))
      onQualityChange?.(activeQuality)
    }

    function renderFrame() {
      if (document.visibilityState !== 'visible') {
        frameId = 0
        return
      }
      frameId = reducedMotion ? 0 : window.requestAnimationFrame(renderFrame)
      const now = performance.now()
      const frameDuration = Math.min(now - lastFrame, 250)
      const deltaSeconds = Math.min((now - lastFrame) / 1000, 0.05)
      elapsed += deltaSeconds
      lastFrame = now
      const nextQuality = qualityController.observe(frameDuration)
      if (nextQuality) applyQuality(nextQuality)
      const t = elapsed
      if (!reducedMotion) {
        if (t >= nextTurnChangeAt) {
          turnSpeedTarget = baseTurnSpeed * randomRange(0.55, 1.45) * (Math.random() < 0.14 ? -1 : 1)
          nextTurnChangeAt = t + randomRange(3, 8)
        }
        turnSpeed += (turnSpeedTarget - turnSpeed) * (1 - Math.exp(-deltaSeconds * 0.5))
        core.rotation.y += deltaSeconds * turnSpeed
        core.rotation.x = Math.sin(t * 0.17) * 0.16 + Math.sin(t * 0.047) * 0.035
        core.rotation.z += deltaSeconds * Math.sin(t * 0.13) * 0.025
        particles.rotation.y -= deltaSeconds * turnSpeed * 0.58
        ringMotions.forEach((motion) => {
          if (t >= motion.nextDriftAt) {
            motion.driftTarget.set(
              randomRange(-0.18, 0.18),
              randomRange(-0.14, 0.14),
              randomRange(-0.12, 0.12),
            )
            motion.nextDriftAt = t + randomRange(2.2, 6.4)
          }
          motion.driftCurrent.lerp(motion.driftTarget, 1 - Math.exp(-deltaSeconds * 0.65))
          motion.mesh.position.copy(motion.driftCurrent)
          motion.mesh.rotation.x += motion.rotationSpeed.x * deltaSeconds
          motion.mesh.rotation.y += motion.rotationSpeed.y * deltaSeconds
          motion.mesh.rotation.z += motion.rotationSpeed.z * deltaSeconds
        })
        inner.rotation.y += deltaSeconds * -0.31
        inner.rotation.x += deltaSeconds * 0.21
      }

      if (!reducedMotion && t >= nextPulseChangeAt) {
        const pulseRange = state === 'listening' || state === 'speaking' || state === 'interrupted'
          ? 0.055
          : state === 'emergency' ? 0.04 : 0.025
        pulseTarget = 1 + randomRange(-pulseRange, pulseRange)
        nextPulseChangeAt = t + randomRange(1.6, 4.8)
      }
      if (!reducedMotion) {
        pulseValue += (pulseTarget - pulseValue) * (1 - Math.exp(-deltaSeconds * 1.4))
      }
      const complexity = state === 'reasoning' || state === 'searching' ? 1.08 : 1
      core.scale.setScalar(pulseValue * complexity)
      controls.update()
      renderer.render(scene, camera)
    }

    const resize = () => {
      if (!host) return
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualitySettings[activeQuality].pixelRatio))
      renderer.setSize(host.clientWidth, host.clientHeight)
      if (reducedMotion) renderer.render(scene, camera)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        window.cancelAnimationFrame(frameId)
        frameId = 0
      } else if (!frameId) {
        lastFrame = performance.now()
        frameId = window.requestAnimationFrame(renderFrame)
      }
    }
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(resize)
    window.addEventListener('resize', resize)
    resizeObserver?.observe(host)
    document.addEventListener('visibilitychange', onVisibilityChange)
    if (document.visibilityState === 'visible') frameId = window.requestAnimationFrame(renderFrame)
    onQualityChange?.(quality)

    return () => {
      window.removeEventListener('resize', resize)
      resizeObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.cancelAnimationFrame(frameId)
      controls.dispose()
      particleGeometry.dispose()
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry?.dispose()
          const material = object.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material?.dispose()
        }
      })
      renderer.dispose()
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement)
    }
  }, [state, compact, quality, onRendererStatus, onQualityChange])

  return (
    <div ref={hostRef} className={`atlas-hologram ${state}`} aria-label={`ATLAS: ${state}`} role="img">
    </div>
  )
}
