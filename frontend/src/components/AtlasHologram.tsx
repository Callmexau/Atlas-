import { useEffect, useLayoutEffect, useRef } from 'react'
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
  inputLevel?: number
  outputLevel?: number
  onRendererStatus?: (available: boolean) => void
  onQualityChange?: (quality: GraphicsQuality) => void
}

type MotionProfile = {
  expansion: number
  focus: number
  activity: number
  speed: number
  pulse: number
}

type NeuralNode = {
  base: THREE.Vector3
  position: THREE.Vector3
  phase: number
  depth: number
  size: number
}

type NeuralTopology = {
  nodes: NeuralNode[]
  edges: Array<[number, number]>
  facets: Array<[number, number, number]>
}

const visualStates: AtlasVisualState[] = [
  'idle', 'listening', 'transcribing', 'reasoning', 'searching', 'executing',
  'synthesizing', 'speaking', 'interrupted', 'error', 'emergency', 'standby',
  'privacy', 'muted', 'recording', 'paused',
]

const palettes: Record<AtlasVisualState, [string, string]> = {
  idle: ['#9bdde0', '#7283bd'],
  listening: ['#a4e8d6', '#76b4c6'],
  transcribing: ['#acd9e8', '#9187d0'],
  reasoning: ['#b2c8f2', '#8e83ce'],
  searching: ['#b7b0ef', '#7ba5c4'],
  executing: ['#e1c58b', '#93a4c1'],
  synthesizing: ['#a9dce6', '#899bd0'],
  speaking: ['#b3e8ec', '#91a5e0'],
  interrupted: ['#d9c38b', '#af8d9f'],
  error: ['#d8a4a8', '#a88194'],
  emergency: ['#e59b9d', '#a86d7a'],
  standby: ['#d1bd8c', '#9c8a68'],
  privacy: ['#b3a5cd', '#776e91'],
  muted: ['#a4afb1', '#78848a'],
  recording: ['#d4a0a5', '#987b8d'],
  paused: ['#d1bd8c', '#9c8a68'],
}

const motionProfiles: Record<AtlasVisualState, MotionProfile> = {
  idle: { expansion: 0, focus: 0, activity: 0.25, speed: 0.32, pulse: 0.015 },
  listening: { expansion: 0.16, focus: 0, activity: 0.58, speed: 0.58, pulse: 0.035 },
  transcribing: { expansion: 0.02, focus: 0.38, activity: 0.64, speed: 0.72, pulse: 0.025 },
  reasoning: { expansion: 0.05, focus: 0.28, activity: 0.88, speed: 0.92, pulse: 0.03 },
  searching: { expansion: 0.1, focus: 0.12, activity: 0.78, speed: 0.82, pulse: 0.035 },
  executing: { expansion: 0.06, focus: 0.62, activity: 0.74, speed: 0.78, pulse: 0.04 },
  synthesizing: { expansion: 0.01, focus: 0.08, activity: 0.38, speed: 0.4, pulse: 0.02 },
  speaking: { expansion: 0.1, focus: 0.02, activity: 0.55, speed: 0.48, pulse: 0.035 },
  interrupted: { expansion: -0.04, focus: 0.5, activity: 0.22, speed: 0.12, pulse: 0.01 },
  error: { expansion: -0.09, focus: 0.18, activity: 0.2, speed: 0.16, pulse: 0.008 },
  emergency: { expansion: -0.12, focus: 0.46, activity: 0.48, speed: 0.22, pulse: 0.02 },
  standby: { expansion: -0.07, focus: 0.08, activity: 0.18, speed: 0.18, pulse: 0.008 },
  privacy: { expansion: -0.16, focus: 0.18, activity: 0.04, speed: 0.04, pulse: 0 },
  muted: { expansion: -0.12, focus: 0.08, activity: 0.08, speed: 0.08, pulse: 0 },
  recording: { expansion: 0.06, focus: 0, activity: 0.45, speed: 0.38, pulse: 0.025 },
  paused: { expansion: -0.04, focus: 0.12, activity: 0.16, speed: 0.14, pulse: 0.008 },
}

const glyphPatterns: Array<Array<[number, number]>> = [
  [[0, 0.13], [0.08, 0.02], [0, -0.1], [-0.08, 0.02], [0, 0.13]],
  [[-0.09, 0.08], [0.08, 0.08], [-0.02, 0.08], [-0.02, -0.1], [-0.09, -0.1], [0.08, -0.1]],
  [[-0.1, -0.06], [0.02, 0.11], [0.11, -0.02], [0.02, -0.02], [0.02, -0.12]],
  [[-0.1, 0.1], [0.1, 0.1], [0, 0.1], [0, -0.1], [-0.1, -0.1], [0.1, -0.1]],
  [[-0.1, -0.1], [0, 0.1], [0.1, -0.1], [-0.06, -0.02], [0.06, -0.02]],
  [[-0.1, 0.06], [0.1, 0.06], [0.1, -0.06], [-0.1, -0.06], [0, 0.14], [0, -0.14]],
]

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function createGlyphGeometry(): THREE.BufferGeometry {
  const pattern = glyphPatterns[Math.floor(Math.random() * glyphPatterns.length)]
  const vertices: number[] = []
  for (let index = 0; index < pattern.length - 1; index += 1) {
    vertices.push(
      pattern[index][0], pattern[index][1], 0,
      pattern[index + 1][0], pattern[index + 1][1], 0,
    )
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  return geometry
}

function createNeuralTopology(): NeuralTopology {
  const nodes: NeuralNode[] = [{
    base: new THREE.Vector3(),
    position: new THREE.Vector3(),
    phase: 0,
    depth: 0,
    size: 1.7,
  }]
  const edges: Array<[number, number]> = []
  const facets: Array<[number, number, number]> = []
  const directions = [
    new THREE.Vector3(-0.88, 0.57, 0.26),
    new THREE.Vector3(0.76, 0.39, -0.46),
    new THREE.Vector3(-0.2, -0.92, 0.31),
    new THREE.Vector3(0.55, -0.48, -0.68),
    new THREE.Vector3(0.18, 0.62, 0.77),
    new THREE.Vector3(-0.35, -0.17, -0.92),
  ]

  const growBranch = (
    startIndex: number,
    direction: THREE.Vector3,
    length: number,
    steps: number,
    depth: number,
    phase: number,
  ): number => {
    let parentIndex = startIndex
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps
      const bend = Math.sin(phase + step * 0.83) * 0.085 * progress
      const base = nodes[parentIndex].base.clone()
        .addScaledVector(direction, length / steps)
        .add(new THREE.Vector3(
          direction.y * bend,
          -direction.x * bend,
          Math.sin(phase * 0.71 + step) * 0.045 * progress,
        ))
      const index = nodes.length
      nodes.push({
        base,
        position: base.clone(),
        phase: phase + step * 1.7,
        depth,
        size: (depth === 0 ? 1 : depth === 1 ? 0.78 : 0.62) * (0.82 + Math.random() * 0.36),
      })
      edges.push([parentIndex, index])
      parentIndex = index
    }

    if (depth < 2) {
      const tangent = direction.clone().cross(
        Math.abs(direction.z) > 0.8
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1),
      ).normalize()
      const leftDirection = direction.clone()
        .applyAxisAngle(tangent, -(0.48 + Math.random() * 0.32))
        .add(new THREE.Vector3(0, -0.12, -0.08))
        .normalize()
      const rightDirection = direction.clone()
        .applyAxisAngle(tangent, 0.48 + Math.random() * 0.32)
        .add(new THREE.Vector3(0, 0.12, 0.08))
        .normalize()
      const left = growBranch(parentIndex, leftDirection, length * 0.55, Math.max(2, steps - 1), depth + 1, phase + 1.4)
      const right = growBranch(parentIndex, rightDirection, length * 0.51, Math.max(2, steps - 1), depth + 1, phase + 3.2)
      facets.push([parentIndex, left, right])
    }
    return parentIndex
  }

  directions.forEach((direction, index) => {
    growBranch(
      0,
      direction.normalize(),
      1.02 + (index % 3) * 0.12 + Math.random() * 0.12,
      4,
      0,
      0.8 + index * 2.37,
    )
  })
  return { nodes, edges, facets }
}

export default function AtlasHologram({
  state,
  compact = false,
  quality = 'balanced',
  inputLevel = 0,
  outputLevel = 0,
  onRendererStatus,
  onQualityChange,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  const qualityRef = useRef(quality)
  const inputLevelRef = useRef(inputLevel)
  const outputLevelRef = useRef(outputLevel)
  const rendererStatusRef = useRef(onRendererStatus)
  const qualityChangeRef = useRef(onQualityChange)
  const renderStaticRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    stateRef.current = state
    qualityRef.current = quality
    inputLevelRef.current = inputLevel
    outputLevelRef.current = outputLevel
    rendererStatusRef.current = onRendererStatus
    qualityChangeRef.current = onQualityChange
  }, [state, quality, inputLevel, outputLevel, onRendererStatus, onQualityChange])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.classList.remove('fallback')
    host.querySelector('.fallback-neural')?.remove()

    const qualitySettings: Record<GraphicsQuality, {
      pixelRatio: number
      nodes: number
      facets: number
      particles: number
      runes: number
      shards: number
    }> = {
      low: { pixelRatio: 0.75, nodes: 48, facets: 12, particles: 28, runes: 4, shards: 4 },
      balanced: { pixelRatio: 1, nodes: 78, facets: 26, particles: 56, runes: 8, shards: 7 },
      high: { pixelRatio: 1.2, nodes: 109, facets: 42, particles: 90, runes: 12, shards: 10 },
    }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: qualityRef.current !== 'low',
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch (error) {
      console.error('AtlasHologram: création du renderer WebGL impossible.', error)
      rendererStatusRef.current?.(false)
      host.classList.add('fallback')
      const fallback = document.createElement('div')
      fallback.className = 'fallback-neural'
      fallback.innerHTML = '<i></i><i></i><i></i><i></i><i></i>'
      host.prepend(fallback)
      return
    }

    rendererStatusRef.current?.(true)
    let activeQuality = qualityRef.current
    let lastRequestedQuality = qualityRef.current
    let qualityController = new FrameQualityController(activeQuality)
    const setRendererSize = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualitySettings[activeQuality].pixelRatio))
      renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight))
    }
    setRendererSize()
    host.appendChild(renderer.domElement)
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 30)
    camera.position.set(0, 0.12, 5.1)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.enableDamping = true
    controls.dampingFactor = 0.045
    controls.minDistance = 3.3
    controls.maxDistance = 7.5
    controls.rotateSpeed = 0.5

    const topology = createNeuralTopology()
    const hologram = new THREE.Group()
    scene.add(hologram)
    const lattice = new THREE.Group()
    hologram.add(lattice)
    const core = new THREE.Group()
    hologram.add(core)

    const paletteByState = new Map<AtlasVisualState, { primary: THREE.Color; secondary: THREE.Color }>()
    for (const visualState of visualStates) {
      const [primary, secondary] = palettes[visualState]
      paletteByState.set(visualState, {
        primary: new THREE.Color(primary),
        secondary: new THREE.Color(secondary),
      })
    }
    const initialPalette = paletteByState.get(stateRef.current)
    const primaryColor = initialPalette?.primary.clone() ?? new THREE.Color('#9bdde0')
    const secondaryColor = initialPalette?.secondary.clone() ?? new THREE.Color('#7283bd')
    const currentPrimary = primaryColor.clone()
    const currentSecondary = secondaryColor.clone()

    const facetPositions = new Float32Array(topology.facets.length * 9)
    const facetGeometry = new THREE.BufferGeometry()
    const facetAttribute = new THREE.BufferAttribute(facetPositions, 3)
    facetAttribute.setUsage(THREE.DynamicDrawUsage)
    facetGeometry.setAttribute('position', facetAttribute)
    const facetMaterial = new THREE.MeshBasicMaterial({
      color: secondaryColor,
      transparent: true,
      opacity: 0.09,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    lattice.add(new THREE.Mesh(facetGeometry, facetMaterial))

    const edgePositions = new Float32Array(topology.edges.length * 6)
    const edgeGeometry = new THREE.BufferGeometry()
    const edgeAttribute = new THREE.BufferAttribute(edgePositions, 3)
    edgeAttribute.setUsage(THREE.DynamicDrawUsage)
    edgeGeometry.setAttribute('position', edgeAttribute)
    const edgeMaterial = new THREE.LineBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    lattice.add(new THREE.LineSegments(edgeGeometry, edgeMaterial))

    const nodeMaterial = new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const nodeMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.027, 0),
      nodeMaterial,
      topology.nodes.length,
    )
    nodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    topology.nodes.forEach((node, index) => {
      const color = primaryColor.clone().lerp(secondaryColor, node.depth * 0.24)
      nodeMesh.setColorAt(index, color)
    })
    if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true
    lattice.add(nodeMesh)

    const coreShell = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.31, 1),
      new THREE.MeshBasicMaterial({
        color: secondaryColor,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    core.add(coreShell)
    const innerCrystal = new THREE.Mesh(
      new THREE.TetrahedronGeometry(0.2, 1),
      new THREE.MeshBasicMaterial({
        color: primaryColor,
        wireframe: true,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    core.add(innerCrystal)
    const coreLight = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.075, 1),
      new THREE.MeshBasicMaterial({
        color: '#e8ffff',
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    core.add(coreLight)

    const shardCount = 10
    const shardMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.075, 0),
      new THREE.MeshBasicMaterial({
        color: secondaryColor,
        wireframe: true,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      shardCount,
    )
    shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    lattice.add(shardMesh)
    const shardNodes = Array.from({ length: shardCount }, (_, index) =>
      Math.floor((index + 1) * (topology.nodes.length - 1) / (shardCount + 1)))

    const runeMaterial = new THREE.LineBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const runeCandidates = topology.nodes
      .map((node, index) => ({ node, index }))
      .filter(({ node, index }) => index > 0 && (node.depth === 0 || index % 7 === 0))
    const runes = runeCandidates.slice(0, 12).map(({ node, index }) => {
      const group = new THREE.Group()
      group.add(new THREE.LineSegments(createGlyphGeometry(), runeMaterial))
      lattice.add(group)
      return {
        group,
        nodeIndex: index,
        normal: node.base.clone().normalize(),
        phase: node.phase,
        scale: 0.48 + Math.random() * 0.48,
      }
    })

    const maxParticles = 90
    const particlePositions = new Float32Array(maxParticles * 3)
    const particleGeometry = new THREE.BufferGeometry()
    const particleAttribute = new THREE.BufferAttribute(particlePositions, 3)
    particleAttribute.setUsage(THREE.DynamicDrawUsage)
    particleGeometry.setAttribute('position', particleAttribute)
    const particleMaterial = new THREE.PointsMaterial({
      color: secondaryColor,
      size: 0.017,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    })
    lattice.add(new THREE.Points(particleGeometry, particleMaterial))
    const streamPaths = Array.from({ length: maxParticles }, (_, index) => ({
      edgeIndex: (index * 17 + Math.floor(Math.random() * topology.edges.length)) % topology.edges.length,
      phase: Math.random(),
      speed: 0.24 + Math.random() * 0.48,
    }))

    const applyQuality = (nextQuality: GraphicsQuality) => {
      activeQuality = nextQuality
      setRendererSize()
      const settings = qualitySettings[activeQuality]
      const visibleNodes = Math.min(topology.nodes.length, settings.nodes)
      nodeMesh.count = visibleNodes
      edgeGeometry.setDrawRange(0, Math.max(0, visibleNodes - 1) * 2)
      facetGeometry.setDrawRange(0, Math.min(topology.facets.length, settings.facets) * 3)
      particleGeometry.setDrawRange(0, Math.min(maxParticles, settings.particles))
      shardMesh.count = Math.min(shardCount, settings.shards)
      runes.forEach((rune, index) => {
        rune.group.visible = index < settings.runes
      })
      particleMaterial.size = activeQuality === 'low' ? 0.014 : 0.017
      qualityChangeRef.current?.(activeQuality)
    }
    applyQuality(activeQuality)

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = reducedMotionQuery.matches
    let elapsed = 0
    let lastFrame = performance.now()
    let frameId = 0
    let open = 0
    let focus = 0
    let activity = 0.25
    let pointerX = 0
    let pointerY = 0
    let pointerTargetX = 0
    let pointerTargetY = 0
    const zAxis = new THREE.Vector3(0, 0, 1)
    const instanceMatrix = new THREE.Matrix4()
    const instanceRotation = new THREE.Quaternion()
    const instanceScale = new THREE.Vector3()
    const instancePosition = new THREE.Vector3()

    const draw = (now: number) => {
      if (document.visibilityState !== 'visible') return
      const frameDuration = Math.min(now - lastFrame, 250)
      const deltaSeconds = Math.min(frameDuration / 1000, 0.05)
      lastFrame = now
      if (qualityRef.current !== lastRequestedQuality) {
        lastRequestedQuality = qualityRef.current
        qualityController = new FrameQualityController(lastRequestedQuality)
        applyQuality(lastRequestedQuality)
      }
      if (reducedMotion) {
        elapsed = 0
      } else {
        elapsed += deltaSeconds
        const nextQuality = qualityController.observe(frameDuration)
        if (nextQuality) applyQuality(nextQuality)
      }

      const currentState = stateRef.current
      const profile = motionProfiles[currentState]
      const signalSource = currentState === 'listening'
        ? inputLevelRef.current
        : currentState === 'speaking'
          ? outputLevelRef.current
          : 0
      const signal = reducedMotion ? 0 : clamp(signalSource * 12, 0, 1)
      const blend = reducedMotion
        ? 1
        : 1 - Math.exp(-deltaSeconds * (currentState === 'interrupted' ? 7 : 2.8))
      open += (profile.expansion - open) * blend
      focus += (profile.focus - focus) * blend
      activity += (profile.activity - activity) * blend

      const palette = paletteByState.get(currentState)
      if (palette) {
        currentPrimary.lerp(palette.primary, blend)
        currentSecondary.lerp(palette.secondary, blend)
      }
      edgeMaterial.color.copy(currentPrimary)
      runeMaterial.color.copy(currentPrimary)
      particleMaterial.color.copy(currentSecondary)
      nodeMaterial.color.copy(currentPrimary)
      facetMaterial.color.copy(currentSecondary)
      coreShell.material.color.copy(currentSecondary)
      innerCrystal.material.color.copy(currentPrimary)
      shardMesh.material.color.copy(currentSecondary)
      coreLight.material.opacity = 0.66 + profile.pulse + signal * 0.2
      edgeMaterial.opacity = 0.18 + activity * 0.28 + signal * 0.18
      runeMaterial.opacity = 0.22 + activity * 0.28 + signal * 0.16
      particleMaterial.opacity = 0.28 + activity * 0.38 + signal * 0.24
      facetMaterial.opacity = 0.055 + activity * 0.12

      if (!reducedMotion) {
        const breath = Math.sin(elapsed * 0.55) * 0.012
          + Math.sin(elapsed * 0.19 + 0.7) * 0.008
        const voiceExpansion = signal * (currentState === 'listening' || currentState === 'speaking' ? 0.13 : 0.035)
        const reach = 1 + open * 0.17 - focus * 0.15 + voiceExpansion
        hologram.scale.set(1 + breath + open * 0.08, 1 - breath * 0.4 + open * 0.1, 1 + breath + open * 0.12)
        hologram.rotation.y = Math.sin(elapsed * 0.17) * 0.045 + pointerX * 0.035
        hologram.rotation.x = Math.sin(elapsed * 0.13 + 0.7) * 0.035 + pointerY * 0.035
        hologram.position.set(pointerX * 0.065, pointerY * 0.045, 0)
        pointerX += (pointerTargetX - pointerX) * (1 - Math.exp(-deltaSeconds * 1.4))
        pointerY += (pointerTargetY - pointerY) * (1 - Math.exp(-deltaSeconds * 1.4))
        core.rotation.set(elapsed * 0.19, -elapsed * 0.27, elapsed * 0.14)
        core.scale.setScalar(1 + profile.pulse + signal * 0.2 + Math.sin(elapsed * 1.2) * 0.012)
        lattice.rotation.set(Math.sin(elapsed * 0.11) * 0.025, Math.sin(elapsed * 0.09) * 0.035, 0)

        topology.nodes.forEach((node, index) => {
          const wave = Math.sin(elapsed * (0.72 + node.depth * 0.11) + node.phase)
            * (0.009 + activity * 0.026 + signal * 0.025)
          node.position.copy(node.base).multiplyScalar(reach)
          node.position.x += Math.sin(elapsed * 0.41 + node.phase) * wave
          node.position.y += Math.cos(elapsed * 0.37 + node.phase * 1.3) * wave
          node.position.z += Math.sin(elapsed * 0.29 + node.phase * 0.8) * wave * 1.4
          if (index >= nodeMesh.count) return
          instancePosition.copy(node.position)
          instanceRotation.setFromEuler(new THREE.Euler(
            elapsed * 0.14 + node.phase,
            elapsed * 0.11 - node.phase,
            elapsed * 0.09,
          ))
          const nodePulse = node.size * (0.82 + activity * 0.22 + signal * 0.28)
          instanceScale.setScalar(nodePulse)
          instanceMatrix.compose(instancePosition, instanceRotation, instanceScale)
          nodeMesh.setMatrixAt(index, instanceMatrix)
        })
        nodeMesh.instanceMatrix.needsUpdate = true

        const edgeCount = Math.min(topology.edges.length, nodeMesh.count - 1)
        for (let index = 0; index < edgeCount; index += 1) {
          const [start, end] = topology.edges[index]
          const offset = index * 6
          edgePositions[offset] = topology.nodes[start].position.x
          edgePositions[offset + 1] = topology.nodes[start].position.y
          edgePositions[offset + 2] = topology.nodes[start].position.z
          edgePositions[offset + 3] = topology.nodes[end].position.x
          edgePositions[offset + 4] = topology.nodes[end].position.y
          edgePositions[offset + 5] = topology.nodes[end].position.z
        }
        edgeAttribute.needsUpdate = true

        const facetCount = Math.min(topology.facets.length, qualitySettings[activeQuality].facets)
        for (let index = 0; index < facetCount; index += 1) {
          const [first, second, third] = topology.facets[index]
          const vertices = [topology.nodes[first].position, topology.nodes[second].position, topology.nodes[third].position]
          for (let vertex = 0; vertex < 3; vertex += 1) {
            const offset = index * 9 + vertex * 3
            facetPositions[offset] = vertices[vertex].x
            facetPositions[offset + 1] = vertices[vertex].y
            facetPositions[offset + 2] = vertices[vertex].z
          }
        }
        facetAttribute.needsUpdate = true

        runes.forEach((rune) => {
          const node = topology.nodes[rune.nodeIndex]
          rune.group.position.copy(node.position)
          rune.group.quaternion.setFromUnitVectors(zAxis, rune.normal)
          rune.group.rotateZ(rune.phase + elapsed * 0.07 * profile.speed)
          rune.group.scale.setScalar(rune.scale * (1 - focus * 0.24 + signal * 0.14))
        })

        for (let index = 0; index < shardMesh.count; index += 1) {
          const node = topology.nodes[shardNodes[index]]
          instancePosition.copy(node.position)
          instancePosition.x += Math.sin(elapsed * 0.38 + index * 2.1) * (0.04 + open * 0.07)
          instancePosition.z += Math.cos(elapsed * 0.31 + index * 1.7) * (0.05 + signal * 0.07)
          instanceRotation.setFromEuler(new THREE.Euler(
            elapsed * (0.11 + index * 0.003),
            elapsed * (0.16 + index * 0.004),
            elapsed * 0.08,
          ))
          instanceScale.setScalar(0.7 + Math.sin(elapsed * 0.47 + index) * 0.12 + activity * 0.12)
          instanceMatrix.compose(instancePosition, instanceRotation, instanceScale)
          shardMesh.setMatrixAt(index, instanceMatrix)
        }
        shardMesh.instanceMatrix.needsUpdate = true

        const particleCount = Math.min(maxParticles, qualitySettings[activeQuality].particles)
        for (let index = 0; index < particleCount; index += 1) {
          const path = streamPaths[index]
          const [start, end] = topology.edges[path.edgeIndex]
          const progress = (elapsed * path.speed * (0.3 + profile.activity) + path.phase) % 1
          const from = topology.nodes[start].position
          const to = topology.nodes[end].position
          particlePositions[index * 3] = from.x + (to.x - from.x) * progress
          particlePositions[index * 3 + 1] = from.y + (to.y - from.y) * progress
          particlePositions[index * 3 + 2] = from.z + (to.z - from.z) * progress
        }
        particleAttribute.needsUpdate = true
      } else {
        hologram.scale.set(1 + open * 0.08, 1 + open * 0.1, 1 + open * 0.12)
        hologram.rotation.set(0, 0, 0)
        hologram.position.set(0, 0, 0)
        core.rotation.set(0, 0, 0)
        lattice.rotation.set(0, 0, 0)
        core.scale.setScalar(1 + profile.pulse)
        topology.nodes.forEach((node, index) => {
          node.position.copy(node.base).multiplyScalar(1 + open * 0.17 - focus * 0.15)
          if (index >= nodeMesh.count) return
          instancePosition.copy(node.position)
          instanceRotation.identity()
          instanceScale.setScalar(node.size)
          instanceMatrix.compose(instancePosition, instanceRotation, instanceScale)
          nodeMesh.setMatrixAt(index, instanceMatrix)
        })
        nodeMesh.instanceMatrix.needsUpdate = true
        topology.edges.slice(0, Math.max(0, nodeMesh.count - 1)).forEach(([start, end], index) => {
          const offset = index * 6
          edgePositions[offset] = topology.nodes[start].position.x
          edgePositions[offset + 1] = topology.nodes[start].position.y
          edgePositions[offset + 2] = topology.nodes[start].position.z
          edgePositions[offset + 3] = topology.nodes[end].position.x
          edgePositions[offset + 4] = topology.nodes[end].position.y
          edgePositions[offset + 5] = topology.nodes[end].position.z
        })
        edgeAttribute.needsUpdate = true
        const facetCount = Math.min(topology.facets.length, qualitySettings[activeQuality].facets)
        for (let index = 0; index < facetCount; index += 1) {
          const [first, second, third] = topology.facets[index]
          const firstPosition = topology.nodes[first].position
          const secondPosition = topology.nodes[second].position
          const thirdPosition = topology.nodes[third].position
          const offset = index * 9
          facetPositions[offset] = firstPosition.x
          facetPositions[offset + 1] = firstPosition.y
          facetPositions[offset + 2] = firstPosition.z
          facetPositions[offset + 3] = secondPosition.x
          facetPositions[offset + 4] = secondPosition.y
          facetPositions[offset + 5] = secondPosition.z
          facetPositions[offset + 6] = thirdPosition.x
          facetPositions[offset + 7] = thirdPosition.y
          facetPositions[offset + 8] = thirdPosition.z
        }
        facetAttribute.needsUpdate = true
        runes.forEach((rune) => {
          rune.group.position.copy(topology.nodes[rune.nodeIndex].position)
          rune.group.quaternion.setFromUnitVectors(zAxis, rune.normal)
          rune.group.scale.setScalar(rune.scale * (1 - focus * 0.24))
        })
        for (let index = 0; index < shardMesh.count; index += 1) {
          instancePosition.copy(topology.nodes[shardNodes[index]].position)
          instanceRotation.identity()
          instanceScale.setScalar(0.7)
          instanceMatrix.compose(instancePosition, instanceRotation, instanceScale)
          shardMesh.setMatrixAt(index, instanceMatrix)
        }
        shardMesh.instanceMatrix.needsUpdate = true
        const particleCount = Math.min(maxParticles, qualitySettings[activeQuality].particles)
        for (let index = 0; index < particleCount; index += 1) {
          const path = streamPaths[index]
          const [start, end] = topology.edges[path.edgeIndex]
          const from = topology.nodes[start].position
          const to = topology.nodes[end].position
          particlePositions[index * 3] = from.x + (to.x - from.x) * path.phase
          particlePositions[index * 3 + 1] = from.y + (to.y - from.y) * path.phase
          particlePositions[index * 3 + 2] = from.z + (to.z - from.z) * path.phase
        }
        particleAttribute.needsUpdate = true
      }

      controls.update()
      renderer.render(scene, camera)
    }

    const animate = (now: number) => {
      if (document.visibilityState !== 'visible' || reducedMotion) {
        frameId = 0
        return
      }
      draw(now)
      frameId = window.requestAnimationFrame(animate)
    }
    const renderStatic = () => draw(performance.now())
    renderStaticRef.current = renderStatic

    const resize = () => {
      camera.aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight)
      camera.updateProjectionMatrix()
      setRendererSize()
      if (reducedMotion) renderStatic()
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        window.cancelAnimationFrame(frameId)
        frameId = 0
      } else if (reducedMotion) {
        renderStatic()
      } else if (!frameId) {
        lastFrame = performance.now()
        frameId = window.requestAnimationFrame(animate)
      }
    }
    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches
      window.cancelAnimationFrame(frameId)
      frameId = 0
      lastFrame = performance.now()
      if (document.visibilityState !== 'visible') return
      if (reducedMotion) renderStatic()
      else frameId = window.requestAnimationFrame(animate)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const bounds = host.getBoundingClientRect()
      pointerTargetX = clamp((event.clientX - bounds.left) / Math.max(bounds.width, 1) * 2 - 1, -1, 1)
      pointerTargetY = clamp(1 - (event.clientY - bounds.top) / Math.max(bounds.height, 1) * 2, -1, 1)
    }
    const onPointerLeave = () => {
      pointerTargetX = 0
      pointerTargetY = 0
    }
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    resizeObserver?.observe(host)
    window.addEventListener('resize', resize)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerleave', onPointerLeave)
    document.addEventListener('visibilitychange', onVisibilityChange)
    reducedMotionQuery.addEventListener('change', onMotionPreferenceChange)
    if (reducedMotion) renderStatic()
    else frameId = window.requestAnimationFrame(animate)

    return () => {
      renderStaticRef.current = null
      window.removeEventListener('resize', resize)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerleave', onPointerLeave)
      resizeObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      reducedMotionQuery.removeEventListener('change', onMotionPreferenceChange)
      window.cancelAnimationFrame(frameId)
      controls.dispose()
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.LineSegments) {
          object.geometry?.dispose()
          const material = object.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material?.dispose()
        }
      })
      renderer.dispose()
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement)
    }
  }, [compact])

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      renderStaticRef.current?.()
    }
  }, [state, inputLevel, outputLevel, quality])

  return (
    <div
      ref={hostRef}
      className={`atlas-hologram${compact ? ' compact' : ''} ${state}`}
      aria-label={`A.T.L.A.S. : ${state}`}
      role="img"
    />
  )
}
