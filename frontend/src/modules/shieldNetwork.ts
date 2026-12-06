export type GraphicsQuality = 'low' | 'balanced' | 'high'
export type InputMode = 'none' | 'keyboard' | 'mouse' | 'touch' | 'pen' | 'voice'
export type LayoutClass = 'mobile' | 'tablet' | 'desktop'
export type NetworkQuality = 'offline' | 'constrained' | 'good' | 'unknown'

type NetworkInformationLike = EventTarget & {
  effectiveType?: string
  rtt?: number
  downlink?: number
}

type NavigatorWithCapabilities = Navigator & {
  connection?: NetworkInformationLike
  deviceMemory?: number
}

export type EnvironmentSnapshot = {
  viewport: {
    width: number
    height: number
    layout: LayoutClass
  }
  device: {
    memoryGiB: number | null
    logicalCores: number | null
    devicePixelRatio: number
    touchAvailable: boolean
    pointerMode: 'coarse' | 'fine' | 'none'
    reducedMotion: boolean
  }
  input: {
    lastObserved: InputMode
    speechRecognitionAvailable: boolean
    speechSynthesisAvailable: boolean
  }
  network: {
    browserOnline: boolean
    effectiveType: string | null
    rttMs: number | null
    downlinkMbps: number | null
    quality: NetworkQuality
    backendReachable: boolean | null
    backendLatencyMs: number | null
  }
  recommendedGraphicsQuality: GraphicsQuality
}

const inputEventName = 'shield-network-input'

type BrowserSpeechApis = Window & {
  SpeechRecognition?: unknown
  webkitSpeechRecognition?: unknown
}

function isInputMode(value: unknown): value is InputMode {
  return value === 'none'
    || value === 'keyboard'
    || value === 'mouse'
    || value === 'touch'
    || value === 'pen'
    || value === 'voice'
}

export function reportObservedInput(mode: InputMode): void {
  window.dispatchEvent(new CustomEvent(inputEventName, { detail: mode }))
}

function measuredNumber(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : null
}

export function recommendGraphicsQuality(
  memoryGiB: number | null,
  logicalCores: number | null,
): GraphicsQuality {
  if ((memoryGiB !== null && memoryGiB <= 2) || (logicalCores !== null && logicalCores <= 2)) {
    return 'low'
  }
  if (memoryGiB !== null && memoryGiB >= 8 && logicalCores !== null && logicalCores >= 8) {
    return 'high'
  }
  return 'balanced'
}

function layoutFor(width: number): LayoutClass {
  if (width <= 600) return 'mobile'
  if (width <= 900) return 'tablet'
  return 'desktop'
}

function networkQuality(
  browserOnline: boolean,
  effectiveType: string | null,
  rttMs: number | null,
  downlinkMbps: number | null,
): NetworkQuality {
  if (!browserOnline) return 'offline'
  if (
    effectiveType === 'slow-2g'
    || effectiveType === '2g'
    || (rttMs !== null && rttMs > 500)
    || (downlinkMbps !== null && downlinkMbps < 0.5)
  ) {
    return 'constrained'
  }
  if (
    effectiveType === '4g'
    || (rttMs !== null && rttMs < 200)
    || (downlinkMbps !== null && downlinkMbps >= 2)
  ) {
    return 'good'
  }
  return 'unknown'
}

function readSnapshot(
  lastObservedInput: InputMode,
  backendReachable: boolean | null,
  backendLatencyMs: number | null,
): EnvironmentSnapshot {
  const navigatorInfo = navigator as NavigatorWithCapabilities
  const connection = navigatorInfo.connection
  const speechApis = window as BrowserSpeechApis
  const width = window.innerWidth
  const memoryGiB = measuredNumber(navigatorInfo.deviceMemory)
  const logicalCores = measuredNumber(navigatorInfo.hardwareConcurrency)

  return {
    viewport: {
      width,
      height: window.innerHeight,
      layout: layoutFor(width),
    },
    device: {
      memoryGiB,
      logicalCores,
      devicePixelRatio: window.devicePixelRatio || 1,
      touchAvailable: navigatorInfo.maxTouchPoints > 0 || 'ontouchstart' in window,
      pointerMode: window.matchMedia('(pointer: coarse)').matches
        ? 'coarse'
        : window.matchMedia('(pointer: fine)').matches
          ? 'fine'
          : 'none',
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    },
    input: {
      lastObserved: lastObservedInput,
      speechRecognitionAvailable: Boolean(speechApis.SpeechRecognition || speechApis.webkitSpeechRecognition),
      speechSynthesisAvailable: 'speechSynthesis' in window,
    },
    network: {
      browserOnline: navigatorInfo.onLine,
      effectiveType: connection?.effectiveType || null,
      rttMs: measuredNumber(connection?.rtt),
      downlinkMbps: measuredNumber(connection?.downlink),
      quality: networkQuality(
        navigatorInfo.onLine,
        connection?.effectiveType || null,
        measuredNumber(connection?.rtt),
        measuredNumber(connection?.downlink),
      ),
      backendReachable,
      backendLatencyMs,
    },
    recommendedGraphicsQuality: recommendGraphicsQuality(memoryGiB, logicalCores),
  }
}

export function subscribeToEnvironment(
  healthEndpoint: string,
  onChange: (snapshot: EnvironmentSnapshot) => void,
): () => void {
  let lastObservedInput: InputMode = 'none'
  let backendReachable: boolean | null = null
  let backendLatencyMs: number | null = null
  let probeController: AbortController | null = null
  let disposed = false

  const publish = () => {
    if (!disposed) onChange(readSnapshot(lastObservedInput, backendReachable, backendLatencyMs))
  }
  const observePointer = (event: PointerEvent) => {
    lastObservedInput = event.pointerType === 'touch' || event.pointerType === 'pen'
      ? event.pointerType
      : 'mouse'
    publish()
  }
  const observeKeyboard = () => {
    lastObservedInput = 'keyboard'
    publish()
  }
  const observeApplicationInput = (event: Event) => {
    if (event instanceof CustomEvent && isInputMode(event.detail)) {
      lastObservedInput = event.detail
      publish()
    }
  }
  const onOnline = () => {
    publish()
    void probeBackend()
  }
  const onOffline = () => {
    probeController?.abort()
    probeController = null
    backendReachable = false
    backendLatencyMs = null
    publish()
  }
  const connection = (navigator as NavigatorWithCapabilities).connection

  async function probeBackend() {
    probeController?.abort()
    if (!navigator.onLine) {
      backendReachable = false
      backendLatencyMs = null
      publish()
      return
    }

    const controller = new AbortController()
    probeController = controller
    const timeout = window.setTimeout(() => controller.abort(), 3000)
    const startedAt = performance.now()
    try {
      const response = await fetch(healthEndpoint, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (probeController === controller) {
        backendLatencyMs = Math.round(performance.now() - startedAt)
        backendReachable = response.ok
      }
    } catch {
      if (probeController === controller) {
        backendReachable = false
        backendLatencyMs = null
      }
    } finally {
      window.clearTimeout(timeout)
      if (probeController === controller) probeController = null
      publish()
    }
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') void probeBackend()
  }

  window.addEventListener('resize', publish)
  window.addEventListener('pointerdown', observePointer, { passive: true })
  window.addEventListener('keydown', observeKeyboard)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  window.addEventListener(inputEventName, observeApplicationInput)
  document.addEventListener('visibilitychange', onVisibilityChange)
  connection?.addEventListener('change', publish)
  publish()
  const initialProbe = window.setTimeout(() => void probeBackend(), 100)
  let probeTimer = 0
  const scheduleProbe = () => {
    const constrained = !navigator.onLine
      || connection?.effectiveType === 'slow-2g'
      || connection?.effectiveType === '2g'
      || (connection?.rtt !== undefined && connection.rtt > 500)
    probeTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') void probeBackend()
      scheduleProbe()
    }, constrained ? 60000 : 30000)
  }
  scheduleProbe()

  return () => {
    disposed = true
    probeController?.abort()
    window.clearTimeout(initialProbe)
    window.clearTimeout(probeTimer)
    window.removeEventListener('resize', publish)
    window.removeEventListener('pointerdown', observePointer)
    window.removeEventListener('keydown', observeKeyboard)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    window.removeEventListener(inputEventName, observeApplicationInput)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    connection?.removeEventListener('change', publish)
  }
}

const qualityOrder: GraphicsQuality[] = ['low', 'balanced', 'high']

export class FrameQualityController {
  private current: GraphicsQuality
  private readonly ceiling: GraphicsQuality
  private elapsedMs = 0
  private totalFrameMs = 0
  private frameCount = 0
  private poorWindows = 0
  private goodWindows = 0

  constructor(initialQuality: GraphicsQuality) {
    this.current = initialQuality
    this.ceiling = initialQuality
  }

  observe(frameMs: number): GraphicsQuality | null {
    this.elapsedMs += frameMs
    this.totalFrameMs += frameMs
    this.frameCount += 1
    if (this.elapsedMs < 2000) return null

    const averageFrameMs = this.totalFrameMs / this.frameCount
    this.elapsedMs = 0
    this.totalFrameMs = 0
    this.frameCount = 0

    if (averageFrameMs > 30) {
      this.poorWindows += 1
      this.goodWindows = 0
    } else if (averageFrameMs < 20) {
      this.goodWindows += 1
      this.poorWindows = 0
    } else {
      this.poorWindows = 0
      this.goodWindows = 0
    }

    const currentIndex = qualityOrder.indexOf(this.current)
    const ceilingIndex = qualityOrder.indexOf(this.ceiling)
    if (this.poorWindows >= 2 && currentIndex > 0) {
      this.current = qualityOrder[currentIndex - 1]
      this.poorWindows = 0
      return this.current
    }
    if (this.goodWindows >= 4 && currentIndex < ceilingIndex) {
      this.current = qualityOrder[currentIndex + 1]
      this.goodWindows = 0
      return this.current
    }
    return null
  }
}
