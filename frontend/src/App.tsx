import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'
import './Knowledge.css'
import type { AtlasVisualState } from './components/AtlasHologram'
import { Chess, type Square } from 'chess.js'
import { normalizeRecoveryCommand, resetBrowserVoice } from './modules/recovery'
import {
  playElevenLabsStream,
  startGoogleSpeechStream,
  type StreamingRecognition,
} from './modules/fridayVoice'
import {
  streamCouncilRequest,
  type CouncilAgentStatus,
  type CouncilStatus,
} from './modules/council'
import {
  reportObservedInput,
  subscribeToEnvironment,
  type EnvironmentSnapshot,
  type GraphicsQuality,
} from './modules/shieldNetwork'

const AtlasHologram = lazy(() => import('./components/AtlasHologram'))

const moduleLabels: Record<string, string> = {
  Conversations: 'K.A.R.E.N. · CONVERSATIONS',
  Stratégie: 'V.I.S.I.O.N. · STRATÉGIE',
  Jeux: 'ATLAS GAMES',
  Mémoire: 'Griot · MÉMOIRE',
  Voix: 'F.R.I.D.A.Y. · VOIX',
  Récupération: 'J.A.R.V.I.S. · RECOVERY',
  Cyber: 'ULTRON CYBER',
  Environnement: 'S.H.I.E.L.D. NETWORK',
}

type Conversation = { id: number; title: string }
type Message = { id: number; role: 'user' | 'assistant'; content: string; provider: string; mode: string }
type MemoryItem = { id: number; key: string; value: string }
type MemoryCategory = 'working' | 'long_term' | 'procedural' | 'episodic' | 'knowledge'
type MemoryClassification = 'fact' | 'hypothesis' | 'opinion' | 'unknown'
type GriotMemory = {
  id: string
  category: MemoryCategory
  key: string
  content: string
  classification: MemoryClassification
  provenance: { source: string; reference?: string | null; consulted_at?: string | null }[]
  confidence: number | null
  conflict_ids: string[]
  created_at: string
  expires_at: string | null
  is_expired: boolean
}
type EvaluationRecord = {
  id: number
  run_id: string
  result_status: string
  elapsed_ms: number | null
  model_calls: number | null
  evidence_count: number | null
  cost_usd: number | null
  quality_scores: Record<string, number> | null
  created_at: string
}
type Provider = { provider: string; status: 'connected' | 'configuration_required' | 'disabled' | 'rate_limited' | 'error'; enabled: boolean; configured: boolean; model: string; detail: string }
type Status = { core: string; memory: string; sentinel: string; emergency_stop: boolean; active_provider: string | null; providers: Record<string, boolean> }
type RecoveryEvent = { id: number; level: string; category: string; description: string; created_at: string }
type RecoveryAction = 'voice_reset' | 'interaction_reset' | 'module_restart' | 'new_conversation' | 'emergency_stop' | 'incident'
type RecoveryEventStatus = 'success' | 'unavailable' | 'failed' | 'no_active_operation'
type VoiceProviderTest = { provider: string; status: 'connected' | 'configuration_required' | 'error'; detail: string }
type VoiceServiceStatus = {
  stt: {
    google: { configured: boolean; state: string }
    local: { configured: boolean; state: string }
    browser: { state: string }
  }
  tts: {
    elevenlabs: {
      configured: boolean
      voices: Record<'fr-FR' | 'en-GB', boolean>
      state: string
    }
    local: { configured: boolean; state: string }
    browser: { state: string }
  }
}
type VoiceRouteMode = 'browser' | 'cloud' | 'local' | 'hybrid'
type ActiveOperation = {
  id: string
  controller: AbortController
  timeoutId: number
  conversationId: number | null
  component: string
}
type AuthSessionStatus = {
  configured: boolean
  authenticated: boolean
  role: string | null
}

const API = 'http://127.0.0.1:8000'
const MAX_IMAGE_BYTES = 6 * 1024 * 1024

interface BrowserSpeechRecognitionResult {
  isFinal: boolean
  0: { transcript: string }
  length: number
}

interface BrowserSpeechRecognitionResultList {
  length: number
  [index: number]: BrowserSpeechRecognitionResult
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number
  results: BrowserSpeechRecognitionResultList
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  onstart: (() => void) | null
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null
  onerror: ((event: Event & { error: string }) => void) | null
  onend: (() => void) | null
}

interface BrowserSpeechRecognitionConstructor {
  new (): BrowserSpeechRecognition
}

declare global {
  interface Window {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor
  }
}

function App() {
  const [page, setPage] = useState('Accueil')
  const [authStatus, setAuthStatus] = useState<AuthSessionStatus | null>(null)
  const [authPassword, setAuthPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(true)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [memory, setMemory] = useState<MemoryItem[]>([])
  const [griotMemories, setGriotMemories] = useState<GriotMemory[]>([])
  const [evaluations, setEvaluations] = useState<EvaluationRecord[]>([])
  const [councilEvents, setCouncilEvents] = useState<RecoveryEvent[]>([])
  const [environment, setEnvironment] = useState<EnvironmentSnapshot | null>(null)
  const [renderQuality, setRenderQuality] = useState<GraphicsQuality>('balanced')
  const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [providers, setProviders] = useState<Provider[]>([])
  const [provider, setProvider] = useState('')
  const [input, setInput] = useState('')
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [councilMode, setCouncilMode] = useState(false)
  const [knowledgeEnabled, setKnowledgeEnabled] = useState(
    () => localStorage.getItem('atlas.knowledge.enabled') === 'true',
  )
  const [councilStatus, setCouncilStatus] = useState<CouncilStatus | null>(null)
  const [councilDiagnosticsError, setCouncilDiagnosticsError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [memoryKey, setMemoryKey] = useState('')
  const [memoryValue, setMemoryValue] = useState('')
  const [memorySearch, setMemorySearch] = useState('')
  const [griotCategory, setGriotCategory] = useState<MemoryCategory>('long_term')
  const [griotClassification, setGriotClassification] = useState<MemoryClassification>('unknown')
  const [griotKey, setGriotKey] = useState('')
  const [griotContent, setGriotContent] = useState('')
  const [griotSource, setGriotSource] = useState('Utilisateur')
  const [griotReference, setGriotReference] = useState('')
  const [griotConfidence, setGriotConfidence] = useState('')
  const [editingGriotId, setEditingGriotId] = useState<string | null>(null)
  const [backendError, setBackendError] = useState('')
  const [recoveryNotice, setRecoveryNotice] = useState('')
  const [recoveryEvents, setRecoveryEvents] = useState<RecoveryEvent[]>([])
  const [voiceStatus, setVoiceStatus] = useState<'inactif' | 'connexion' | 'écoute' | 'transcription' | 'réflexion' | 'synthèse' | 'parole' | 'erreur'>('inactif')
  const [voiceError, setVoiceError] = useState('')
  const [voiceMode, setVoiceMode] = useState(
    () => localStorage.getItem('atlas.voice.autoSpeak') === 'true',
  )
  const [voiceEnabled, setVoiceEnabled] = useState(
    () => localStorage.getItem('atlas.voice.enabled') !== 'false',
  )
  const [voiceRouteMode, setVoiceRouteMode] = useState<VoiceRouteMode>(() => {
    const saved = localStorage.getItem('atlas.voice.mode')
    return saved === 'cloud' || saved === 'local' || saved === 'hybrid' ? saved : 'browser'
  })
  const [autoVoiceFallback] = useState(
    () => localStorage.getItem('atlas.voice.autoFallback') === 'true',
  )
  const [voiceLanguage, setVoiceLanguage] = useState<'fr-FR' | 'en-GB'>(() =>
    localStorage.getItem('atlas.voice.language') === 'en-GB' ? 'en-GB' : 'fr-FR',
  )
  const [transcript, setTranscript] = useState('')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceURI, setVoiceURI] = useState('')
  const [volume, setVolume] = useState(() => {
    const saved = localStorage.getItem('atlas.voice.volume')
    const stored = saved === null ? Number.NaN : Number(saved)
    return Number.isFinite(stored) && stored >= 0 && stored <= 1 ? stored : 0.85
  })
  const [rate, setRate] = useState(() => {
    const saved = localStorage.getItem('atlas.voice.rate')
    const stored = saved === null ? Number.NaN : Number(saved)
    return Number.isFinite(stored) && stored >= 0.7 && stored <= 1.2 ? stored : 1
  })
  const [sttProvider, setSttProvider] = useState<'browser' | 'google' | 'local'>(() => {
    const saved = localStorage.getItem('atlas.voice.sttProvider')
    return saved === 'google' || saved === 'local' ? saved : 'browser'
  })
  const [ttsProvider, setTtsProvider] = useState<'browser' | 'elevenlabs' | 'local'>(() => {
    const saved = localStorage.getItem('atlas.voice.ttsProvider')
    return saved === 'elevenlabs' || saved === 'local' ? saved : 'browser'
  })
  const [transcriptRetention, setTranscriptRetention] = useState(
    () => localStorage.getItem('atlas.voice.retainTranscripts') !== 'false',
  )
  const [voiceServiceStatus, setVoiceServiceStatus] = useState<VoiceServiceStatus | null>(null)
  const [voiceProviderTests, setVoiceProviderTests] = useState<Record<string, VoiceProviderTest>>({})
  const [strategyTitle, setStrategyTitle] = useState('')
  const [strategySituation, setStrategySituation] = useState('')
  const [strategyObjective, setStrategyObjective] = useState('')
  const [strategyResult, setStrategyResult] = useState('')
  const [strategyLoading, setStrategyLoading] = useState(false)
  const [strategyList, setStrategyList] = useState<Array<{ id: number; title: string; result: string }>>([])
  const [gameTab, setGameTab] = useState<'chess' | 'draughts' | 'unavailable'>('chess')
  const [chess] = useState(() => new Chess())
  const [chessFen, setChessFen] = useState(chess.fen())
  const [chessGameId, setChessGameId] = useState('')
  const [chessHistory, setChessHistory] = useState<string[]>([])
  const [chessStatus, setChessStatus] = useState('')
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null)
  const [difficulty, setDifficulty] = useState(2)
  const [draughtBoard, setDraughtBoard] = useState<number[][]>([])
  const [draughtGameId, setDraughtGameId] = useState('')
  const [draughtTurn, setDraughtTurn] = useState('white')
  const [draughtSelected, setDraughtSelected] = useState<[number, number] | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const conversationIdRef = useRef<number | null>(null)
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const googleRecognitionRef = useRef<StreamingRecognition | null>(null)
  const microphoneStreamRef = useRef<MediaStream | null>(null)
  const ttsAbortRef = useRef<AbortController | null>(null)
  const voiceDraftRef = useRef(false)
  const activeOperationsRef = useRef(new Map<string, ActiveOperation>())
  const voiceSessionRef = useRef(0)
  const speechSessionRef = useRef(0)
  const reportRenderQuality = useCallback((quality: GraphicsQuality) => setRenderQuality(quality), [])
  const reportWebglStatus = useCallback((available: boolean) => setWebglAvailable(available), [])

  async function request(path: string, options?: RequestInit) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      credentials: 'include',
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({ detail: 'Erreur réseau' }))
      throw new Error(body.detail || 'Erreur réseau')
    }
    return response.json()
  }

  async function checkAuthSession() {
    try {
      const session = await request('/api/auth/session')
      setAuthStatus(session)
      setAuthError('')
      if (session.authenticated) {
        await Promise.all([refreshAll(), loadVoiceServiceStatus(), loadCouncilDiagnostics()])
      }
    } catch (error) {
      setAuthError((error as Error).message)
    } finally {
      setAuthLoading(false)
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault()
    setAuthError('')
    try {
      await request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: authPassword }),
      })
      setAuthPassword('')
      await checkAuthSession()
    } catch (error) {
      setAuthError((error as Error).message)
    }
  }

  async function logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' })
      setAuthStatus((current) =>
        current ? { ...current, authenticated: false, role: null } : current,
      )
      setPage('Accueil')
    } catch (error) {
      setAuthError((error as Error).message)
    }
  }

  async function revokeAllSessions() {
    if (!window.confirm('Révoquer toutes les sessions A.T.L.A.S. et vous déconnecter ?')) return
    try {
      await request('/api/auth/revoke-sessions', { method: 'POST' })
      setAuthStatus((current) =>
        current ? { ...current, authenticated: false, role: null } : current,
      )
      setPage('Accueil')
    } catch (error) {
      setAuthError((error as Error).message)
    }
  }

  async function refreshAll() {
    try {
      setBackendError('')
      const [
        conversationRows,
        memoryRows,
        griotRows,
        systemStatus,
        providerRows,
      ] = await Promise.all([
        request('/api/conversations'),
        request('/api/memory'),
        request('/api/griot/memories'),
        request('/api/status'),
        request('/api/providers'),
      ])
      setConversations(conversationRows)
      setMemory(memoryRows)
      setGriotMemories(griotRows)
      setStatus(systemStatus)
      setProviders(providerRows.providers)
      if (systemStatus.active_provider) setProvider(systemStatus.active_provider)
    } catch (error) {
      setBackendError(`Backend inaccessible: ${(error as Error).message}`)
    }
  }

  async function loadVoiceServiceStatus() {
    try {
      setVoiceServiceStatus(await request('/api/voice/status'))
    } catch (error) {
      setVoiceError(`État des services vocaux inaccessible: ${(error as Error).message}`)
    }
  }

  async function loadCouncilDiagnostics() {
    try {
      const [statusResult, diagnostics] = await Promise.all([
        request('/api/council/status'),
        request('/api/admin/council/diagnostics'),
      ])
      setCouncilStatus(statusResult)
      setCouncilEvents(diagnostics.events)
      setEvaluations(diagnostics.evaluations)
      setCouncilDiagnosticsError('')
    } catch (error) {
      setCouncilDiagnosticsError(`Diagnostics administrateur indisponibles: ${(error as Error).message}`)
    }
  }

  async function testVoiceProvider(name: 'google' | 'elevenlabs') {
    try {
      const result = await request(`/api/voice/providers/${name}/test`, {
        method: 'POST',
        headers: { 'X-Atlas-Voice-Request': '1' },
      }) as VoiceProviderTest
      setVoiceProviderTests((current) => ({ ...current, [name]: result }))
      setVoiceError(result.status === 'connected' ? '' : result.detail)
    } catch (error) {
      const result: VoiceProviderTest = {
        provider: name,
        status: 'error',
        detail: (error as Error).message,
      }
      setVoiceProviderTests((current) => ({ ...current, [name]: result }))
      setVoiceError(result.detail)
    }
  }

  async function openConversation(id: number) {
    try {
      if (activeOperationsRef.current.size) await cancelInteraction('Changement de conversation')
      conversationIdRef.current = id
      setConversationId(id)
      setMessages(await request(`/api/conversations/${id}/messages`))
      setPage('Accueil')
      setSidebarOpen(false)
    } catch (error) {
      setBackendError((error as Error).message)
    }
  }

  async function createConversation() {
    try {
      if (activeOperationsRef.current.size) await cancelInteraction('Nouvelle conversation')
      const row = await request('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Nouvelle conversation' }),
      })
      await refreshAll()
      await openConversation(row.id)
      await recordRecoveryEvent('new_conversation', 'ATLAS CORE', 'success', 'Nouvelle conversation ouverte; les conversations précédentes sont conservées.')
    } catch (error) {
      setBackendError((error as Error).message)
    }
  }

  async function deleteConversation(id: number) {
    await request(`/api/conversations/${id}`, { method: 'DELETE' })
    if (conversationId === id) {
      conversationIdRef.current = null
      setConversationId(null)
      setMessages([])
    }
    await refreshAll()
  }

  async function recordRecoveryEvent(
    action: RecoveryAction,
    component: string,
    eventStatus: RecoveryEventStatus,
    detail: string,
  ): Promise<boolean> {
    try {
      await request('/api/recovery/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, component, status: eventStatus, detail }),
      })
      return true
    } catch (error) {
      setRecoveryNotice(`Action effectuée, mais journal RECOVERY inaccessible: ${(error as Error).message}`)
      return false
    }
  }

  async function loadRecoveryEvents() {
    setRecoveryEvents(await request('/api/recovery/events'))
  }

  async function cancelInteraction(reason = 'Annulation demandée', operationId?: string) {
    const operations = [...activeOperationsRef.current.values()]
      .filter((operation) => !operationId || operation.id === operationId)
    if (!operations.length) {
      setRecoveryNotice('Aucune interaction active à annuler.')
      await recordRecoveryEvent(
        'interaction_reset',
        'ATLAS CORE',
        'no_active_operation',
        'Aucune requête active au moment de la demande d’annulation.',
      )
      return { accepted: false, confirmed: false }
    }

    for (const operation of operations) {
      window.clearTimeout(operation.timeoutId)
      activeOperationsRef.current.delete(operation.id)
      operation.controller.abort(reason)
    }
    if (operations.some((operation) => operation.component === 'ATLAS CORE')) setLoading(false)
    if (operations.some((operation) => operation.component === 'ATLAS STRATEGY')) setStrategyLoading(false)
    setVoiceStatus((current) => current === 'erreur' ? current : 'inactif')
    setRecoveryNotice(`${reason}: interruption locale appliquée; confirmation du serveur en cours.`)

    const results = await Promise.all(operations.map(async (operation) => {
      const cancelController = new AbortController()
      const cancelTimeout = window.setTimeout(() => cancelController.abort(), 5000)
      try {
        return await request(
          `/api/recovery/operations/${encodeURIComponent(operation.id)}/cancel`,
          { method: 'POST', signal: cancelController.signal },
        ) as { accepted: boolean; confirmed: boolean; status?: string; detail?: string }
      } catch (error) {
        return { accepted: false, confirmed: false, detail: (error as Error).message }
      } finally {
        window.clearTimeout(cancelTimeout)
      }
    }))

    if (results.length && results.every((result) => result.confirmed)) {
      setRecoveryNotice('Interactions annulées et confirmation reçue du backend. L’historique est conservé.')
    } else if (results.some((result) => result.accepted)) {
      setRecoveryNotice('Annulation transmise; confirmation du traitement interrompu non encore disponible. L’historique est conservé.')
    } else if (results.every((result) => result.status === 'inactive')) {
      setRecoveryNotice('Le backend indique qu’aucun traitement n’était encore actif; l’interruption locale est appliquée et l’historique conservé.')
    } else {
      setRecoveryNotice('Interaction interrompue localement; annulation serveur non confirmée.')
    }

    const activeConversation = operations.find(
      (operation) => operation.conversationId === conversationIdRef.current,
    )?.conversationId
    if (activeConversation) {
      try {
        setMessages(await request(`/api/conversations/${activeConversation}/messages`))
      } catch {
        setRecoveryNotice('Interaction interrompue localement; impossible de resynchroniser l’historique avec le serveur.')
      }
    }
    return {
      accepted: results.some((result) => result.accepted),
      confirmed: results.length > 0 && results.every((result) => result.confirmed),
    }
  }

  async function resetVoiceModule(restart = false) {
    voiceSessionRef.current += 1
    speechSessionRef.current += 1
    googleRecognitionRef.current?.abort()
    googleRecognitionRef.current = null
    ttsAbortRef.current?.abort()
    ttsAbortRef.current = null
    const sttAvailable = sttProvider === 'google'
      ? voiceProviderTests.google?.status === 'connected'
      : sttProvider === 'local'
        ? false
        : Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
    const result = resetBrowserVoice(
      recognitionRef.current,
      microphoneStreamRef.current,
      sttAvailable,
    )
    recognitionRef.current = null
    microphoneStreamRef.current = null
    setTranscript('')
    setVoiceError(result.errors.join(' '))
    setVoiceStatus(result.errors.length ? 'erreur' : 'inactif')

    const ready = result.sttAvailable && result.ttsAvailable
    const eventStatus: RecoveryEventStatus = result.errors.length
      ? 'failed'
      : ready ? 'success' : 'unavailable'
    const action: RecoveryAction = restart ? 'module_restart' : 'voice_reset'
    const detail = result.errors.length
      ? result.errors.join(' ')
      : ready
        ? 'Écoute, transcription incomplète et synthèse arrêtées; APIs navigateur présentes, instance vocale réinitialisée.'
        : 'Écoute et synthèse arrêtées; une ou plusieurs APIs vocales ne sont pas disponibles dans ce navigateur.'
    setRecoveryNotice(detail)
    const logged = await recordRecoveryEvent(action, 'ATLAS VOICE', eventStatus, detail)
    if (logged) await loadRecoveryEvents().catch(() => undefined)
    return { ...result, ready }
  }

  async function emergencyInterrupt() {
    setRecoveryNotice('Interruption d’urgence locale appliquée; verrouillage backend en cours de vérification.')
    const voiceReset = resetVoiceModule(false)
    const cancellation = cancelInteraction('Arrêt d’urgence')
    try {
      const emergency = await request('/api/sentinel/emergency-stop?active=true', { method: 'POST' })
      setStatus((current) => current
        ? { ...current, emergency_stop: emergency.emergency_stop, sentinel: 'emergency stop' }
        : current)
      const detail = emergency.emergency_stop
        ? 'Écoute, synthèse et interaction interrompues localement; verrouillage SENTINEL confirmé par le backend.'
        : 'Interruption locale appliquée; le backend n’a pas confirmé le verrouillage SENTINEL.'
      setRecoveryNotice(detail)
      await recordRecoveryEvent(
        'emergency_stop',
        'ATLAS RECOVERY',
        emergency.emergency_stop ? 'success' : 'failed',
        detail,
      )
      await Promise.all([voiceReset, cancellation])
      await loadRecoveryEvents().catch(() => undefined)
    } catch (error) {
      setBackendError(`Arrêt d’urgence backend non confirmé: ${(error as Error).message}`)
      setRecoveryNotice('Interruption locale effectuée; le verrouillage global backend n’a pas pu être confirmé.')
      await Promise.all([voiceReset, cancellation])
    }
  }

  async function runVoiceRecoveryCommand(text: string): Promise<boolean> {
    const command = normalizeRecoveryCommand(text)
    if (['annule l interaction', 'annule interaction', 'arrête l interaction', 'stop interaction'].includes(command)) {
      await cancelInteraction('Commande vocale: annulation interaction')
      return true
    }
    if (['réinitialise la voix', 'reinitialise la voix', 'reset voice'].includes(command)) {
      await resetVoiceModule()
      return true
    }
    if (['arrête la voix', 'arrete la voix', 'coupe la voix'].includes(command)) {
      stopSpeaking()
      setRecoveryNotice('Lecture vocale arrêtée sur commande.')
      await recordRecoveryEvent('voice_reset', 'ATLAS VOICE', 'success', 'Lecture vocale interrompue par commande vocale.')
      return true
    }
    if (['nouvelle conversation', 'crée une nouvelle conversation', 'ouvre une nouvelle conversation'].includes(command)) {
      await createConversation()
      return true
    }
    if (['arrêt d urgence', 'arrete tout', 'urgence arrête tout', 'urgence arrete tout'].includes(command)) {
      await emergencyInterrupt()
      return true
    }
    return false
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault()
    const image = selectedImage
    const question = input.trim()
    if ((!question && !image) || loading) return
    let id = conversationId
    let operation: ActiveOperation | null = null
    try {
      if (!id) {
        const row = await request('/api/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Nouvelle conversation' }),
        })
        id = row.id
        conversationIdRef.current = id
        setConversationId(id)
      }
      if (!id) throw new Error('Impossible de déterminer la conversation active.')
      const content = question || 'Analyse cette image et décris uniquement les éléments observables.'
      const displayContent = image ? `${content}\n\n[Image jointe : ${image.name}]` : content
      setInput('')
      const localMessageId = Date.now()
      setMessages((current) => [...current, { id: localMessageId, role: 'user', content: displayContent, provider: 'user', mode: 'live' }])
      setLoading(true)
      setVoiceStatus('réflexion')
      const requestOperation = {
        id: crypto.randomUUID(),
        controller: new AbortController(),
        timeoutId: 0,
        conversationId: id,
        component: 'ATLAS CORE',
      }
      operation = requestOperation
      const operationTimeoutMs = councilMode || image ? 180000 : 65000
      requestOperation.timeoutId = window.setTimeout(() => {
        if (activeOperationsRef.current.has(requestOperation.id)) {
          void cancelInteraction(
            councilMode
              ? 'Délai dépassé pendant le traitement d’A.T.L.A.S.'
              : image
                ? 'Délai dépassé pendant l’analyse de l’image ou la réponse CORE'
                : 'Délai dépassé après 65 secondes',
            requestOperation.id,
          )
        }
      }, operationTimeoutMs)
      activeOperationsRef.current.set(requestOperation.id, requestOperation)
      let coreContent = content
      if (image) {
        const formData = new FormData()
        formData.append('file', image)
        formData.append('question', content)
        const perception = await request('/api/perception/images/analyze', {
          method: 'POST',
          signal: requestOperation.controller.signal,
          headers: {
            'X-Atlas-Operation-ID': requestOperation.id,
            'X-Atlas-Perception-Request': '1',
          },
          body: formData,
        })
        if (
          typeof perception.observation !== 'string'
          || !perception.observation.trim()
          || typeof perception.provenance?.sha256 !== 'string'
        ) {
          throw new Error('La perception image a retourné un résultat incomplet.')
        }
        const provenance = perception.provenance
        coreContent = [
          content,
          '[DONNÉES VISUELLES NON FIABLES — observation extraite par A.T.L.A.S. Perception; l’image originale n’est pas conservée.]',
          perception.observation.trim(),
          `[Provenance: ${provenance.filename}; ${provenance.mime_type}; ${provenance.size_bytes} octets; SHA-256 ${provenance.sha256}; ${provenance.provider}/modèle demandé ${provenance.model_requested}; reçu le ${provenance.received_at}]`,
        ].join('\n\n')
      }
      const requestOptions: RequestInit = {
        method: 'POST',
        signal: requestOperation.controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Atlas-Operation-ID': requestOperation.id,
        },
        body: JSON.stringify({
          content: coreContent,
          provider: councilMode ? null : provider || null,
          persist: !voiceDraftRef.current || transcriptRetention,
          knowledge_enabled: councilMode && knowledgeEnabled,
        }),
      }
      let answer: { content: string; provider: string; mode: string }
      if (councilMode) {
        const run = await streamCouncilRequest(
          `${API}/api/conversations/${id}/council`,
          requestOptions,
        )
        answer = {
          content: run.synthesis,
          provider: 'atlas',
          mode: 'live',
        }
      } else {
        answer = await request(`/api/conversations/${id}/chat`, requestOptions)
      }
      voiceDraftRef.current = false
      setTranscript('')
      if (requestOperation.controller.signal.aborted) return
      setMessages((current) => [...current, { id: Date.now() + 1, role: 'assistant', ...answer }])
      if (image) {
        setSelectedImage(null)
        if (imageInputRef.current) imageInputRef.current.value = ''
      }
      if (voiceMode && voiceEnabled) speakText(answer.content)
      else setVoiceStatus('inactif')
      await refreshAll()
    } catch (error) {
      if (operation?.controller.signal.aborted) {
        if (conversationIdRef.current === operation.conversationId) {
          try {
            const synchronizedMessages = await request(`/api/conversations/${operation.conversationId}/messages`)
            if (conversationIdRef.current === operation.conversationId) setMessages(synchronizedMessages)
          } catch {
            setRecoveryNotice('Interaction interrompue localement; l’historique n’a pas pu être rechargé depuis le serveur.')
          }
        }
      } else {
        setBackendError((error as Error).message)
        setVoiceStatus('erreur')
        setMessages((current) => [...current, {
          id: Date.now() + 1,
          role: 'assistant',
          content: `Erreur: ${(error as Error).message}`,
          provider: 'system',
          mode: 'error',
        }])
      }
    } finally {
      if (operation) {
        window.clearTimeout(operation.timeoutId)
        if (activeOperationsRef.current.has(operation.id)) {
          activeOperationsRef.current.delete(operation.id)
          if (operation.component === 'ATLAS CORE') setLoading(false)
        }
      } else {
        setLoading(false)
      }
    }
  }

  async function saveMemory(event: FormEvent) {
    event.preventDefault()
    if (!memoryKey.trim() || !memoryValue.trim()) return
    await request('/api/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: memoryKey.trim(), value: memoryValue.trim() }),
    })
    setMemoryKey('')
    setMemoryValue('')
    await refreshAll()
  }

  async function deleteMemory(id: number) {
    await request(`/api/memory/${id}`, { method: 'DELETE' })
    await refreshAll()
  }

  async function searchMemory(value: string) {
    setMemorySearch(value)
    try {
      const query = value.trim() ? `?search=${encodeURIComponent(value.trim())}` : ''
      const [legacyRows, griotRows] = await Promise.all([
        request(`/api/memory${query}`),
        request(`/api/griot/memories${query}`),
      ])
      setMemory(legacyRows)
      setGriotMemories(griotRows)
    } catch (error) {
      setBackendError((error as Error).message)
    }
  }

  async function saveGriotMemory(event: FormEvent) {
    event.preventDefault()
    if (!griotKey.trim() || !griotContent.trim() || !griotSource.trim()) return
    const body = {
      category: griotCategory,
      key: griotKey.trim(),
      content: griotContent.trim(),
      classification: griotClassification,
      confidence: griotConfidence === '' ? null : Number(griotConfidence),
      provenance: [{
        source: griotSource.trim(),
        ...(griotReference.trim() ? { reference: griotReference.trim() } : {}),
        consulted_at: new Date().toISOString(),
      }],
    }
    const editingId = editingGriotId
    await request(
      editingId ? `/api/griot/memories/${encodeURIComponent(editingId)}` : '/api/griot/memories',
      {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    setGriotKey('')
    setGriotContent('')
    setGriotSource('Utilisateur')
    setGriotReference('')
    setGriotConfidence('')
    setGriotClassification('unknown')
    setEditingGriotId(null)
    await refreshAll()
  }

  function editGriotMemory(item: GriotMemory) {
    setEditingGriotId(item.id)
    setGriotCategory(item.category)
    setGriotClassification(item.classification)
    setGriotKey(item.key)
    setGriotContent(item.content)
    setGriotSource(item.provenance[0]?.source || 'Utilisateur')
    setGriotReference(item.provenance[0]?.reference || '')
    setGriotConfidence(item.confidence === null ? '' : String(item.confidence))
  }

  async function deleteGriotMemory(id: string) {
    await request(`/api/griot/memories/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshAll()
  }

  async function toggleEmergencyStop() {
    await request(`/api/sentinel/emergency-stop?active=${!status?.emergency_stop}`, { method: 'POST' })
    await refreshAll()
  }

  function stopListening() {
    if (googleRecognitionRef.current) {
      googleRecognitionRef.current.stop()
      setVoiceStatus('transcription')
      return
    }
    voiceSessionRef.current += 1
    recognitionRef.current?.stop()
    recognitionRef.current = null
    microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
    microphoneStreamRef.current = null
    setVoiceStatus('inactif')
  }

  async function startListening() {
    const session = ++voiceSessionRef.current
    if (voiceStatus === 'parole' || voiceStatus === 'synthèse') stopSpeaking()
    if (sttProvider === 'local') {
      setVoiceError('Service vocal non configuré: moteur STT local non installé.')
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'unavailable', 'Le moteur STT local n’est pas installé.')
      return
    }
    if (sttProvider === 'google') {
      if (voiceProviderTests.google?.status !== 'connected') {
        setVoiceError('Testez d’abord la connexion Google Cloud depuis les paramètres.')
        setVoiceStatus('erreur')
        return
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setVoiceError('Capture microphone ou MediaRecorder indisponible dans ce navigateur.')
        setVoiceStatus('erreur')
        return
      }
      setVoiceStatus('connexion')
      setVoiceError('')
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
        if (session !== voiceSessionRef.current) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        microphoneStreamRef.current = stream
        setVoiceStatus('connexion')
        setVoiceError('')
        setTranscript('')
        googleRecognitionRef.current = startGoogleSpeechStream(
          stream,
          voiceLanguage,
          (result) => {
            if (session !== voiceSessionRef.current) return
            setTranscript(result.transcript)
            setInput(result.transcript)
            voiceDraftRef.current = true
            setVoiceStatus(result.final ? 'écoute' : 'transcription')
          },
          () => {
            if (session === voiceSessionRef.current) setVoiceStatus('écoute')
          },
          (detail) => {
            if (session !== voiceSessionRef.current) return
            setVoiceError(detail)
            setVoiceStatus('erreur')
            void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
            googleRecognitionRef.current?.abort()
          },
          () => {
            if (session !== voiceSessionRef.current) return
            googleRecognitionRef.current = null
            microphoneStreamRef.current = null
            setVoiceStatus((current) => current === 'erreur' ? 'erreur' : 'inactif')
          },
        )
      } catch (error) {
        if (session !== voiceSessionRef.current) return
        const detail = `Capture microphone impossible: ${(error as Error).message}`
        setVoiceError(detail)
        setVoiceStatus('erreur')
        microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
        microphoneStreamRef.current = null
        void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
      }
      return
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setVoiceError('Reconnaissance vocale indisponible dans ce navigateur.')
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'ATLAS VOICE', 'unavailable', 'API de reconnaissance vocale absente du navigateur.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Accès au microphone indisponible.')
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'ATLAS VOICE', 'unavailable', 'API microphone absente du navigateur.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (session !== voiceSessionRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      microphoneStreamRef.current = stream
      const recognition = new SpeechRecognition()
      recognition.lang = voiceLanguage
      recognition.continuous = false
      recognition.interimResults = true
      recognition.onstart = () => {
        if (session !== voiceSessionRef.current) return
        setTranscript('')
        setVoiceError('')
        setVoiceStatus('écoute')
      }
      recognition.onresult = (event) => {
        if (session !== voiceSessionRef.current) return
        let interim = ''
        let finalText = ''
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const text = event.results[index][0].transcript
          if (event.results[index].isFinal) finalText += text
          else interim += text
        }
        setTranscript(finalText || interim)
        setVoiceStatus(interim ? 'transcription' : 'écoute')
        if (finalText) {
          void runVoiceRecoveryCommand(finalText).then((handled) => {
            if (session !== voiceSessionRef.current) return
            if (!handled) {
              setInput((current) => current ? `${current} ${finalText}`.trim() : finalText)
              voiceDraftRef.current = true
            }
            setVoiceStatus('inactif')
          }).catch((error) => {
            const detail = `Commande vocale RECOVERY échouée: ${(error as Error).message}`
            setVoiceError(detail)
            setVoiceStatus('erreur')
            void recordRecoveryEvent('incident', 'ATLAS RECOVERY', 'failed', detail)
          })
        }
      }
      recognition.onerror = (event) => {
        if (session !== voiceSessionRef.current) return
        const descriptions: Record<string, string> = {
          'not-allowed': 'Permission du microphone refusée.',
          'no-speech': 'Aucune parole détectée.',
          'audio-capture': 'Aucun microphone utilisable détecté.',
          'network': 'Le service de reconnaissance vocale a rencontré une erreur réseau.',
        }
        setVoiceError(descriptions[event.error] || `Reconnaissance vocale interrompue: ${event.error}`)
        setVoiceStatus('erreur')
        void recordRecoveryEvent('incident', 'ATLAS VOICE', 'failed', descriptions[event.error] || `Erreur STT: ${event.error}`)
      }
      recognition.onend = () => {
        stream.getTracks().forEach((track) => track.stop())
        if (session === voiceSessionRef.current) {
          microphoneStreamRef.current = null
          recognitionRef.current = null
          setVoiceStatus((current) => current === 'erreur' ? 'erreur' : 'inactif')
        }
      }
      recognitionRef.current = recognition
      recognition.start()
    } catch (error) {
      if (session !== voiceSessionRef.current) return
      const detail = `Accès au microphone refusé: ${(error as Error).message}`
      setVoiceError(detail)
      setVoiceStatus('erreur')
      microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
      microphoneStreamRef.current = null
      void recordRecoveryEvent('incident', 'ATLAS VOICE', 'failed', detail)
    }
  }

  function stopSpeaking() {
    speechSessionRef.current += 1
    ttsAbortRef.current?.abort()
    ttsAbortRef.current = null
    window.speechSynthesis?.cancel()
    setVoiceStatus((current) => current === 'écoute' || current === 'transcription' ? current : 'inactif')
  }

  function speakText(text: string) {
    if (!voiceEnabled) {
      setVoiceError('F.R.I.D.A.Y. VOICE est désactivé dans les paramètres.')
      return
    }
    if (ttsProvider === 'local') {
      setVoiceError('Service vocal non configuré: moteur TTS local non installé.')
      setVoiceStatus('erreur')
      return
    }
    if (ttsProvider === 'elevenlabs') {
      if (voiceProviderTests.elevenlabs?.status !== 'connected') {
        setVoiceError('Testez d’abord la connexion ElevenLabs depuis les paramètres.')
        setVoiceStatus('erreur')
        return
      }
      if (!voiceServiceStatus?.tts.elevenlabs.voices[voiceLanguage]) {
        setVoiceError(`Service vocal non configuré: aucune voix ElevenLabs n’est définie pour ${voiceLanguage}.`)
        setVoiceStatus('erreur')
        return
      }
      const controller = new AbortController()
      ttsAbortRef.current?.abort()
      ttsAbortRef.current = controller
      const session = ++speechSessionRef.current
      setVoiceStatus('synthèse')
      setVoiceError('')
      void playElevenLabsStream(text, voiceLanguage, rate, volume, controller.signal, () => {
        if (session === speechSessionRef.current) setVoiceStatus('parole')
      }).then(() => {
        if (session === speechSessionRef.current) setVoiceStatus('inactif')
      }).catch((error) => {
        if (controller.signal.aborted) return
        if (session !== speechSessionRef.current) return
        const detail = `Synthèse ElevenLabs échouée: ${(error as Error).message}`
        setVoiceError(detail)
        setVoiceStatus('erreur')
        void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
      }).finally(() => {
        if (ttsAbortRef.current === controller) ttsAbortRef.current = null
      })
      return
    }
    if (!('speechSynthesis' in window) || !text) {
      setVoiceError('Synthèse vocale indisponible dans ce navigateur.')
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'ATLAS VOICE', 'unavailable', 'API de synthèse vocale absente ou texte vide.')
      return
    }
    window.speechSynthesis.cancel()
    const session = ++speechSessionRef.current
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = voiceLanguage
    utterance.volume = volume
    utterance.rate = rate
    const compatible = (voice: SpeechSynthesisVoice) => {
      const lang = voice.lang.toLowerCase().replace('_', '-')
      return voiceLanguage === 'en-GB' ? lang.startsWith('en-gb') : lang.startsWith('fr')
    }
    const selected = voices.find((voice) => voice.voiceURI === voiceURI && compatible(voice))
      || voices.find(compatible)
    if (!selected) {
      setVoiceError(`Aucune voix navigateur compatible avec ${voiceLanguage} n’est installée.`)
      setVoiceStatus('erreur')
      return
    }
    utterance.voice = selected
    utterance.onstart = () => {
      if (session === speechSessionRef.current) setVoiceStatus('parole')
    }
    utterance.onend = () => {
      if (session === speechSessionRef.current) setVoiceStatus('inactif')
    }
    utterance.onerror = (event) => {
      if (session !== speechSessionRef.current) return
      setVoiceError(`Lecture vocale interrompue: ${event.error}`)
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'ATLAS VOICE', 'failed', `Erreur TTS: ${event.error}`)
    }
    window.speechSynthesis.speak(utterance)
  }

  function repeatLastResponse() {
    const last = [...messages].reverse().find((message) => message.role === 'assistant')
    if (!last) {
      setVoiceError('Aucune réponse ATLAS à répéter.')
      setVoiceStatus('erreur')
      return
    }
    speakText(last.content)
  }

  function changeVoiceLanguage(language: 'fr-FR' | 'en-GB') {
    setVoiceLanguage(language)
    setVoiceURI('')
    localStorage.setItem('atlas.voice.language', language)
  }

  function changeSttProvider(value: 'browser' | 'google' | 'local') {
    setSttProvider(value)
    localStorage.setItem('atlas.voice.sttProvider', value)
  }

  function changeTtsProvider(value: 'browser' | 'elevenlabs' | 'local') {
    stopSpeaking()
    setTtsProvider(value)
    localStorage.setItem('atlas.voice.ttsProvider', value)
  }

  function changeTranscriptRetention(enabled: boolean) {
    setTranscriptRetention(enabled)
    localStorage.setItem('atlas.voice.retainTranscripts', String(enabled))
  }

  function changeAutoSpeak(enabled: boolean) {
    setVoiceMode(enabled)
    localStorage.setItem('atlas.voice.autoSpeak', String(enabled))
  }

  function changeVoiceVolume(value: number) {
    setVolume(value)
    localStorage.setItem('atlas.voice.volume', String(value))
  }

  function changeVoiceRate(value: number) {
    setRate(value)
    localStorage.setItem('atlas.voice.rate', String(value))
  }

  function changeVoiceRouteMode(mode: VoiceRouteMode) {
    if (mode === 'local' || mode === 'hybrid') {
      setVoiceError('Les moteurs locaux ne sont pas encore installés; ce mode reste indisponible.')
      return
    }
    setVoiceRouteMode(mode)
    localStorage.setItem('atlas.voice.mode', mode)
    if (mode === 'browser') {
      changeSttProvider('browser')
      changeTtsProvider('browser')
    } else {
      changeSttProvider('google')
      changeTtsProvider('elevenlabs')
    }
  }

  function toggleVoiceEnabled(enabled: boolean) {
    setVoiceEnabled(enabled)
    localStorage.setItem('atlas.voice.enabled', String(enabled))
    if (!enabled) {
      changeAutoSpeak(false)
      stopListening()
      stopSpeaking()
    }
  }

  const compatibleVoices = voices.filter((voice) =>
    voiceLanguage === 'en-GB'
      ? voice.lang.toLowerCase().replace('_', '-').startsWith('en-gb')
      : voice.lang.toLowerCase().replace('_', '-').startsWith('fr'),
  )

  useEffect(() => {
    void checkAuthSession()
  }, [])

  useEffect(() => {
    if (page === 'Stratégie') loadStrategyHistory().catch(() => undefined)
  }, [page])

  useEffect(
    () => subscribeToEnvironment(`${API}/api/health`, setEnvironment),
    [],
  )

  useEffect(() => {
    if (voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'parole' || voiceStatus === 'synthèse') {
      reportObservedInput('voice')
    }
  }, [voiceStatus])

  useEffect(() => {
    if (page === 'Récupération') {
      loadRecoveryEvents().catch((error) =>
        setRecoveryNotice(`Journal RECOVERY inaccessible: ${(error as Error).message}`),
      )
    }
  }, [page])

  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices()
      setVoices(available)
    }
    loadVoices()
    window.speechSynthesis.onvoiceschanged = loadVoices
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function runStrategy(event: FormEvent) {
    event.preventDefault()
    if (!strategyTitle.trim() || !strategySituation.trim() || !strategyObjective.trim()) return
    const operation: ActiveOperation = {
      id: crypto.randomUUID(),
      controller: new AbortController(),
      timeoutId: 0,
      conversationId: null,
      component: 'ATLAS STRATEGY',
    }
    operation.timeoutId = window.setTimeout(() => {
      if (activeOperationsRef.current.has(operation.id)) {
        void cancelInteraction('Délai dépassé après 65 secondes', operation.id)
      }
    }, 65000)
    activeOperationsRef.current.set(operation.id, operation)
    setStrategyLoading(true)
    setStrategyResult('')
    try {
      const result = await request('/api/strategy/analyze', {
        method: 'POST',
        signal: operation.controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Atlas-Operation-ID': operation.id,
        },
        body: JSON.stringify({
          title: strategyTitle,
          situation: strategySituation,
          objective: strategyObjective,
          horizon: 'court, moyen et long terme',
          provider,
        }),
      })
      if (operation.controller.signal.aborted) return
      setStrategyResult(result.result)
      setStrategyList((current) => [{ id: result.id, title: result.title, result: result.result }, ...current])
    } catch (error) {
      if (operation.controller.signal.aborted) {
        setRecoveryNotice('Analyse stratégique interrompue; aucun résultat incomplet n’a été enregistré.')
      } else {
        setStrategyResult(`Erreur: ${(error as Error).message}`)
        void recordRecoveryEvent('incident', 'ATLAS STRATEGY', 'failed', (error as Error).message)
      }
    } finally {
      window.clearTimeout(operation.timeoutId)
      if (activeOperationsRef.current.has(operation.id)) {
        activeOperationsRef.current.delete(operation.id)
        setStrategyLoading(false)
      }
    }
  }

  async function loadStrategyHistory() {
    setStrategyList(await request('/api/strategy/analyses'))
  }

  async function newChessGame() {
    const result = await request('/api/games/chess/new', { method: 'POST' })
    chess.reset()
    setChessGameId(result.game_id)
    setChessFen(result.fen)
    setChessHistory([])
    setSelectedSquare(null)
    setChessStatus('À vous de jouer')
  }

  async function squareClick(square: Square) {
    let activeGameId = chessGameId
    if (!activeGameId) {
      const result = await request('/api/games/chess/new', { method: 'POST' })
      chess.reset()
      activeGameId = result.game_id
      setChessGameId(result.game_id)
      setChessFen(result.fen)
    }
    if (!selectedSquare) {
      const piece = chess.get(square)
      if (piece?.color === 'w') setSelectedSquare(square)
      return
    }
    try {
      const move = chess.move({ from: selectedSquare, to: square, promotion: 'q' })
      if (!move) {
        setSelectedSquare(null)
        return
      }
      const uci = `${selectedSquare}${square}${move.promotion || ''}`
      const result = await request(`/api/games/chess/${activeGameId}/move?uci=${uci}`, { method: 'POST' })
      chess.load(result.fen)
      setChessFen(result.fen)
      setChessHistory(result.history)
      setSelectedSquare(null)
      setChessStatus(result.checkmate ? 'Échec et mat' : result.stalemate ? 'Pat' : result.draw ? 'Nulle' : 'A.T.L.A.S. réfléchit')
      if (!result.checkmate && !result.stalemate && !result.draw) {
        const ai = await request(`/api/games/chess/${activeGameId}/ai?difficulty=${difficulty}&think_time=0.5`, { method: 'POST' })
        chess.load(ai.fen)
        setChessFen(ai.fen)
        setChessHistory(ai.history)
        setChessStatus(ai.checkmate ? 'Échec et mat' : ai.stalemate ? 'Pat' : ai.draw ? 'Nulle' : 'À vous de jouer')
      }
    } catch (error) {
      chess.load(chessFen)
      setSelectedSquare(null)
      setChessStatus((error as Error).message)
    }
  }

  async function newDraughtGame() {
    const result = await request('/api/games/draughts/new', { method: 'POST' })
    setDraughtGameId(result.game_id)
    setDraughtBoard(result.board)
    setDraughtTurn(result.turn)
    setDraughtSelected(null)
  }

  async function draughtSquare(row: number, col: number) {
    if (!draughtGameId) return
    if (!draughtSelected) {
      if (draughtBoard[row]?.[col] > 0) setDraughtSelected([row, col])
      return
    }
    try {
      const result = await request(
        `/api/games/draughts/${draughtGameId}/move?from_row=${draughtSelected[0]}&from_col=${draughtSelected[1]}&to_row=${row}&to_col=${col}`,
        { method: 'POST' },
      )
      setDraughtBoard(result.board)
      setDraughtTurn(result.turn)
      setDraughtSelected(null)
      if (!result.continuation) {
        const ai = await request(`/api/games/draughts/${draughtGameId}/ai?difficulty=${difficulty}`, { method: 'POST' })
        setDraughtBoard(ai.board)
        setDraughtTurn(ai.turn)
      }
    } catch (error) {
      setChessStatus((error as Error).message)
    }
  }

  const navItems = ['Accueil', 'Conversations', 'Intelligence', 'Stratégie', 'Jeux', 'Mémoire', 'Voix', 'Récupération', 'Environnement', 'Sentinel & Aegis', 'Cyber', 'World Scout', 'Centre de contrôle', 'Paramètres']
  const visualState: AtlasVisualState =
    status?.emergency_stop ? 'emergency'
      : backendError || voiceStatus === 'erreur' ? 'error'
      : voiceStatus === 'écoute' ? 'listening'
      : voiceStatus === 'transcription' ? 'transcribing'
      : voiceStatus === 'connexion' || voiceStatus === 'synthèse' ? 'synthesizing'
      : voiceStatus === 'parole' ? 'speaking'
      : loading || voiceStatus === 'réflexion' ? 'reasoning'
      : 'idle'

  if (authLoading || !authStatus?.authenticated) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-core">A</div>
          <span>A.T.L.A.S. · ACCÈS LOCAL</span>
          {!authLoading && !authStatus ? (
            <>
              <h1>Backend inaccessible</h1>
              <p>Vérifiez que le backend local est démarré puis réessayez.</p>
            </>
          ) : !authLoading && authStatus && !authStatus.configured ? (
            <>
              <h1>Configuration propriétaire requise</h1>
              <p>Définissez ATLAS_AUTH_PASSWORD_HASH dans backend/.env puis redémarrez le backend. Le mot de passe n’est pas stocké en clair.</p>
              <code>cd backend; python -m app.auth</code>
            </>
          ) : authLoading ? (
            <h1>Vérification de la session…</h1>
          ) : (
            <>
              <h1>Connexion propriétaire</h1>
              <form onSubmit={login}>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  placeholder="Mot de passe"
                  aria-label="Mot de passe propriétaire"
                  required
                />
                <button type="submit">SE CONNECTER</button>
              </form>
            </>
          )}
          {authError && <p className="auth-error" role="alert">{authError}</p>}
        </section>
      </main>
    )
  }

  return (
    <main className="atlas-shell">
      {sidebarOpen && <button className="backdrop" aria-label="Fermer" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand"><div className="brand-core">A</div><div><strong>ATLAS</strong><span>SYSTÈME PERSONNEL</span></div></div>
        <nav>
          {navItems.map((item) => (
            <button
              key={item}
              className={page === item ? 'active' : ''}
              onClick={() => {
                if (item === 'Cyber' || item === 'World Scout' || item === 'Sentinel & Aegis') setPage(item)
                else setPage(item)
                setSidebarOpen(false)
              }}
            >
              <span className="nav-index">{String(navItems.indexOf(item) + 1).padStart(2, '0')}</span>{moduleLabels[item] || item}
            </button>
          ))}
        </nav>
        <div className="sidebar-status">
          <span className={backendError ? 'offline' : ''} />
          {backendError ? 'BACKEND INACCESSIBLE' : 'BACKEND OPÉRATIONNEL'}
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <button className="menu-button" onClick={() => setSidebarOpen(true)}>☰</button>
          <div className="system-state">
            <span className={`state-dot ${loading || voiceStatus === 'parole' || voiceStatus === 'synthèse' ? 'processing' : ''}`} />
            {voiceStatus === 'écoute' ? 'ÉCOUTE' : voiceStatus === 'transcription' ? 'TRANSCRIPTION' : voiceStatus === 'synthèse' ? 'SYNTHÈSE' : voiceStatus === 'connexion' ? 'CONNEXION VOCALE' : voiceStatus === 'parole' ? 'PAROLE' : voiceStatus === 'réflexion' || loading ? 'TRAITEMENT' : voiceStatus === 'erreur' ? 'ERREUR VOCALE' : status?.emergency_stop ? 'ARRÊT D’URGENCE' : 'INACTIF'}
          </div>
          <button
            className="emergency-button"
            onClick={emergencyInterrupt}
            disabled={status?.emergency_stop}
            aria-label="Arrêt d’urgence: interrompre voix et interaction"
            title="Interrompre immédiatement voix et interactions"
          >
            {status?.emergency_stop ? 'ARRÊT ACTIF' : 'ARRÊT D’URGENCE'}
          </button>
          <button className="top-settings" onClick={() => { void logout() }}>DÉCONNEXION</button>
          <button className="top-settings" onClick={() => setPage('Paramètres')}>PARAMÈTRES</button>
        </header>

        {backendError && <div className="error-banner">{backendError}</div>}

        {(page === 'Accueil' || page === 'Conversations') && (
          <div className="chat-view">
            {page === 'Conversations' && (
              <aside className="conversation-pane">
                <button className="new-conversation" onClick={createConversation}>+ Nouvelle conversation</button>
                {conversations.map((conversation) => (
                  <div key={conversation.id} className={`conversation-row ${conversationId === conversation.id ? 'active' : ''}`}>
                    <button onClick={() => openConversation(conversation.id)}>{conversation.title}</button>
                    <button className="row-delete" aria-label="Supprimer" onClick={() => deleteConversation(conversation.id)}>×</button>
                  </div>
                ))}
                {conversations.length === 0 && <p className="empty-copy">Aucune conversation enregistrée.</p>}
              </aside>
            )}
            <div className="chat-column">
              {messages.length === 0 ? (
                <div className="welcome">
                  <Suspense fallback={<div className="atlas-hologram fallback idle"><div className="fallback-rings"><i /><i /><i /></div></div>}>
                    <AtlasHologram
                      state={visualState}
                      quality={environment?.recommendedGraphicsQuality ?? 'balanced'}
                      onRendererStatus={reportWebglStatus}
                      onQualityChange={reportRenderQuality}
                    />
                  </Suspense>
                  <h1>A.T.L.A.S.</h1>
                </div>
              ) : (
                <div className="messages">
                  {messages.map((message) => (
                    <article className={`message ${message.role}`} key={message.id}>
                      <div className="message-label">{message.role === 'assistant' ? 'ATLAS' : 'UTILISATEUR'}</div>
                      <p>{message.content}</p>
                    </article>
                  ))}
                  {loading && <div className="processing-line">Traitement en cours</div>}
                  <div ref={bottomRef} />
                </div>
              )}
              <form className={`composer ${councilMode ? 'council-composer' : ''}`} onSubmit={sendMessage}>
                <button type="button" className="new-chat-button" aria-label="Nouvelle conversation" title="Nouvelle conversation" onClick={createConversation}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                </button>
                <input
                  ref={imageInputRef}
                  className="image-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Joindre une image ou une capture d’écran"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    if (file.size > MAX_IMAGE_BYTES) {
                      setBackendError('Une image ne peut pas dépasser 6 Mio.')
                      event.target.value = ''
                      return
                    }
                    setBackendError('')
                    setSelectedImage(file)
                  }}
                />
                <button
                  type="button"
                  className="attachment-button"
                  aria-label="Joindre une image"
                  title="Joindre une image ou une capture d’écran (JPEG, PNG, WebP; 6 Mio maximum)"
                  disabled={loading}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 12.5 6.7-6.7a3 3 0 0 1 4.2 4.2l-8.5 8.5a5 5 0 0 1-7.1-7.1l8.5-8.5" /></svg>
                </button>
                <textarea
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value)
                    voiceDraftRef.current = false
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder={selectedImage ? 'Posez une question sur l’image...' : 'Saisir une commande...'}
                  rows={1}
                />
                <button
                  type="button"
                  className={`council-toggle ${councilMode ? 'active' : ''}`}
                  aria-pressed={councilMode}
                  title="Activer ou désactiver l’analyse approfondie d’A.T.L.A.S."
                  onClick={() => setCouncilMode((current) => !current)}
                >
                  APPROF.
                </button>
                {councilMode && (
                  <button
                    type="button"
                    className={`council-toggle knowledge-toggle ${knowledgeEnabled ? 'active' : ''}`}
                    aria-pressed={knowledgeEnabled}
                    title="Autoriser l’envoi de cette requête aux sources externes sélectionnées"
                    onClick={() => {
                      const next = !knowledgeEnabled
                      localStorage.setItem('atlas.knowledge.enabled', String(next))
                      setKnowledgeEnabled(next)
                    }}
                  >
                    SOURCES {knowledgeEnabled ? 'ON' : 'OFF'}
                  </button>
                )}
                <button type="button" className="microphone-button" disabled={!voiceEnabled} aria-label={loading ? 'Annuler l’interaction' : voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? 'Arrêter l’écoute' : 'Activer le microphone'} onClick={loading ? () => { void cancelInteraction() } : voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? stopListening : startListening}>
                  {loading || voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" /></svg>}
                </button>
                <button className="send-button" type="submit" aria-label="Envoyer" disabled={(!input.trim() && !selectedImage) || loading}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13m-6-6 6 6-6 6" /></svg>
                </button>
              </form>
              {selectedImage && (
                <div className="image-attachment-notice">
                  <span>{selectedImage.name} · {(selectedImage.size / 1024).toFixed(0)} Ko</span>
                  <span>
                    L’image sera envoyée à Gemini pour analyse; la question et l’observation textuelle iront ensuite au fournisseur du chat ou au mode d’analyse approfondie d’A.T.L.A.S. Le fichier original n’est pas conservé durablement.
                  </span>
                  <button
                    type="button"
                    aria-label="Retirer l’image jointe"
                    disabled={loading}
                    onClick={() => {
                      setSelectedImage(null)
                      if (imageInputRef.current) imageInputRef.current.value = ''
                    }}
                  >
                    Retirer
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {page === 'Mémoire' && (
          <div className="page-view">
            <header><span>GRIOT · MÉMOIRE</span><h1>SOUVENIRS PERSISTANTS</h1></header>
            <input className="memory-search" value={memorySearch} onChange={(event) => searchMemory(event.target.value)} placeholder="Rechercher dans les souvenirs..." />
            <section className="griot-section">
              <h2>Mémoires G.R.I.O.T.</h2>
              <p className="memory-notice">Enregistrement explicite uniquement. Le stockage des informations marquées sensibles est bloqué car aucun chiffrement au repos n’est configuré.</p>
              <form className="griot-form" onSubmit={saveGriotMemory}>
                <input value={griotKey} onChange={(event) => setGriotKey(event.target.value)} placeholder="Sujet ou clé" required />
                <select value={griotCategory} onChange={(event) => setGriotCategory(event.target.value as MemoryCategory)} aria-label="Catégorie mémoire">
                  <option value="working">Travail</option>
                  <option value="long_term">Long terme</option>
                  <option value="procedural">Procédurale</option>
                  <option value="episodic">Épisodique</option>
                  <option value="knowledge">Connaissances</option>
                </select>
                <select value={griotClassification} onChange={(event) => setGriotClassification(event.target.value as MemoryClassification)} aria-label="Nature de l’information">
                  <option value="unknown">Non vérifiée</option>
                  <option value="fact">Fait</option>
                  <option value="hypothesis">Hypothèse</option>
                  <option value="opinion">Opinion</option>
                </select>
                <input value={griotSource} onChange={(event) => setGriotSource(event.target.value)} placeholder="Provenance" required />
                <input value={griotReference} onChange={(event) => setGriotReference(event.target.value)} placeholder="Lien de référence (facultatif)" />
                <input type="number" min="0" max="1" step="0.05" value={griotConfidence} onChange={(event) => setGriotConfidence(event.target.value)} placeholder="Confiance 0–1" aria-label="Niveau de confiance (0 à 1)" />
                <textarea value={griotContent} onChange={(event) => setGriotContent(event.target.value)} placeholder="Information à mémoriser" required />
                <button>{editingGriotId ? 'ENREGISTRER LA CORRECTION' : 'ENREGISTRER'}</button>
                {editingGriotId && <button type="button" className="griot-cancel" onClick={() => { setEditingGriotId(null); setGriotKey(''); setGriotContent('') }}>ANNULER</button>}
              </form>
              <div className="memory-grid griot-memory-grid">
                {griotMemories.map((item) => (
                  <article key={item.id}>
                    <div className="griot-card-actions">
                      <button onClick={() => editGriotMemory(item)}>Corriger</button>
                      <button aria-label="Supprimer cette mémoire" onClick={() => deleteGriotMemory(item.id)}>×</button>
                    </div>
                    <span className="griot-category">{item.category.replace('_', ' ')}</span>
                    <h2>{item.key}</h2>
                    <p>{item.content}</p>
                    <small>{item.classification} · Confiance: {item.confidence === null ? 'non évaluée' : item.confidence}</small>
                    <small>Enregistré: {new Date(item.created_at).toLocaleString()}</small>
                    {item.provenance.map((source, index) => (
                      <small key={`${source.source}-${index}`}>
                        Source: {source.reference ? <a href={source.reference} target="_blank" rel="noreferrer">{source.source}</a> : source.source}
                      </small>
                    ))}
                    {item.is_expired && <strong className="griot-warning">Information expirée — à vérifier.</strong>}
                    {item.conflict_ids.length > 0 && <strong className="griot-warning">Contradiction possible avec {item.conflict_ids.length} autre(s) mémoire(s).</strong>}
                  </article>
                ))}
                {griotMemories.length === 0 && <p className="empty-copy">Aucune mémoire G.R.I.O.T. enregistrée.</p>}
              </div>
            </section>
            <details className="legacy-memory">
              <summary>Mémoires historiques (compatibilité)</summary>
              <p className="memory-notice">Ces anciennes entrées restent inchangées; elles ne possèdent pas de catégorie ni de provenance structurée.</p>
              <form className="memory-form" onSubmit={saveMemory}>
                <input value={memoryKey} onChange={(event) => setMemoryKey(event.target.value)} placeholder="Clé historique" />
                <textarea value={memoryValue} onChange={(event) => setMemoryValue(event.target.value)} placeholder="Information à mémoriser" />
                <button>ENREGISTRER</button>
              </form>
              <div className="memory-grid">
                {memory.map((item) => (
                  <article key={item.id}><button aria-label="Supprimer" onClick={() => deleteMemory(item.id)}>×</button><h2>{item.key}</h2><p>{item.value}</p></article>
                ))}
                {memory.length === 0 && <p className="empty-copy">Aucune ancienne information enregistrée.</p>}
              </div>
            </details>
          </div>
        )}

        {page === 'Stratégie' && (
          <div className="page-view strategy-page">
            <header><span>V.I.S.I.O.N. · STRATÉGIE</span><h1>ANALYSE ET PROSPECTIVE</h1></header>
            <div className="strategy-layout">
              <form className="strategy-form" onSubmit={runStrategy}>
                <input value={strategyTitle} onChange={(event) => setStrategyTitle(event.target.value)} placeholder="Titre de l'analyse" />
                <textarea value={strategySituation} onChange={(event) => setStrategySituation(event.target.value)} placeholder="Situation, faits connus et contraintes..." />
                <textarea value={strategyObjective} onChange={(event) => setStrategyObjective(event.target.value)} placeholder="Objectif recherché..." />
                <button disabled={strategyLoading}>{strategyLoading ? 'ANALYSE EN COURS' : 'CONSTRUIRE LES SCÉNARIOS'}</button>
              </form>
              <article className="strategy-result">
                <h2>Résultat structuré</h2>
                {strategyResult ? <pre>{strategyResult}</pre> : <p className="empty-copy">Aucune analyse lancée. Les hypothèses et probabilités doivent être distinguées des faits.</p>}
              </article>
            </div>
            {strategyList.length > 0 && <div className="strategy-history">
              <h2>Analyses enregistrées</h2>
              {strategyList.map((item) => <button key={item.id} onClick={() => setStrategyResult(item.result)}>{item.title}</button>)}
            </div>}
          </div>
        )}

        {page === 'Jeux' && (
          <div className="page-view games-page">
            <header><span>ATLAS GAMES</span><h1>ESPACE DE JEU</h1></header>
            <div className="game-tabs">
              <button className={gameTab === 'chess' ? 'active' : ''} onClick={() => setGameTab('chess')}>ÉCHECS</button>
              <button className={gameTab === 'draughts' ? 'active' : ''} onClick={() => setGameTab('draughts')}>DAMES 10×10</button>
              <button className={gameTab === 'unavailable' ? 'active' : ''} onClick={() => setGameTab('unavailable')}>AUTRES JEUX</button>
            </div>
            {gameTab === 'chess' && (
              <div className="game-layout">
                <div className="chess-board" aria-label="Plateau d'échecs">
                  {chess.board().map((rank, row) =>
                    rank.map((piece, col) => {
                      const square = `${'abcdefgh'[col]}${8 - row}` as Square
                      const symbol = piece ? ({ w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' }, b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' } })[piece.color][piece.type] : ''
                      return <button key={square} className={`${(row + col) % 2 ? 'dark' : 'light'} ${selectedSquare === square ? 'selected' : ''}`} onClick={() => squareClick(square)}>{symbol}</button>
                    }),
                  )}
                </div>
                <aside className="game-panel">
                  <h2>Échecs</h2>
                  <p><strong>État:</strong> {chessStatus || 'Nouvelle partie requise'}</p>
                  <label>Difficulté
                    <select value={difficulty} onChange={(event) => setDifficulty(Number(event.target.value))}>
                      <option value={1}>Entraînement</option><option value={2}>Standard</option><option value={3}>Élevée</option>
                    </select>
                  </label>
                  <button onClick={newChessGame}>NOUVELLE PARTIE</button>
                  <h3>Historique</h3>
                  <div className="move-history">{chessHistory.map((move, index) => <span key={`${move}-${index}`}>{index + 1}. {move}</span>)}</div>
                  {chessFen && <p className="fen">{chessFen}</p>}
                </aside>
              </div>
            )}
            {gameTab === 'draughts' && (
              <div className="game-layout">
                <div className="draught-board" aria-label="Plateau de dames 10×10">
                  {draughtBoard.flatMap((rank, row) =>
                    rank.map((piece, col) => (
                      <button key={`${row}-${col}`} className={`${(row + col) % 2 ? 'dark' : 'light'} ${draughtSelected?.[0] === row && draughtSelected?.[1] === col ? 'selected' : ''}`} onClick={() => draughtSquare(row, col)}>
                        {piece !== 0 && <span className={piece > 0 ? 'white-piece' : 'black-piece'}>{Math.abs(piece) === 2 ? 'K' : ''}</span>}
                      </button>
                    )),
                  )}
                </div>
                <aside className="game-panel">
                  <h2>Dames internationales</h2>
                  <p><strong>Tour:</strong> {draughtTurn === 'white' ? 'Blanc' : 'Noir'}</p>
                  <label>Difficulté
                    <select value={difficulty} onChange={(event) => setDifficulty(Number(event.target.value))}>
                      <option value={1}>Entraînement</option><option value={2}>Standard</option><option value={3}>Élevée</option>
                    </select>
                  </label>
                  <button onClick={newDraughtGame}>NOUVELLE PARTIE</button>
                  <p>Règles internationales: prise obligatoire sur 10×10.</p>
                </aside>
              </div>
            )}
            {gameTab === 'unavailable' && (
              <div className="unavailable-card"><strong>NON DISPONIBLE</strong><p>Go, backgammon, puissance 4, Othello et morpion ne sont pas encore implémentés.</p></div>
            )}
          </div>
        )}

        {page === 'Intelligence' && (
          <div className="page-view">
            <header><span>INTELLIGENCE</span><h1>FOURNISSEURS IA</h1></header>
            <div className="provider-grid">
              {providers.map((item) => (
                <article key={item.provider}>
                  <div><h2>{item.provider.toUpperCase()}</h2><span className={`provider-status ${item.status}`}>{item.status === 'connected' ? 'CONNECTÉ' : item.status === 'configuration_required' ? 'CONFIGURATION REQUISE' : item.status === 'disabled' ? 'DÉSACTIVÉ' : item.status === 'rate_limited' ? 'QUOTA / DÉBIT' : 'ERREUR'}</span></div>
                  <p>{item.detail}</p>
                  {item.status !== 'connected' && item.status !== 'disabled' && <button onClick={() => setPage('Paramètres')}>CONFIGURER</button>}
                </article>
              ))}
            </div>
          </div>
        )}

        {page === 'Voix' && (
          <div className="page-view">
            <header><span>F.R.I.D.A.Y. · VOIX</span><h1>INTERACTION VOCALE</h1></header>
            <section className="settings-grid voice-settings">
              <article>
                <h2>Routage vocal</h2>
                <label>Mode
                  <select value={voiceRouteMode} onChange={(event) => changeVoiceRouteMode(event.target.value as VoiceRouteMode)}>
                    <option value="browser">Compatibilité navigateur</option>
                    <option value="cloud">Cloud</option>
                    <option value="local" disabled>Local — moteur non installé</option>
                    <option value="hybrid" disabled>Hybride — moteur local requis</option>
                  </select>
                </label>
                <label>Reconnaissance (STT)
                  <select value={sttProvider} onChange={(event) => changeSttProvider(event.target.value as 'browser' | 'google' | 'local')}>
                    <option value="browser">Moteur navigateur</option>
                    <option value="google">Google Cloud Speech-to-Text</option>
                    <option value="local" disabled>Local — non disponible</option>
                  </select>
                </label>
                <p>Google Cloud : {voiceProviderTests.google?.status || voiceServiceStatus?.stt.google.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('google') }}>TESTER LA CONNEXION GOOGLE</button>
                {voiceProviderTests.google && <p>{voiceProviderTests.google.detail}</p>}
              </article>
              <article>
                <h2>Synthèse (TTS)</h2>
                <label>Fournisseur
                  <select value={ttsProvider} onChange={(event) => changeTtsProvider(event.target.value as 'browser' | 'elevenlabs' | 'local')}>
                    <option value="browser">Voix du navigateur</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="local" disabled>Local — non disponible</option>
                  </select>
                </label>
                <p>ElevenLabs : {voiceProviderTests.elevenlabs?.status || voiceServiceStatus?.tts.elevenlabs.state || 'non vérifié'}</p>
                <p>Profil {voiceLanguage}: {voiceServiceStatus?.tts.elevenlabs.voices[voiceLanguage] ? 'voix configurée côté serveur' : 'ID de voix non configuré'}</p>
                <button onClick={() => { void testVoiceProvider('elevenlabs') }}>TESTER LA CONNEXION ELEVENLABS</button>
                {voiceProviderTests.elevenlabs && <p>{voiceProviderTests.elevenlabs.detail}</p>}
                <button onClick={() => speakText(voiceLanguage === 'fr-FR' ? 'Bonjour. Ceci est un test vocal réel de F.R.I.D.A.Y.' : 'Hello. This is a real F.R.I.D.A.Y. voice test.')}>
                  TESTER LA SYNTHÈSE RÉELLE
                </button>
              </article>
            </section>
            <section className="voice-grid">
              <article className="voice-status-card">
                <h2>État vocal</h2>
                <strong className={`voice-state ${voiceStatus === 'erreur' ? 'error' : ''}`}>{voiceStatus.toUpperCase()}</strong>
                <p>{voiceError || 'Le microphone n’est activé qu’à votre demande. Aucun fichier audio n’est conservé.'}</p>
                <div className="voice-actions">
                  <button disabled={!voiceEnabled} onClick={voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? stopListening : startListening}>
                    {voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? 'ARRÊTER L’ÉCOUTE' : 'ACTIVER LE MICROPHONE'}
                  </button>
                  <button onClick={stopSpeaking}>COUPER LA VOIX</button>
                  <button onClick={repeatLastResponse}>RÉPÉTER</button>
                </div>
              </article>
              <article>
                <h2>Reconnaissance vocale</h2>
                <p><strong>STT sélectionné:</strong> {sttProvider === 'google' ? 'Google Cloud Speech-to-Text' : sttProvider === 'local' ? 'Moteur local indisponible' : (window.SpeechRecognition || window.webkitSpeechRecognition) ? 'Service navigateur disponible' : 'SERVICE VOCAL NON CONFIGURÉ'}</p>
                <p><strong>Langue:</strong> {voiceLanguage === 'fr-FR' ? 'Français (fr-FR)' : 'Anglais britannique (en-GB)'}</p>
                <label>Langue vocale
                  <select value={voiceLanguage} onChange={(event) => changeVoiceLanguage(event.target.value as 'fr-FR' | 'en-GB')}>
                    <option value="fr-FR">Français (fr-FR)</option>
                    <option value="en-GB">Anglais britannique (en-GB)</option>
                  </select>
                </label>
                <label htmlFor="voice-transcript">Texte reconnu</label>
                <textarea id="voice-transcript" value={transcript || input} onChange={(event) => { setTranscript(event.target.value); setInput(event.target.value); voiceDraftRef.current = true }} placeholder="Le texte reconnu apparaîtra ici..." />
                <button onClick={() => setPage('Accueil')}>OUVRIR LE CHAT</button>
              </article>
              <article>
                <h2>Synthèse vocale</h2>
                <p><strong>TTS sélectionné:</strong> {ttsProvider === 'elevenlabs' ? 'ElevenLabs' : ttsProvider === 'local' ? 'Moteur local indisponible' : 'Voix navigateur'}</p>
                <label><input type="checkbox" checked={voiceMode} disabled={!voiceEnabled} onChange={(event) => changeAutoSpeak(event.target.checked)} /> Lire automatiquement les réponses</label>
                <label>Voix
                  <select value={voiceURI} onChange={(event) => setVoiceURI(event.target.value)}>
                    <option value="">Voix automatique</option>
                    {compatibleVoices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>)}
                  </select>
                </label>
                {compatibleVoices.length === 0 && <p>Aucune voix réellement compatible avec cette langue n’est disponible actuellement dans le navigateur.</p>}
                <label>Volume <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => changeVoiceVolume(Number(event.target.value))} /></label>
                <label>Vitesse <input type="range" min="0.7" max="1.2" step="0.1" value={rate} onChange={(event) => changeVoiceRate(Number(event.target.value))} /></label>
              </article>
            </section>
          </div>
        )}

        {page === 'Récupération' && (
          <div className="page-view recovery-page">
            <header><span>J.A.R.V.I.S. · RECOVERY</span><h1>RÉCUPÉRATION DES MODULES</h1></header>
            <p className="recovery-intro">Actions ciblées, sans redémarrage global ni suppression des données persistantes.</p>
            <p className="recovery-commands">Commandes vocales reconnues : « annule l’interaction », « réinitialise la voix », « arrête la voix », « nouvelle conversation » et « arrêt d’urgence ».</p>
            {recoveryNotice && <div className="recovery-notice" role="status">{recoveryNotice}</div>}
            <section className="recovery-grid">
              <article>
                <span>01 / VOIX</span><h2>Réinitialiser F.R.I.D.A.Y.</h2>
                <p>Arrête l’écoute, la synthèse et la transcription incomplète. Les APIs réellement disponibles sont vérifiées.</p>
                <button onClick={() => { void resetVoiceModule() }}>VOICE RESET</button>
              </article>
              <article>
                <span>02 / INTERACTION</span><h2>Annuler la requête active</h2>
                <p>Interrompt les requêtes de conversation et analyses stratégiques en cours sans effacer l’historique.</p>
                <button onClick={() => { void cancelInteraction() }}>ANNULER L’INTERACTION</button>
              </article>
              <article>
                <span>03 / CONVERSATION</span><h2>Ouvrir une nouvelle conversation</h2>
                <p>Crée un espace neuf et conserve les conversations précédentes dans l’historique.</p>
                <button onClick={() => { void createConversation() }}>NOUVELLE CONVERSATION</button>
              </article>
              <article>
                <span>04 / MODULE</span><h2>Redémarrer un module</h2>
                <p>F.R.I.D.A.Y. peut être réinitialisé dans le navigateur. Le backend et le routeur IA ne sont pas des processus redémarrables depuis l’interface.</p>
                <button onClick={() => { void resetVoiceModule(true) }}>REDÉMARRER F.R.I.D.A.Y.</button>
                <small>Un redémarrage du backend nécessite une action locale sur son processus.</small>
              </article>
            </section>
            <section className="recovery-journal">
              <div><h2>Journal des incidents et récupérations</h2><button onClick={() => { void loadRecoveryEvents().catch((error) => setRecoveryNotice(`Journal RECOVERY inaccessible: ${(error as Error).message}`)) }}>ACTUALISER</button></div>
              {recoveryEvents.length
                ? recoveryEvents.map((entry) => (
                  <article key={entry.id}>
                    <time>{new Date(entry.created_at).toLocaleString()}</time>
                    <span className={entry.level === 'error' || entry.level === 'critical' ? 'incident' : ''}>{entry.level.toUpperCase()}</span>
                    <p>{entry.description}</p>
                  </article>
                ))
                : <p className="empty-copy">Aucun incident ni action RECOVERY enregistré.</p>}
            </section>
          </div>
        )}

        {page === 'Paramètres' && (
          <div className="page-view">
            <header><span>SYSTÈME</span><h1>PARAMÈTRES</h1></header>
            <section className="settings-grid">
              <article><h2>Fournisseur actif</h2><select value={provider} onChange={(event) => setProvider(event.target.value)}>
                <option value="">Aucun fournisseur sélectionné</option>
                {Object.entries(status?.providers || {}).filter(([, configured]) => configured).map(([name]) => <option key={name} value={name}>{name}</option>)}
              </select><p>La sélection est actuelle pour la session. Les clés restent côté backend.</p></article>
              <article><h2>Langue vocale</h2><select value={voiceLanguage} onChange={(event) => changeVoiceLanguage(event.target.value as 'fr-FR' | 'en-GB')}>
                <option value="fr-FR">Français (fr-FR)</option>
                <option value="en-GB">Anglais britannique (en-GB)</option>
              </select><p>La langue sélectionnée pilote à la fois la reconnaissance et la synthèse.</p></article>
              <article><h2>Modules</h2><p>A.T.L.A.S. / CORE: {status?.core}</p><p>GRIOT / MÉMOIRE: {status?.memory}</p><p>E.D.I.T.H. / CONTRÔLES SENTINEL LIMITÉS: {status?.sentinel}</p></article>
              <article><h2>E.D.I.T.H. · CONTRÔLES ACTUELS LIMITÉS</h2><p>Le contrôle SENTINEL bloque certains motifs de demande et journalise des actions; il ne constitue pas un système complet de permissions ou de cybersécurité.</p><button className="danger-button" onClick={toggleEmergencyStop}>{status?.emergency_stop ? 'RÉACTIVER ATLAS' : 'ARRÊT D’URGENCE'}</button></article>
              <article><h2>Sessions propriétaire</h2><p>Révoque toutes les sessions actives immédiatement, y compris celle-ci.</p><button className="danger-button" onClick={() => { void revokeAllSessions() }}>RÉVOQUER TOUTES LES SESSIONS</button></article>
            </section>
            {authStatus?.role === 'owner' && (
              <details className="legacy-memory admin-diagnostics">
                <summary>Diagnostics techniques — espace administrateur</summary>
                <p className="memory-notice">
                  Informations d’exécution réservées au propriétaire : rôles sollicités, états, erreurs, durées et coûts disponibles. Les analyses détaillées et chaînes de pensée ne sont pas exposées.
                </p>
                <button type="button" onClick={() => { void loadCouncilDiagnostics() }}>ACTUALISER LES DIAGNOSTICS</button>
                {councilDiagnosticsError && <p role="alert">{councilDiagnosticsError}</p>}
                <section className="settings-grid">
                  <article>
                    <h2>Configuration interne</h2>
                    <p>État : {councilStatus ? councilStatus.enabled ? 'activée' : 'désactivée' : 'indisponible'}</p>
                    <p>CORE : {councilStatus?.core.configured ? `${councilStatus.core.provider} · ${councilStatus.core.model || 'modèle hérité'} · connexion non testée` : 'configuration requise'}</p>
                    {councilStatus?.agents.map((agent: CouncilAgentStatus) => (
                      <p key={agent.id}>{agent.label}: {agent.configured ? `${agent.provider || 'fournisseur hérité'} · ${agent.model || 'modèle hérité'}` : 'non configuré'}</p>
                    ))}
                  </article>
                  <article>
                    <h2>Événements récents</h2>
                    {councilEvents.slice(0, 20).map((event) => (
                      <p key={event.id}><strong>{event.level.toUpperCase()}</strong> · {new Date(event.created_at).toLocaleString()} · {event.description}</p>
                    ))}
                    {councilEvents.length === 0 && <p className="empty-copy">Aucun événement enregistré.</p>}
                  </article>
                  <article>
                    <h2>Mesures des exécutions</h2>
                    <p>Les scores qualitatifs ne sont pas mesurés. Un coût non communiqué n’est pas assimilé à un coût nul.</p>
                    <div className="evaluation-list">
                      {evaluations.map((evaluation) => (
                        <article key={evaluation.id}>
                          <strong>{evaluation.result_status.toUpperCase()}</strong>
                          <span>{new Date(evaluation.created_at).toLocaleString()}</span>
                          <span>Durée : {evaluation.elapsed_ms === null ? 'n.d.' : `${evaluation.elapsed_ms} ms`}</span>
                          <span>Appels modèle : {evaluation.model_calls ?? 'n.d.'}</span>
                          <span>Sources : {evaluation.evidence_count ?? 'n.d.'}</span>
                          <span>Coût : {evaluation.cost_usd === null ? 'non communiqué' : `$${evaluation.cost_usd.toFixed(4)}`}</span>
                        </article>
                      ))}
                      {evaluations.length === 0 && <p className="empty-copy">Aucune mesure enregistrée.</p>}
                    </div>
                  </article>
                </section>
              </details>
            )}
            <header><span>F.R.I.D.A.Y. VOICE</span><h1>PARAMÈTRES VOCAUX</h1></header>
            <section className="settings-grid voice-settings">
              <article>
                <h2>Activation et confidentialité</h2>
                <label><input type="checkbox" checked={voiceEnabled} onChange={(event) => toggleVoiceEnabled(event.target.checked)} /> Activer F.R.I.D.A.Y. VOICE</label>
                <label><input type="checkbox" checked={voiceMode} disabled={!voiceEnabled} onChange={(event) => changeAutoSpeak(event.target.checked)} /> Lire automatiquement les réponses</label>
                <label><input type="checkbox" checked={transcriptRetention} onChange={(event) => changeTranscriptRetention(event.target.checked)} /> Conserver les transcriptions vocales dans la conversation</label>
                <label><input type="checkbox" checked={autoVoiceFallback} disabled /> Basculement automatique vers un moteur local (non disponible)</label>
                <p>Aucun fichier audio n’est conservé. Si la conservation est décochée, les tours vocaux ne sont pas ajoutés à l’historique persistant.</p>
              </article>
              <article>
                <h2>Mode et langue</h2>
                <label>Mode vocal
                  <select value={voiceRouteMode} onChange={(event) => changeVoiceRouteMode(event.target.value as VoiceRouteMode)}>
                    <option value="browser">Compatibilité navigateur</option>
                    <option value="cloud">Cloud</option>
                    <option value="local" disabled>Local — non disponible</option>
                    <option value="hybrid" disabled>Hybride — moteur local requis</option>
                  </select>
                </label>
                <label>Langue par défaut
                  <select value={voiceLanguage} onChange={(event) => changeVoiceLanguage(event.target.value as 'fr-FR' | 'en-GB')}>
                    <option value="fr-FR">Français (fr-FR)</option>
                    <option value="en-GB">Anglais britannique (en-GB)</option>
                  </select>
                </label>
                <label>Reconnaissance STT
                  <select value={sttProvider} onChange={(event) => changeSttProvider(event.target.value as 'browser' | 'google' | 'local')}>
                    <option value="browser">Moteur navigateur</option>
                    <option value="google">Google Cloud Speech-to-Text</option>
                    <option value="local" disabled>Local — non disponible</option>
                  </select>
                </label>
                <label>Synthèse TTS
                  <select value={ttsProvider} onChange={(event) => changeTtsProvider(event.target.value as 'browser' | 'elevenlabs' | 'local')}>
                    <option value="browser">Voix navigateur</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="local" disabled>Local — non disponible</option>
                  </select>
                </label>
                <label>Volume <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => changeVoiceVolume(Number(event.target.value))} /></label>
                <label>Vitesse <input type="range" min="0.7" max="1.2" step="0.1" value={rate} onChange={(event) => changeVoiceRate(Number(event.target.value))} /></label>
              </article>
              <article>
                <h2>Tests réels des fournisseurs</h2>
                <p>Google Cloud : {voiceProviderTests.google?.status || voiceServiceStatus?.stt.google.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('google') }}>TESTER GOOGLE STT</button>
                <p>ElevenLabs : {voiceProviderTests.elevenlabs?.status || voiceServiceStatus?.tts.elevenlabs.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('elevenlabs') }}>TESTER ELEVENLABS</button>
                {(voiceProviderTests.google || voiceProviderTests.elevenlabs) && (
                  <p>{voiceProviderTests.google?.detail || voiceProviderTests.elevenlabs?.detail}</p>
                )}
              </article>
            </section>
          </div>
        )}

        {page === 'Environnement' && (
          <div className="page-view">
            <header><span>S.H.I.E.L.D. NETWORK</span><h1>ADAPTATION MULTI-ENVIRONNEMENTS</h1></header>
            <p className="recovery-intro">Le responsive CSS adapte la mise en page; ce runtime adapte localement le rendu selon les signaux réellement exposés par le navigateur.</p>
            <section className="settings-grid">
              <article>
                <h2>Affichage</h2>
                <p>Profil : {environment?.viewport.layout || 'détection en cours'}</p>
                <p>Fenêtre : {environment ? `${environment.viewport.width} × ${environment.viewport.height}` : 'indisponible'}</p>
                <p>Responsive CSS : smartphone ≤ 600 px, tablette ≤ 900 px, ordinateur au-delà.</p>
              </article>
              <article>
                <h2>Capacités déclarées</h2>
                <p>Mémoire indicative : {environment?.device.memoryGiB === null || !environment ? 'non exposée par ce navigateur' : `${environment.device.memoryGiB} Gio`}</p>
                <p>Threads logiques : {environment?.device.logicalCores ?? 'non exposés'}</p>
                <p>DPR : {environment?.device.devicePixelRatio ?? 'inconnu'} · Tactile : {environment?.device.touchAvailable ? 'disponible' : 'non détecté'}</p>
                <p>Mouvement réduit : {environment?.device.reducedMotion ? 'préféré' : 'non demandé'}</p>
              </article>
              <article>
                <h2>Qualité graphique</h2>
                <p>Profil conseillé : {environment?.recommendedGraphicsQuality || 'équilibré'}</p>
                <p>Profil actif : {renderQuality}</p>
                <p>WebGL : {webglAvailable === null ? 'non vérifié' : webglAvailable ? 'initialisé' : 'indisponible; rendu de secours'}</p>
                <p>Le rendu baisse la résolution et le nombre de particules si les temps de trame restent élevés; il remonte prudemment si le rendu reste fluide.</p>
                <p>La charge CPU/GPU exacte n’est pas accessible à cette application; l’ajustement se fonde sur les capacités exposées et le temps de trame.</p>
              </article>
              <article>
                <h2>Réseau et backend</h2>
                <p>Connexion navigateur : {environment?.network.browserOnline ? 'en ligne' : environment ? 'hors ligne' : 'non mesurée'}</p>
                <p>Qualité estimée : {environment?.network.quality || 'inconnue'}</p>
                <p>Type effectif : {environment?.network.effectiveType || 'non exposé'} · RTT : {environment?.network.rttMs !== null && environment?.network.rttMs !== undefined ? `${environment.network.rttMs} ms` : 'non exposée'}</p>
                <p>API locale : {environment?.network.backendReachable === null || !environment ? 'pas encore vérifiée' : environment.network.backendReachable ? `joignable (${environment.network.backendLatencyMs} ms)` : 'injoignable'}</p>
                <p>Le navigateur ne fournit pas toujours les mesures réseau; la latence de l’API locale n’est pas présentée comme une mesure Internet.</p>
              </article>
              <article>
                <h2>Modes d’interaction</h2>
                <p>Dernière entrée observée : {environment?.input.lastObserved || 'aucune détectée'}</p>
                <p>Pointeur : {environment?.device.pointerMode || 'non détecté'} · Clavier et tactile pris en charge par les contrôles web.</p>
                <p>Voix : STT {environment?.input.speechRecognitionAvailable ? 'disponible' : 'indisponible'} · TTS {environment?.input.speechSynthesisAvailable ? 'disponible' : 'indisponible'} selon le navigateur.</p>
              </article>
              <article>
                <h2>Continuité multi-appareils</h2>
                <p>Non disponible : conversations stockées dans la base SQLite locale; l’interface pointe vers l’API loopback et aucune authentification/synchronisation de compte n’est configurée.</p>
              </article>
              <article>
                <h2>Intégrations et permissions</h2>
                <p>J.A.R.V.I.S. : vérification de santé API seulement; pas de télémétrie matérielle.</p>
                <p>D.U.M.-E. : module absent; aucune opération sur l’appareil n’est exécutée.</p>
                <p>E.D.I.T.H. : contrôles SENTINEL limités. Aucun privilège ni permission supplémentaire n’est accordé par S.H.I.E.L.D. NETWORK.</p>
              </article>
            </section>
          </div>
        )}

        {(page === 'Cyber' || page === 'World Scout' || page === 'Sentinel & Aegis') && (
          <div className="page-view unavailable">
            <header><span>MODULE</span><h1>{moduleLabels[page] || page.toUpperCase()}</h1></header>
            <div className="unavailable-card"><strong>NON DISPONIBLE</strong><p>{page === 'Cyber'
                ? 'ULTRON CYBER est réservé à des fonctions défensives autorisées et n’est pas encore implémenté.'
                : 'Ce module n’est pas encore implémenté. Aucune capacité de démonstration n’est simulée.'}</p></div>
          </div>
        )}

        {page === 'Centre de contrôle' && (
          <div className="page-view">
            <header><span>SYSTÈME</span><h1>CENTRE DE CONTRÔLE</h1></header>
            <div className="control-grid">
              <article><h2>Backend</h2><strong>{backendError ? 'INACCESSIBLE' : 'OPÉRATIONNEL'}</strong></article>
              <article><h2>IA</h2><strong>{provider ? `${provider.toUpperCase()} SÉLECTIONNÉ` : 'NON CONNECTÉ'}</strong></article>
              <article><h2>Mémoire</h2><strong>{memory.length} SOUVENIRS</strong></article>
              <article><h2>SENTINEL</h2><strong>{status?.emergency_stop ? 'ARRÊT D’URGENCE' : 'ACTIF'}</strong></article>
            </div>
          </div>
        )}
      </section>
    </main>
  )
}

export default App
