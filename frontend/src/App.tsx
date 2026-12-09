import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowDown,
  AudioLines,
  Brain,
  BrainCircuit,
  CalendarDays,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  Gamepad2,
  Globe2,
  House,
  LayoutDashboard,
  Languages,
  LogOut,
  Moon,
  Menu,
  Monitor,
  MessagesSquare,
  Mic,
  Music2,
  ShieldAlert,
  ShieldOff,
  Paperclip,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Square as StopSquare,
  SquarePen,
  Sun,
  Trash2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react'
import './App.css'
import './Knowledge.css'
import './theme.css'
import type { AtlasVisualState } from './components/AtlasHologram'
import { Chess, type Square } from 'chess.js'
import IconButton from './components/IconButton'
import PlannerPanel from './components/PlannerPanel'
import MusicModule, { type MusicModuleHandle } from './modules/MusicModule'
import TranslateModule, { type TranslateModuleHandle } from './modules/TranslateModule'
import DesktopModule, { type DesktopModuleHandle } from './modules/DesktopModule'
import VoiceRecorderModule, { type VoiceRecorderStatus } from './modules/VoiceRecorderModule'
import AudioHardwareDiagnostic from './modules/AudioHardwareDiagnostic'
import { startDoubleClapWake, type DoubleClapWakeHandle } from './modules/doubleClapWake'
import { startBargeInMonitor, type BargeInMonitorHandle } from './modules/bargeInMonitor'
import { parseDesktopIntent } from './modules/desktopIntent'
import { parseMusicIntent } from './modules/musicIntent'
import { normalizeRecoveryCommand, resetBrowserVoice } from './modules/recovery'
import {
  playElevenLabsStream,
  startLocalAudioCapture,
  startSpeechStream,
  type LocalAudioCapture,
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
import { parseTranslationIntent } from './modules/translationIntent'

const AtlasHologram = lazy(() => import('./components/AtlasHologram'))

const moduleLabels: Record<string, string> = {
  Conversations: 'K.A.R.E.N. · CONVERSATIONS',
  Stratégie: 'V.I.S.I.O.N. · STRATÉGIE',
  Jeux: 'ATLAS GAMES',
  Mémoire: 'Griot · MÉMOIRE',
  Voix: 'F.R.I.D.A.Y. · VOIX',
  'Diagnostic matériel': 'A.T.L.A.S. · DIAGNOSTIC AUDIO',
  'Enregistreur vocal': 'F.R.I.D.A.Y. · ENREGISTREUR',
  Récupération: 'J.A.R.V.I.S. · RECOVERY',
  Cyber: 'ULTRON CYBER',
  Environnement: 'S.H.I.E.L.D. NETWORK',
}
const navIcons: Record<string, ReactNode> = {
  Accueil: <House />,
  Conversations: <MessagesSquare />,
  Organisation: <CalendarDays />,
  Intelligence: <BrainCircuit />,
  Stratégie: <Compass />,
  Jeux: <Gamepad2 />,
  Mémoire: <Brain />,
  Voix: <AudioLines />,
  'Diagnostic matériel': <Mic />,
  'Enregistreur vocal': <Mic />,
  Récupération: <Wrench />,
  Environnement: <Globe2 />,
  'Sentinel & Aegis': <Shield />,
  Cyber: <Cpu />,
  'World Scout': <Globe2 />,
  'Centre de contrôle': <LayoutDashboard />,
  'A.T.L.A.S. MUSIC': <Music2 />,
  'A.T.L.A.S. TRANSLATE': <Languages />,
  'A.T.L.A.S. DESKTOP': <Monitor />,
  Paramètres: <Settings />,
}
const gameRecordTypes: Record<GameType, GameProgress['game_type']> = {
  chess: 'chess',
  draughts: 'draughts_10x10',
  connect4: 'connect4',
  tic_tac_toe: 'tic_tac_toe',
}
const gameLabels: Record<GameType, string> = {
  chess: 'Échecs',
  draughts: 'Dames internationales',
  connect4: 'Puissance 4',
  tic_tac_toe: 'Morpion',
}

type Conversation = { id: number; title: string }
type Message = { id: number | string; role: 'user' | 'assistant'; content: string; provider: string; model?: string | null; mode: string }
type SavedGame = { id: number; game_type: string; result: string; difficulty: number; created_at: string; finished_at: string | null }
type GameType = 'chess' | 'draughts' | 'connect4' | 'tic_tac_toe'
type ThemePreference = 'dark' | 'light' | 'system'
type GameProgress = {
  game_type: GameType | 'draughts_10x10'
  adaptive: boolean
  manual_difficulty: number
  estimated_level: number
  level_name: string
  player_side: string
  animations: boolean
  sound: boolean
  commentary: boolean
  games_played: number
  wins: number
  losses: number
  draws: number
  rating: number
  games_at_level: number
  avg_decision_quality: number
  tactical_errors: number
  missed_opportunities: number
}
type GameMessage = { role: 'user' | 'atlas' | 'notice'; content: string }

function ChessPiece({
  type,
  color,
}: {
  type: 'k' | 'q' | 'r' | 'b' | 'n' | 'p'
  color: 'w' | 'b'
}) {
  const gradientId = `chess-piece-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const base = <path d="M21 88h58v6H21zM28 79h44l5 9H23z" />
  let shape: ReactNode
  switch (type) {
    case 'k':
      shape = <><path d="M46 8h8v9h9v8h-9v10h-8V25h-9v-8h9zM36 40h28l-5 9H41zM32 51h36l-7 27H39z" />{base}</>
      break
    case 'q':
      shape = <><path d="m25 31 12 10 13-22 13 22 12-10-6 28H31zM30 62h40l-5 16H35z" /><circle cx="25" cy="27" r="5" /><circle cx="50" cy="16" r="5" /><circle cx="75" cy="27" r="5" />{base}</>
      break
    case 'r':
      shape = <><path d="M27 17h13v11h20V17h13v18H27zM31 39h38l-4 9H35zM34 50h32l-4 28H38z" />{base}</>
      break
    case 'b':
      shape = <><path d="M50 14c-11 0-19 9-19 19 0 8 5 14 12 18l-7 27h28l-7-27c7-4 12-10 12-18 0-10-8-19-19-19z" /><path d="m43 24 14 18" fill="none" stroke="currentColor" strokeWidth="4" />{base}</>
      break
    case 'n':
      shape = <><path d="M32 77c1-14 3-24-5-33 10-2 14-10 15-22 2-9 12-12 21-7 10 6 8 16 15 23l-5 11-9-3-7 14 9 18H32z" /><circle cx="60" cy="25" r="2.5" fill="currentColor" />{base}</>
      break
    default:
      shape = <><circle cx="50" cy="25" r="12" /><path d="M40 39h20l-3 9c8 5 12 13 13 30H30c1-17 5-25 13-30z" />{base}</>
  }
  return (
    <svg
      className={`chess-piece ${color === 'w' ? 'white' : 'black'}`}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      data-game-piece
    >
      <defs>
        <linearGradient id={gradientId} x1="24" y1="12" x2="76" y2="92" gradientUnits="userSpaceOnUse">
          {color === 'w' ? (
            <>
              <stop offset="0" stopColor="#fffef7" />
              <stop offset=".48" stopColor="#e2e8e7" />
              <stop offset="1" stopColor="#aebdc1" />
            </>
          ) : (
            <>
              <stop offset="0" stopColor="#627985" />
              <stop offset=".48" stopColor="#263943" />
              <stop offset="1" stopColor="#10181e" />
            </>
          )}
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`}>{shape}</g>
    </svg>
  )
}

const INTERNAL_IMAGE_CONTEXT_MARKER =
  '[DONNÉES VISUELLES NON FIABLES — observation extraite par A.T.L.A.S. Perception; l’image originale n’est pas conservée.]'
const PERMISSION_REQUEST_MARKERS = {
  public_sources: '[[ATLAS_PERMISSION:PUBLIC_SOURCES]]',
  deep_analysis: '[[ATLAS_PERMISSION:DEEP_ANALYSIS]]',
} as const
const TECHNICAL_PROVIDER_OR_MODEL_PATTERN =
  /\b(?:groq|gemini|openrouter|mistral|xai|openai|anthropic|claude|nvidia(?:\s+nim|_nim)?|cerebras|together(?:\s+ai)?|deepseek|perplexity|gpt(?:[-/][\w.-]+)?|llama(?:[-/][\w.-]+)?)\b/i

type PermissionRequestKind = keyof typeof PERMISSION_REQUEST_MARKERS
type PendingPermission = {
  kind: PermissionRequestKind
  query: string
  conversationId: number
}

function isExplicitPermissionResponse(value: string): boolean {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[.,!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const affirmativeResponses = new Set([
    'oui',
    'oui je t autorise',
    'je t autorise',
    'j autorise',
    'd accord',
    'oui d accord',
    'vas y',
    'oui vas y',
    'allez y',
    'oui fais le',
    'oui lance l analyse',
    'oui fais la recherche',
    'oui consulte les sources',
    'je confirme',
    'je donne mon accord',
    'tu as mon accord',
    'je t y autorise',
    'tu peux',
    'c est bon',
    'bien sur',
    'pas de probleme',
    'sans probleme',
    'oui pas de probleme',
    'oui pas de souci',
    'ca marche',
    'ok',
    'okay',
  ])
  if (affirmativeResponses.has(normalized)) return true
  const affirmativePrefix = /^(?:oui|ok|okay|d accord|vas y|allez y|je confirme|je t autorise|j autorise|bien sur|tu peux)(?:\s|$)/
  const refusal = /\b(?:non|pas|sans|refuse|annule)\b/
  return affirmativePrefix.test(normalized) && !refusal.test(normalized)
}

function messageContentForDisplay(message: Pick<Message, 'role' | 'content'>): string {
  if (message.role !== 'user') return message.content
  const internalContextIndex = message.content.lastIndexOf(INTERNAL_IMAGE_CONTEXT_MARKER)
  return internalContextIndex < 0
    ? message.content
    : message.content.slice(0, internalContextIndex).trimEnd()
}

function formatMessageContent(content: string): ReactNode[] {
  return content
    .split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g)
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index}>{part.slice(2, -2)}</strong>
      }
      if (part.startsWith('*') && part.endsWith('*')) {
        return <em key={index}>{part.slice(1, -1)}</em>
      }
      return part
    })
}

function conversationErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Erreur inconnue.'
  return TECHNICAL_PROVIDER_OR_MODEL_PATTERN.test(message)
    ? 'A.T.L.A.S. ne peut pas traiter cette demande pour le moment. Les détails techniques restent réservés aux diagnostics administrateur.'
    : message
}

type MemoryItem = { id: number; key: string; value: string }
type MemoryCategory = 'working' | 'long_term' | 'procedural' | 'episodic' | 'knowledge' | 'creator_profile'
type MemoryClassification = 'fact' | 'declaration' | 'hypothesis' | 'opinion' | 'unknown'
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
type Provider = { provider: string; status: 'connected' | 'tested' | 'observed' | 'not_tested' | 'configuration_required' | 'disabled' | 'rate_limited' | 'error'; enabled: boolean; configured: boolean; model: string; detail: string }
type Status = { core: string; memory: string; sentinel: string; emergency_stop: boolean; active_provider: string | null; providers: Record<string, boolean> }
type RecoveryEvent = { id: number; level: string; category: string; description: string; created_at: string }
type RecoveryAction = 'voice_reset' | 'interaction_reset' | 'module_restart' | 'new_conversation' | 'emergency_stop' | 'incident'
type RecoveryEventStatus = 'success' | 'unavailable' | 'failed' | 'no_active_operation'
type VoiceProviderTest = { provider: string; status: 'connected' | 'configuration_required' | 'disabled' | 'error'; detail: string }
type VoiceStatus = 'inactif' | 'connexion' | 'écoute' | 'transcription' | 'réflexion' | 'synthèse' | 'parole' | 'interrompu' | 'erreur'
type VoiceServiceStatus = {
  wake_word: { state: string; detail: string }
  wake_engine: {
    state: string
    wake_word: string
    double_clap: string
    passive_microphone: boolean
  }
  stt: {
    google: { configured: boolean; state: string }
    deepgram: { configured: boolean; state: string }
    local: { configured: boolean; state: string }
    browser: { state: string }
  }
  tts: {
    elevenlabs: {
      configured: boolean
      voices: Record<'fr-FR' | 'en-GB', boolean>
      state: string
    }
    google: {
      configured: boolean
      voices: Record<'fr-FR' | 'en-GB', boolean>
      state: string
    }
    cartesia: {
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
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('atlas.theme')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  const [systemThemeIsLight, setSystemThemeIsLight] = useState(
    () => window.matchMedia('(prefers-color-scheme: light)').matches,
  )
  const [page, setPage] = useState(() =>
    new URLSearchParams(window.location.search).get('page') === 'Organisation'
      ? 'Organisation'
      : 'Accueil',
  )
  const [authStatus, setAuthStatus] = useState<AuthSessionStatus | null>(null)
  const [authPassword, setAuthPassword] = useState('')
  const [showAuthPassword, setShowAuthPassword] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(true)
  const [authSubmitting, setAuthSubmitting] = useState(false)
  const [authTransition, setAuthTransition] = useState(false)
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
  const [isAtLatestMessage, setIsAtLatestMessage] = useState(true)
  const [pendingPermission, setPendingPermission] = useState<PendingPermission | null>(null)
  const [councilStatus, setCouncilStatus] = useState<CouncilStatus | null>(null)
  const [councilDiagnosticsError, setCouncilDiagnosticsError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [memoryKey, setMemoryKey] = useState('')
  const [memoryValue, setMemoryValue] = useState('')
  const [memorySearch, setMemorySearch] = useState('')
  const [griotCategory, setGriotCategory] = useState<MemoryCategory>('long_term')
  const [griotClassification, setGriotClassification] = useState<MemoryClassification>('unknown')
  const [griotKey, setGriotKey] = useState('')
  const [griotContent, setGriotContent] = useState('')

  const toggleSidebar = () => {
    if (window.matchMedia('(max-width: 900px)').matches) {
      setSidebarOpen((open) => !open)
      return
    }
    setSidebarOpen(false)
    setSidebarCollapsed((collapsed) => !collapsed)
  }
  const [griotSource, setGriotSource] = useState('Utilisateur')
  const [griotReference, setGriotReference] = useState('')
  const [griotConfidence, setGriotConfidence] = useState('')
  const [griotExpiresAt, setGriotExpiresAt] = useState('')
  const [editingGriotId, setEditingGriotId] = useState<string | null>(null)
  const [backendError, setBackendError] = useState('')
  const [recoveryNotice, setRecoveryNotice] = useState('')
  const [recoveryEvents, setRecoveryEvents] = useState<RecoveryEvent[]>([])
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('inactif')
  const [microphoneLevel, setMicrophoneLevel] = useState(0)
  const [voiceOutputLevel, setVoiceOutputLevel] = useState(0)
  const [voiceError, setVoiceError] = useState('')
  const [voiceMode, setVoiceMode] = useState(
    () => localStorage.getItem('atlas.voice.autoSpeak') === 'true',
  )
  const [continuousConversation, setContinuousConversationState] = useState(
    () => localStorage.getItem('atlas.voice.continuous') === 'true',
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
  const [sttProvider, setSttProvider] = useState<'browser' | 'google' | 'deepgram' | 'local'>(() => {
    const saved = localStorage.getItem('atlas.voice.sttProvider')
    return saved === 'google' || saved === 'deepgram' || saved === 'local' ? saved : 'browser'
  })
  const [remoteSttConsentProvider, setRemoteSttConsentProvider] = useState<
    'browser' | 'google' | 'deepgram' | ''
  >(() => {
    const saved = localStorage.getItem('atlas.voice.remoteSttConsentProvider')
    return saved === 'browser' || saved === 'google' || saved === 'deepgram' ? saved : ''
  })
  const [ttsProvider, setTtsProvider] = useState<'browser' | 'elevenlabs' | 'google' | 'cartesia' | 'local'>(() => {
    const saved = localStorage.getItem('atlas.voice.ttsProvider')
    return saved === 'browser' || saved === 'elevenlabs' || saved === 'google' || saved === 'cartesia' || saved === 'local' ? saved : 'local'
  })
  const [transcriptRetention, setTranscriptRetention] = useState(
    () => localStorage.getItem('atlas.voice.retainTranscripts') === 'true',
  )
  const [voiceServiceStatus, setVoiceServiceStatus] = useState<VoiceServiceStatus | null>(null)
  const [voiceProviderTests, setVoiceProviderTests] = useState<Record<string, VoiceProviderTest>>({})
  const [microphoneMuted, setMicrophoneMuted] = useState(
    () => localStorage.getItem('atlas.voice.microphoneMuted') === 'true',
  )
  const [privateVoiceMode, setPrivateVoiceMode] = useState(
    () => localStorage.getItem('atlas.voice.privateMode') === 'true',
  )
  const [recorderStatus, setRecorderStatus] = useState<VoiceRecorderStatus>('idle')
  const [recorderStartRequestId, setRecorderStartRequestId] = useState(0)
  const [recorderStopRequestId, setRecorderStopRequestId] = useState(0)
  const [recorderControlRequest, setRecorderControlRequest] = useState<{
    id: number
    action: 'pause' | 'resume' | 'stop' | 'cancel' | 'play'
  } | null>(null)
  const [recorderSearchRequest, setRecorderSearchRequest] = useState<{
    id: number
    query: string
  } | null>(null)
  const [doubleClapWakeActive, setDoubleClapWakeActive] = useState(false)
  const [doubleClapWakePending, setDoubleClapWakePending] = useState(false)
  const [doubleClapThreshold, setDoubleClapThreshold] = useState(() => {
    const saved = Number(localStorage.getItem('atlas.voice.doubleClapThreshold'))
    return Number.isFinite(saved) && saved >= 0.08 && saved <= 0.8 ? saved : 0.18
  })
  const [bargeInEnabled, setBargeInEnabled] = useState(
    () => localStorage.getItem('atlas.voice.bargeIn') === 'true',
  )
  const [bargeInSensitivity, setBargeInSensitivity] = useState(() => {
    const saved = Number(localStorage.getItem('atlas.voice.bargeInSensitivity'))
    return Number.isFinite(saved) && saved >= 0.01 && saved <= 0.15 ? saved : 0.035
  })
  const [bargeInActive, setBargeInActive] = useState(false)
  const [strategyTitle, setStrategyTitle] = useState('')
  const [strategySituation, setStrategySituation] = useState('')
  const [strategyObjective, setStrategyObjective] = useState('')
  const [strategyResult, setStrategyResult] = useState('')
  const [strategyLoading, setStrategyLoading] = useState(false)
  const [strategyList, setStrategyList] = useState<Array<{ id: number; title: string; result: string }>>([])
  const [gameTab, setGameTab] = useState<GameType>('chess')
  const [chess] = useState(() => new Chess())
  const [chessFen, setChessFen] = useState(chess.fen())
  const [chessGameId, setChessGameId] = useState('')
  const [chessHistory, setChessHistory] = useState<string[]>([])
  const [chessLegalMoves, setChessLegalMoves] = useState<string[]>([])
  const [chessStatus, setChessStatus] = useState('')
  const [chessFinished, setChessFinished] = useState(false)
  const [chessLastMove, setChessLastMove] = useState<string | null>(null)
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null)
  const [draughtBoard, setDraughtBoard] = useState<number[][]>([])
  const [draughtGameId, setDraughtGameId] = useState('')
  const [draughtTurn, setDraughtTurn] = useState('white')
  const [draughtStatus, setDraughtStatus] = useState('')
  const [draughtFinished, setDraughtFinished] = useState(false)
  const [draughtLastMove, setDraughtLastMove] = useState<{ from: number[]; to: number[] } | null>(null)
  const [draughtHistory, setDraughtHistory] = useState<string[]>([])
  const [draughtLegalMoves, setDraughtLegalMoves] = useState<Array<{ from: number[]; to: number[]; captured: number[] | null }>>([])
  const [draughtSelected, setDraughtSelected] = useState<[number, number] | null>(null)
  const [connectFourGameId, setConnectFourGameId] = useState('')
  const [connectFourBoard, setConnectFourBoard] = useState<number[][]>(() => Array.from({ length: 6 }, () => Array(7).fill(0)))
  const [connectFourTurn, setConnectFourTurn] = useState('white')
  const [connectFourLegalMoves, setConnectFourLegalMoves] = useState<number[]>([])
  const [connectFourHistory, setConnectFourHistory] = useState<number[]>([])
  const [connectFourLastMove, setConnectFourLastMove] = useState<{ row: number; column: number } | null>(null)
  const [connectFourStatus, setConnectFourStatus] = useState('')
  const [connectFourFinished, setConnectFourFinished] = useState(false)
  const [ticTacToeGameId, setTicTacToeGameId] = useState('')
  const [ticTacToeBoard, setTicTacToeBoard] = useState<number[][]>(() => Array.from({ length: 3 }, () => Array(3).fill(0)))
  const [ticTacToeTurn, setTicTacToeTurn] = useState('white')
  const [ticTacToeLegalMoves, setTicTacToeLegalMoves] = useState<Array<{ row: number; column: number }>>([])
  const [ticTacToeHistory, setTicTacToeHistory] = useState<number[]>([])
  const [ticTacToeLastMove, setTicTacToeLastMove] = useState<{ row: number; column: number } | null>(null)
  const [ticTacToeStatus, setTicTacToeStatus] = useState('')
  const [ticTacToeFinished, setTicTacToeFinished] = useState(false)
  const [savedGames, setSavedGames] = useState<SavedGame[]>([])
  const [gameProgress, setGameProgress] = useState<GameProgress[]>([])
  const [gameCreatedAt, setGameCreatedAt] = useState<string | null>(null)
  const [gameFinishedAt, setGameFinishedAt] = useState<string | null>(null)
  const [gameOutcome, setGameOutcome] = useState('in_progress')
  const [gameMessages, setGameMessages] = useState<GameMessage[]>([])
  const [gameDraft, setGameDraft] = useState('')
  const [gameCommentaryUnavailable, setGameCommentaryUnavailable] = useState(false)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const chatFormRef = useRef<HTMLFormElement>(null)
  const chatSubmissionLockRef = useRef(false)
  const gameChatSubmissionLockRef = useRef(false)
  const gameMoveLockRef = useRef(false)
  const shouldAutoScrollRef = useRef(true)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const musicModuleRef = useRef<MusicModuleHandle>(null)
  const translateModuleRef = useRef<TranslateModuleHandle>(null)
  const desktopModuleRef = useRef<DesktopModuleHandle>(null)
  const conversationIdRef = useRef<number | null>(null)
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const googleRecognitionRef = useRef<StreamingRecognition | null>(null)
  const localAudioCaptureRef = useRef<LocalAudioCapture | null>(null)
  const localSTTAbortRef = useRef<AbortController | null>(null)
  const microphoneStreamRef = useRef<MediaStream | null>(null)
  const ttsAbortRef = useRef<AbortController | null>(null)
  const voiceDraftRef = useRef(false)
  const localVoiceContextRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const localVoiceContextConversationRef = useRef<number | null>(null)
  const sttProviderRef = useRef(sttProvider)
  sttProviderRef.current = sttProvider
  const continuousConversationRef = useRef(continuousConversation)
  continuousConversationRef.current = continuousConversation
  const microphoneMutedRef = useRef(microphoneMuted)
  microphoneMutedRef.current = microphoneMuted
  const privateVoiceModeRef = useRef(privateVoiceMode)
  privateVoiceModeRef.current = privateVoiceMode
  const voiceSilenceTimerRef = useRef<number | null>(null)
  const voiceSubmissionSessionRef = useRef<number | null>(null)
  const voiceEndedSessionRef = useRef<number | null>(null)
  const voiceTranscriptReadyRef = useRef(false)
  const continuousResumePendingRef = useRef(false)
  const voiceActivityContextRef = useRef<AudioContext | null>(null)
  const voiceActivitySourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const voiceActivityAnalyserRef = useRef<AnalyserNode | null>(null)
  const voiceActivityFrameRef = useRef<number | null>(null)
  const voiceActivityMonitorActiveRef = useRef(false)
  const doubleClapWakeRef = useRef<DoubleClapWakeHandle | null>(null)
  const bargeInMonitorRef = useRef<BargeInMonitorHandle | null>(null)
  const doubleClapRequestRef = useRef(0)
  const bargeInRequestRef = useRef(0)
  const ttsPlaybackActiveRef = useRef(false)
  const activeOperationsRef = useRef(new Map<string, ActiveOperation>())
  const voiceSessionRef = useRef(0)
  const speechSessionRef = useRef(0)
  const reportRenderQuality = useCallback((quality: GraphicsQuality) => setRenderQuality(quality), [])
  const reportWebglStatus = useCallback((available: boolean) => setWebglAvailable(available), [])

  async function animateGameMove(
    gameType: GameType,
    from: string,
    to: string,
    options: {
      drop?: boolean
      capture?: boolean
      promotion?: boolean
      path?: string[]
      extraMoves?: Array<{ from: string; to: string }>
    } = {},
  ): Promise<void> {
    if (
      activeGameProfile?.animations === false
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) return
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve())
    })
    const board = document.querySelector<HTMLElement>(`[data-game-board="${gameType}"]`)
    if (!board) return

    const moves = [
      { from, to, path: options.path },
      ...(options.extraMoves ?? []).map((move) => ({ ...move, path: undefined })),
    ]
    const animations: Animation[] = []
    for (const move of moves) {
      const destination = board.querySelector<HTMLElement>(`[data-cell="${move.to}"]`)
      const piece = destination?.querySelector<HTMLElement>('[data-game-piece]')
      if (!destination || !piece) continue

      if (gameType === 'tic_tac_toe') {
        animations.push(piece.animate(
          [{ transform: 'scale(.35)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' },
        ))
      } else {
        const destinationRect = destination.getBoundingClientRect()
        const points = move.path?.length ? move.path : [move.from, move.to]
        const keyframes = points.flatMap((cellId) => {
          const cell = board.querySelector<HTMLElement>(`[data-cell="${cellId}"]`)
          if (!cell) return []
          const rect = cell.getBoundingClientRect()
          return [{
            transform: `translate3d(${rect.left - destinationRect.left}px, ${rect.top - destinationRect.top}px, 0)`,
          }]
        })
        if (keyframes.length < 2) continue
        keyframes[keyframes.length - 1] = { transform: 'translate3d(0, 0, 0)' }
        animations.push(piece.animate(keyframes, {
          duration: options.drop ? 320 : Math.min(500, 190 * (keyframes.length - 1)),
          easing: options.drop ? 'cubic-bezier(.22,.72,.28,1)' : 'cubic-bezier(.25,.68,.3,1)',
        }))
      }

      if (move === moves[0] && (options.capture || options.promotion)) {
        destination.classList.add(options.capture ? 'capture-impact' : 'promotion-impact')
        window.setTimeout(
          () => destination.classList.remove('capture-impact', 'promotion-impact'),
          420,
        )
      }
    }
    await Promise.all(animations.map((animation) => animation.finished))
  }

  async function animateCapturedPieces(gameType: GameType, cells: number[][]) {
    if (
      activeGameProfile?.animations === false
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) return
    const board = document.querySelector<HTMLElement>(`[data-game-board="${gameType}"]`)
    if (!board) return
    const animations = cells.flatMap(([row, column]) => {
      const piece = board.querySelector<HTMLElement>(
        `[data-cell="${row},${column}"] [data-game-piece]`,
      )
      return piece
        ? [piece.animate(
          [
            { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },
            { transform: 'scale(.35)', opacity: 0, filter: 'brightness(1.7)' },
          ],
          { duration: 180, easing: 'ease-in', fill: 'both' },
        )]
        : []
    })
    try {
      await Promise.all(animations.map((animation) => animation.finished))
    } finally {
      animations.forEach((animation) => animation.cancel())
    }
  }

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

  async function checkAuthSession(showSuccessTransition = false): Promise<boolean> {
    if (showSuccessTransition) setAuthLoading(true)
    let authenticated = false
    try {
      const session = await request('/api/auth/session')
      authenticated = Boolean(session.authenticated)
      setAuthStatus(session)
      setAuthError('')
      if (session.authenticated) {
        await Promise.all([refreshAll(), loadVoiceServiceStatus(), loadCouncilDiagnostics()])
      }
      return authenticated
    } catch (error) {
      setAuthError((error as Error).message)
      return false
    } finally {
      setAuthLoading(false)
      if (authenticated && showSuccessTransition) {
        setAuthTransition(true)
        window.setTimeout(() => setAuthTransition(false), 720)
      }
    }
  }

  async function retryAuthSession() {
    setAuthLoading(true)
    setAuthError('')
    await checkAuthSession()
  }

  async function login(event: FormEvent) {
    event.preventDefault()
    if (authSubmitting) return
    setAuthSubmitting(true)
    setAuthError('')
    try {
      await request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: authPassword }),
      })
      setAuthPassword('')
      await checkAuthSession(true)
    } catch (error) {
      setAuthError((error as Error).message)
    } finally {
      setAuthSubmitting(false)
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

  async function reloadProviderSettings() {
    try {
      await request('/api/providers/reload', { method: 'POST' })
      await Promise.all([refreshAll(), loadVoiceServiceStatus(), loadCouncilDiagnostics()])
      setVoiceError('')
    } catch (error) {
      setBackendError(`Rechargement de configuration refusé: ${(error as Error).message}`)
    }
  }

  async function testAIProvider(name: string) {
    try {
      const result = await request(`/api/providers/${encodeURIComponent(name)}/test`, {
        method: 'POST',
      }) as Provider
      setProviders((current) => current.map((item) => item.provider === name ? result : item))
    } catch (error) {
      setProviders((current) => current.map((item) => item.provider === name
        ? { ...item, status: 'error', detail: (error as Error).message }
        : item))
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

  async function testVoiceProvider(name: 'google' | 'deepgram' | 'elevenlabs' | 'google_tts' | 'cartesia' | 'local' | 'local_stt') {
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
      setPendingPermission(null)
      conversationIdRef.current = id
      setConversationId(id)
      localVoiceContextConversationRef.current = id
      localVoiceContextRef.current = []
      const history = await request(`/api/conversations/${id}/messages`)
      shouldAutoScrollRef.current = true
      setIsAtLatestMessage(true)
      setMessages(history)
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
      setPendingPermission(null)
      conversationIdRef.current = null
      setConversationId(null)
      localVoiceContextConversationRef.current = null
      localVoiceContextRef.current = []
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
    ttsPlaybackActiveRef.current = false
    stopBargeInMonitor()
    stopDoubleClapWake()
    stopVoiceActivityMonitor()
    continuousConversationRef.current = false
    setContinuousConversationState(false)
    localStorage.setItem('atlas.voice.continuous', 'false')
    continuousResumePendingRef.current = false
    clearVoiceTurnTimer()
    voiceSubmissionSessionRef.current = null
    voiceEndedSessionRef.current = null
    voiceTranscriptReadyRef.current = false
    localAudioCaptureRef.current?.abort()
    localAudioCaptureRef.current = null
    localSTTAbortRef.current?.abort()
    localSTTAbortRef.current = null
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
    stopDoubleClapWake()
    setRecorderStopRequestId((current) => current + 1)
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

  const stopDoubleClapWake = useCallback(() => {
    doubleClapRequestRef.current += 1
    const detector = doubleClapWakeRef.current
    doubleClapWakeRef.current = null
    setDoubleClapWakeActive(false)
    setDoubleClapWakePending(false)
    if (detector) {
      void detector.stop().catch((failure: unknown) => {
        setVoiceError(`Arrêt de la veille locale échoué: ${(failure as Error).message}`)
      })
    }
  }, [])

  const stopBargeInMonitor = useCallback(() => {
    bargeInRequestRef.current += 1
    const monitor = bargeInMonitorRef.current
    bargeInMonitorRef.current = null
    setBargeInActive(false)
    if (monitor) {
      void monitor.stop().catch((failure: unknown) => {
        setVoiceError(`Arrêt de la détection de prise de parole échoué: ${(failure as Error).message}`)
      })
    }
  }, [])

  async function startBargeInMonitoring(session: number) {
    if (
      !bargeInEnabled
      || !continuousConversationRef.current
      || microphoneMutedRef.current
      || privateVoiceModeRef.current
    ) return
    if (
      doubleClapWakeRef.current !== null
      || recorderStatus === 'recording'
      || recorderStatus === 'paused'
    ) {
      setRecoveryNotice('Détection d’interruption vocale suspendue pendant l’utilisation d’un autre microphone.')
      return
    }
    const requestId = ++bargeInRequestRef.current
    try {
      const monitor = await startBargeInMonitor(() => {
        const activeMonitor = bargeInMonitorRef.current
        bargeInMonitorRef.current = null
        setBargeInActive(false)
        void (activeMonitor?.stop() ?? Promise.resolve()).then(() => {
          if (
            requestId !== bargeInRequestRef.current
            || !bargeInEnabled
            || session !== speechSessionRef.current
            || !ttsPlaybackActiveRef.current
          ) return
          stopSpeaking(false)
          setRecoveryNotice('Nouvelle parole détectée localement; lecture interrompue, écoute de la nouvelle intervention.')
          window.setTimeout(() => {
            if (
              continuousConversationRef.current
              && voiceEnabled
              && !microphoneMutedRef.current
              && !privateVoiceModeRef.current
            ) void startListening()
          }, 250)
        }).catch((failure: unknown) => {
          setVoiceError(`Interruption vocale locale échouée: ${(failure as Error).message}`)
        })
      }, bargeInSensitivity)
      if (
        requestId !== bargeInRequestRef.current
        || session !== speechSessionRef.current
        || !ttsPlaybackActiveRef.current
      ) {
        await monitor.stop()
        return
      }
      bargeInMonitorRef.current = monitor
      setBargeInActive(true)
    } catch (failure) {
      if (
        requestId !== bargeInRequestRef.current
        || session !== speechSessionRef.current
        || !bargeInEnabled
      ) return
      setBargeInActive(false)
      setRecoveryNotice(`Barge-in local indisponible; utilisez STOP AUDIO. ${(failure as Error).message}`)
    }
  }

  async function toggleDoubleClapWake(enabled: boolean) {
    if (!enabled) {
      stopDoubleClapWake()
      return
    }
    if (!voiceEnabled || microphoneMutedRef.current || privateVoiceModeRef.current) {
      setRecoveryNotice('Réactivez la voix et quittez le mode privé avant d’activer l’écoute locale double-clap.')
      return
    }
    if (
      continuousConversationRef.current
      || voiceStatus === 'écoute'
      || voiceStatus === 'transcription'
      || voiceStatus === 'connexion'
    ) {
      setRecoveryNotice('Arrêtez d’abord la reconnaissance vocale active.')
      return
    }
    if (recorderStatus === 'recording' || recorderStatus === 'paused') {
      setRecoveryNotice('Arrêtez l’enregistreur avant d’activer le détecteur double-clap.')
      return
    }
    const requestId = ++doubleClapRequestRef.current
    setDoubleClapWakePending(true)
    try {
      const detector = await startDoubleClapWake(() => {
        const activeDetector = doubleClapWakeRef.current
        doubleClapWakeRef.current = null
        setDoubleClapWakeActive(false)
        void (activeDetector?.stop() ?? Promise.resolve()).then(() => {
          if (
            requestId !== doubleClapRequestRef.current
            || !voiceEnabled
            || microphoneMutedRef.current
            || privateVoiceModeRef.current
          ) return
          setPage('Accueil')
          setRecoveryNotice('Double-clap détecté localement; la reconnaissance vocale démarre maintenant.')
          changeContinuousConversation(true)
        }).catch((failure: unknown) => {
          setVoiceError(`Arrêt du détecteur après activation échoué: ${(failure as Error).message}`)
        })
      }, doubleClapThreshold)
      if (
        requestId !== doubleClapRequestRef.current
        || microphoneMutedRef.current
        || privateVoiceModeRef.current
      ) {
        await detector.stop()
        return
      }
      doubleClapWakeRef.current = detector
      setDoubleClapWakePending(false)
      setDoubleClapWakeActive(true)
      setVoiceError('')
      setRecoveryNotice('Détection double-clap active. Le microphone reste ouvert; le signal est traité localement, sans enregistrement ni transmission.')
    } catch (failure) {
      if (requestId === doubleClapRequestRef.current) {
        setDoubleClapWakePending(false)
        setDoubleClapWakeActive(false)
        setVoiceError(`Activation double-clap locale échouée: ${(failure as Error).message}`)
      }
    }
  }

  function setVoicePrivacyState(muted: boolean, privateMode: boolean) {
    microphoneMutedRef.current = muted
    privateVoiceModeRef.current = privateMode
    setMicrophoneMuted(muted)
    setPrivateVoiceMode(privateMode)
    localStorage.setItem('atlas.voice.microphoneMuted', String(muted))
    localStorage.setItem('atlas.voice.privateMode', String(privateMode))
    if (muted || privateMode) {
      stopDoubleClapWake()
      stopBargeInMonitor()
      stopListening(false, true)
      stopSpeaking(false)
      setRecorderStopRequestId((current) => current + 1)
    }
  }

  function toggleMicrophoneMute() {
    if (privateVoiceModeRef.current) {
      setRecoveryNotice('Désactivez d’abord le mode privé depuis l’interface.')
      return
    }
    const muted = !microphoneMutedRef.current
    setVoicePrivacyState(muted, false)
    setRecoveryNotice(muted
      ? 'Microphone coupé. Seule une action dans l’interface peut le réactiver.'
      : 'Microphone autorisé; aucune écoute ne démarre automatiquement.')
  }

  function togglePrivateVoiceMode() {
    const enabled = !privateVoiceModeRef.current
    setVoicePrivacyState(enabled, enabled)
    setRecoveryNotice(enabled
      ? 'Mode privé activé; microphone et enregistreur arrêtés. Réactivation uniquement depuis l’interface.'
      : 'Mode privé désactivé; le microphone reste arrêté jusqu’à une activation explicite.')
  }

  async function runVoiceRecoveryCommand(text: string): Promise<boolean> {
    const interpretation = await request('/api/voice/commands/interpret', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Voice-Request': '1',
      },
      body: JSON.stringify({ text }),
    }) as {
      matched: boolean
      command: {
        id: string
        action: string
        requires_confirmation: boolean
        payload: string
      } | null
    }

    if (interpretation.matched && interpretation.command) {
      const { action, payload } = interpretation.command
      if (action === 'emergency_stop') {
        if (window.confirm('Confirmer l’arrêt d’urgence SENTINEL ? La voix et les interactions seront interrompues.')) {
          await emergencyInterrupt()
        }
        return true
      }
      if (action === 'microphone_mute') {
        setVoicePrivacyState(true, false)
        setRecoveryNotice('Microphone coupé par commande. Utilisez l’interface pour le réactiver.')
        return true
      }
      if (action === 'private_mode') {
        setVoicePrivacyState(true, true)
        setRecoveryNotice('Mode privé activé. Utilisez l’interface pour le quitter.')
        return true
      }
      if (action === 'microphone_resume_request') {
        if (microphoneMutedRef.current || privateVoiceModeRef.current) {
          setRecoveryNotice('Réactivation vocale refusée en mode privé; utilisez le contrôle visible de l’interface.')
        } else {
          changeContinuousConversation(true)
        }
        return true
      }
      if (action === 'interrupt_speech') {
        stopSpeaking(false)
        setRecoveryNotice('Synthèse vocale interrompue.')
        return true
      }
      if (action === 'standby') {
        stopSpeaking(false)
        stopListening(false, true)
        setRecorderStopRequestId((current) => current + 1)
        setRecoveryNotice('Voix en veille. Aucun service backend ni système externe n’a été arrêté.')
        return true
      }
      if (action === 'shutdown_request') {
        if (window.confirm('Cette commande ne peut arrêter que la voix, l’écoute et l’enregistrement local. Aucun service backend ou ordinateur ne sera éteint. Continuer ?')) {
          stopSpeaking(false)
          stopListening(false, true)
          setRecorderStopRequestId((current) => current + 1)
          setRecoveryNotice('Voix et enregistrement arrêtés. L’arrêt complet du système n’est pas disponible par commande vocale.')
        }
        return true
      }
      if (action === 'wake') {
        setPage('Accueil')
        setRecoveryNotice('Commande reçue. Le mot de réveil ne fonctionne que pendant une écoute explicitement activée.')
        return true
      }
      if (action === 'recording_start') {
        setPage('Enregistreur vocal')
        setRecorderStartRequestId((current) => current + 1)
        return true
      }
      if (action === 'recording_search') {
        setRecorderSearchRequest((current) => ({
          id: (current?.id ?? 0) + 1,
          query: payload,
        }))
        setPage('Enregistreur vocal')
        return true
      }
      if (action === 'recording_play_last') {
        setPage('Enregistreur vocal')
        setRecorderControlRequest((current) => ({
          id: (current?.id ?? 0) + 1,
          action: 'play',
        }))
        return true
      }
      if (
        action === 'recording_pause'
        || action === 'recording_resume'
        || action === 'recording_stop'
        || action === 'recording_cancel'
      ) {
        const control = action === 'recording_pause' ? 'pause'
          : action === 'recording_resume' ? 'resume'
          : action === 'recording_stop' ? 'stop'
          : 'cancel'
        setRecorderControlRequest((current) => ({
          id: (current?.id ?? 0) + 1,
          action: control,
        }))
        setPage('Enregistreur vocal')
        return true
      }
    }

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
      stopSpeaking(false)
      stopListening(false, true)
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

  async function sendMessage(event?: FormEvent, voiceText?: string) {
    event?.preventDefault()
    const image = selectedImage
    const question = (voiceText ?? input).trim()
    const localVoiceTurn = voiceText !== undefined
    if (localVoiceTurn) voiceDraftRef.current = true
    const persistUserTurn = !voiceDraftRef.current || transcriptRetention
    if ((!question && !image) || loading || chatSubmissionLockRef.current) return
    const content = question || 'Analyse cette image et décris uniquement les éléments observables.'
    const pending = pendingPermission?.conversationId === conversationId
      ? pendingPermission
      : null
    const permissionApproved = Boolean(
      !localVoiceTurn
      &&
      pending
      && !image
      && isExplicitPermissionResponse(question),
    )
    const requestCouncilMode = permissionApproved && pending?.kind === 'deep_analysis'
    const searchEnabledForRequest = permissionApproved && pending?.kind === 'public_sources'
    const knowledgeQuery = searchEnabledForRequest ? pending?.query : undefined
    const analysisQuery = requestCouncilMode ? pending?.query : undefined
    const requestContent = permissionApproved && pending
      ? pending.kind === 'public_sources'
        ? 'L’utilisateur confirme explicitement, pour cette question uniquement, l’autorisation de consulter des sources publiques.'
        : 'L’utilisateur confirme explicitement, pour cette question uniquement, le lancement d’une analyse approfondie.'
      : content
    if (pendingPermission && !permissionApproved) setPendingPermission(null)
    chatSubmissionLockRef.current = true
    if (continuousConversationRef.current) stopListening(true)
    let id = conversationId
    let operation: ActiveOperation | null = null
    try {
      if (!image && !permissionApproved) {
        const translationIntent = parseTranslationIntent(content)
        if (translationIntent) {
          translateModuleRef.current?.prepareTranslation(translationIntent)
          setPage('A.T.L.A.S. TRANSLATE')
          setInput('')
          voiceDraftRef.current = false
          setTranscript('')
          setMessages((current) => [
            ...current,
            ...(!localVoiceTurn || persistUserTurn
              ? [{ id: crypto.randomUUID(), role: 'user' as const, content, provider: 'user', mode: 'local' }]
              : []),
            {
              id: crypto.randomUUID(),
              role: 'assistant',
              content: 'J’ai préparé le texte dans TRANSLATE. Vérifiez la langue cible et confirmez l’envoi avant de lancer la traduction.',
              provider: 'translate',
              mode: 'local',
            },
          ])
          setVoiceStatus('inactif')
          if ((voiceMode || localVoiceTurn) && voiceEnabled) speakText(
            'J’ai préparé le texte dans TRANSLATE. Vérifiez la langue cible et confirmez l’envoi avant de lancer la traduction.',
            localVoiceTurn,
          )
          return
        }
        const desktopIntent = parseDesktopIntent(content)
        if (desktopIntent) {
          setInput('')
          voiceDraftRef.current = false
          setTranscript('')
          let reply: string
          try {
            const result = await request('/api/desktop/actions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(desktopIntent),
            }) as {
              status: string
              detail: string
              request_id?: string
              files?: Array<{ name: string }>
            }
            let confirmedResult = result
            if (result.status === 'confirmation_required' && result.request_id) {
              if (window.confirm(result.detail)) {
                confirmedResult = await request(
                  `/api/desktop/actions/${encodeURIComponent(result.request_id)}/confirm`,
                  { method: 'POST' },
                ) as typeof result
              } else {
                await request(
                  `/api/desktop/actions/${encodeURIComponent(result.request_id)}/cancel`,
                  { method: 'POST' },
                )
                confirmedResult = { ...result, status: 'cancelled', detail: 'Action annulée avant exécution.' }
              }
            }
            if (desktopIntent.action === 'search_local_files') {
              const names = confirmedResult.files?.slice(0, 5).map((file) => file.name) ?? []
              reply = names.length
                ? `${confirmedResult.detail} Résultats : ${names.join(', ')}. Sélectionnez le fichier dans A.T.L.A.S. DESKTOP pour l’ouvrir.`
                : `${confirmedResult.detail} Vous pouvez sélectionner un autre dossier ou type de fichier dans A.T.L.A.S. DESKTOP.`
            } else {
              reply = confirmedResult.detail
            }
          } catch (caught) {
            const detail = caught instanceof Error ? caught.message : 'erreur système inconnue'
            reply = `Je n’ai pas exécuté cette action DESKTOP : ${detail}`
          }
          shouldAutoScrollRef.current = true
          setIsAtLatestMessage(true)
          setMessages((current) => [
            ...current,
            ...(!localVoiceTurn || persistUserTurn
              ? [{ id: crypto.randomUUID(), role: 'user' as const, content, provider: 'user', mode: 'local' }]
              : []),
            { id: crypto.randomUUID(), role: 'assistant', content: reply, provider: 'desktop', mode: 'local' },
          ])
          setVoiceStatus('inactif')
          if ((voiceMode || localVoiceTurn) && voiceEnabled) speakText(reply, localVoiceTurn)
          return
        }
        const musicIntent = parseMusicIntent(content)
        if (musicIntent && musicModuleRef.current) {
          const musicResponse = await musicModuleRef.current.handleIntent(musicIntent)
          setInput('')
          voiceDraftRef.current = false
          setTranscript('')
          shouldAutoScrollRef.current = true
          setIsAtLatestMessage(true)
          setMessages((current) => [
            ...current,
            ...(!localVoiceTurn || persistUserTurn
              ? [{ id: crypto.randomUUID(), role: 'user' as const, content, provider: 'user', mode: 'local' }]
              : []),
            { id: crypto.randomUUID(), role: 'assistant', content: musicResponse, provider: 'music', mode: 'local' },
          ])
          setVoiceStatus('inactif')
          if ((voiceMode || localVoiceTurn) && voiceEnabled) speakText(musicResponse, localVoiceTurn)
          return
        }
      }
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
      if (localVoiceContextConversationRef.current !== id) {
        localVoiceContextConversationRef.current = id
        localVoiceContextRef.current = []
      }
      const displayContent = image ? `${content}\n\n[Image jointe : ${image.name}]` : content
      setInput('')
      shouldAutoScrollRef.current = true
      setIsAtLatestMessage(true)
      const localMessageId = crypto.randomUUID()
      if (!localVoiceTurn || persistUserTurn) {
        setMessages((current) => [...current, { id: localMessageId, role: 'user', content: displayContent, provider: 'user', mode: 'live' }])
      }
      setLoading(true)
      setVoiceStatus('réflexion')
      const requestOperation = {
        id: localMessageId,
        controller: new AbortController(),
        timeoutId: 0,
        conversationId: id,
        component: 'ATLAS CORE',
      }
      operation = requestOperation
      const operationTimeoutMs = requestCouncilMode || image || localVoiceTurn ? 180000 : 65000
      requestOperation.timeoutId = window.setTimeout(() => {
        if (activeOperationsRef.current.has(requestOperation.id)) {
          void cancelInteraction(
            requestCouncilMode
              ? 'Délai dépassé pendant le traitement d’A.T.L.A.S.'
              : image
                ? 'Délai dépassé pendant l’analyse de l’image ou la réponse CORE'
                : 'Délai dépassé après 65 secondes',
            requestOperation.id,
          )
        }
      }, operationTimeoutMs)
      activeOperationsRef.current.set(requestOperation.id, requestOperation)
      let coreContent = requestContent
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
        coreContent = [
          content,
          INTERNAL_IMAGE_CONTEXT_MARKER,
          perception.observation.trim(),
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
          provider: localVoiceTurn ? 'local' : requestCouncilMode ? null : provider || null,
          persist: persistUserTurn,
          local_only: localVoiceTurn,
          ephemeral_context: localVoiceTurn && !persistUserTurn
            ? localVoiceContextRef.current.slice(-12)
            : [],
          knowledge_enabled: !localVoiceTurn && searchEnabledForRequest,
          ...(!localVoiceTurn && knowledgeQuery ? { knowledge_query: knowledgeQuery } : {}),
          ...(!localVoiceTurn && analysisQuery ? { analysis_query: analysisQuery } : {}),
        }),
      }
      let answer: {
        content: string
        provider: string
        model?: string | null
        mode: string
        permission_request?: PermissionRequestKind | null
      }
      if (requestCouncilMode) {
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
      if (localVoiceTurn && !persistUserTurn) {
        localVoiceContextRef.current = [
          ...localVoiceContextRef.current,
          { role: 'user' as const, content },
          { role: 'assistant' as const, content: answer.content },
        ].slice(-12)
      }
      if (permissionApproved) setPendingPermission(null)
      else if (
        (answer.permission_request === 'public_sources'
          || answer.permission_request === 'deep_analysis')
        && id
      ) {
        setPendingPermission({
          kind: answer.permission_request,
          query: content,
          conversationId: id,
        })
      }
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', ...answer }])
      if (image) {
        setSelectedImage(null)
        if (imageInputRef.current) imageInputRef.current.value = ''
      }
      if ((voiceMode || localVoiceTurn) && voiceEnabled) {
        speakText(answer.content, localVoiceTurn)
      }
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
        const localCoreMessage = error instanceof Error ? error.message : ''
        const safeMessage = localVoiceTurn
          && /^Le CORE local Ollama a refusé la requête \(HTTP \d{3}\)\.$/.test(localCoreMessage)
          ? localCoreMessage
          : conversationErrorMessage(error)
        setBackendError(safeMessage)
        if (localVoiceTurn) setVoiceError(safeMessage)
        setVoiceStatus('erreur')
        setMessages((current) => [...current, {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Erreur: ${safeMessage}`,
          provider: 'system',
          mode: 'error',
        }])
      }
    } finally {
      chatSubmissionLockRef.current = false
      if (localVoiceTurn) voiceDraftRef.current = false
      if (continuousResumePendingRef.current && continuousConversationRef.current) {
        continuousResumePendingRef.current = false
        window.setTimeout(() => resumeContinuousListening(), 0)
      }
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

  function handleMessagesScroll() {
    const container = messagesContainerRef.current
    if (!container) return
    const atLatest = container.scrollHeight - container.scrollTop - container.clientHeight <= 48
    shouldAutoScrollRef.current = atLatest
    setIsAtLatestMessage(atLatest)
  }

  function jumpToLatestMessage() {
    const container = messagesContainerRef.current
    if (!container) return
    shouldAutoScrollRef.current = true
    setIsAtLatestMessage(true)
    container.scrollTo({
      top: container.scrollHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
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
      expires_at: griotExpiresAt ? new Date(griotExpiresAt).toISOString() : null,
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
    setGriotExpiresAt('')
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
    setGriotExpiresAt(item.expires_at
      ? new Date(new Date(item.expires_at).getTime() - new Date(item.expires_at).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      : '')
  }

  async function deleteGriotMemory(id: string) {
    await request(`/api/griot/memories/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshAll()
  }

  async function toggleEmergencyStop() {
    const activating = !status?.emergency_stop
    const action = activating ? 'Activer' : 'Désactiver'
    const effect = activating
      ? 'Les interactions et actions système seront bloquées.'
      : 'Les opérations autorisées pourront reprendre.'
    if (!window.confirm(`${action} l’arrêt d’urgence SENTINEL ? ${effect}`)) return
    try {
      await request(`/api/sentinel/emergency-stop?active=${activating}`, { method: 'POST' })
      await refreshAll()
    } catch (error) {
      setBackendError(`État SENTINEL non modifié: ${(error as Error).message}`)
    }
  }

  function clearVoiceTurnTimer() {
    if (voiceSilenceTimerRef.current !== null) {
      window.clearTimeout(voiceSilenceTimerRef.current)
      voiceSilenceTimerRef.current = null
    }
  }

  function stopVoiceActivityMonitor() {
    voiceActivityMonitorActiveRef.current = false
    setMicrophoneLevel(0)
    if (voiceActivityFrameRef.current !== null) {
      window.cancelAnimationFrame(voiceActivityFrameRef.current)
      voiceActivityFrameRef.current = null
    }
    voiceActivitySourceRef.current?.disconnect()
    voiceActivitySourceRef.current = null
    voiceActivityAnalyserRef.current?.disconnect()
    voiceActivityAnalyserRef.current = null
    const context = voiceActivityContextRef.current
    voiceActivityContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
  }

  function startVoiceActivityMonitor(stream: MediaStream, session: number) {
    stopVoiceActivityMonitor()
    let context: AudioContext | null = null
    try {
      context = new AudioContext()
      voiceActivityContextRef.current = context
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      voiceActivitySourceRef.current = source
      voiceActivityAnalyserRef.current = analyser
      voiceActivityMonitorActiveRef.current = true
      const samples = new Float32Array(analyser.fftSize)
      let heardSpeech = false
      let lastSpeechAt = 0
      let lastLevelUpdate = 0
      const monitor = () => {
        if (
          !voiceActivityMonitorActiveRef.current
          || session !== voiceSessionRef.current
          || !continuousConversationRef.current
          || !googleRecognitionRef.current
        ) {
          stopVoiceActivityMonitor()
          return
        }
        analyser.getFloatTimeDomainData(samples)
        const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
        const now = performance.now()
        if (now - lastLevelUpdate >= 80) {
          setMicrophoneLevel(rms)
          lastLevelUpdate = now
        }
        if (rms >= 0.02) {
          heardSpeech = true
          lastSpeechAt = now
        } else if (heardSpeech && now - lastSpeechAt >= 1200) {
          voiceSubmissionSessionRef.current = session
          stopVoiceActivityMonitor()
          googleRecognitionRef.current?.stop()
          return
        }
        voiceActivityFrameRef.current = window.requestAnimationFrame(monitor)
      }
      void context.resume().then(() => {
        if (voiceActivityMonitorActiveRef.current) monitor()
      }).catch((error: unknown) => {
        if (session !== voiceSessionRef.current) return
        stopVoiceActivityMonitor()
        voiceSubmissionSessionRef.current = null
        const detail = `Détection de silence indisponible: ${(error as Error).message}`
        setVoiceError(detail)
        setVoiceStatus('erreur')
        googleRecognitionRef.current?.abort()
        void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
      })
    } catch (error) {
      stopVoiceActivityMonitor()
      const detail = `Détection de silence indisponible: ${(error as Error).message}`
      setVoiceError(detail)
      setVoiceStatus('erreur')
      googleRecognitionRef.current?.abort()
      void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
    }
  }

  function submitVoiceTurn(session: number) {
    if (
      !continuousConversationRef.current
      || voiceSubmissionSessionRef.current !== session
      || !voiceTranscriptReadyRef.current
    ) return
    clearVoiceTurnTimer()
    voiceSubmissionSessionRef.current = null
    voiceEndedSessionRef.current = null
    voiceTranscriptReadyRef.current = false
    window.setTimeout(() => {
      if (
        !continuousConversationRef.current
        || session !== voiceSessionRef.current
        || !voiceDraftRef.current
        || chatSubmissionLockRef.current
      ) return
      chatFormRef.current?.requestSubmit()
    }, 0)
  }

  function resumeContinuousListening() {
    if (
      !continuousConversationRef.current
      || !voiceEnabled
      || microphoneMutedRef.current
      || privateVoiceModeRef.current
      || (page !== 'Accueil' && page !== 'Conversations')
    ) return
    if (chatSubmissionLockRef.current) {
      continuousResumePendingRef.current = true
      return
    }
    continuousResumePendingRef.current = false
    window.setTimeout(() => {
      if (
        !continuousConversationRef.current
        || !voiceEnabled
        || microphoneMutedRef.current
        || privateVoiceModeRef.current
        || (page !== 'Accueil' && page !== 'Conversations')
        || recognitionRef.current
        || googleRecognitionRef.current
      ) return
      void startListening()
    }, 200)
  }

  function stopListening(preserveContinuous = false, abort = false) {
    stopVoiceActivityMonitor()
    if (!preserveContinuous && continuousConversationRef.current) {
      continuousConversationRef.current = false
      setContinuousConversationState(false)
      localStorage.setItem('atlas.voice.continuous', 'false')
    }
    continuousResumePendingRef.current = false
    clearVoiceTurnTimer()
    voiceSubmissionSessionRef.current = null
    voiceEndedSessionRef.current = null
    voiceTranscriptReadyRef.current = false
    if (localAudioCaptureRef.current) {
      if (abort) {
        localAudioCaptureRef.current.abort()
        localAudioCaptureRef.current = null
        microphoneStreamRef.current = null
        voiceSessionRef.current += 1
        setVoiceStatus('inactif')
      } else {
        setVoiceStatus('transcription')
        localAudioCaptureRef.current.stop()
      }
      return
    }
    if (localSTTAbortRef.current) {
      localSTTAbortRef.current.abort()
      localSTTAbortRef.current = null
      voiceSessionRef.current += 1
      setVoiceStatus('inactif')
      return
    }
    if (googleRecognitionRef.current) {
      if (abort) {
        googleRecognitionRef.current.abort()
        googleRecognitionRef.current = null
        microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
        microphoneStreamRef.current = null
        voiceSessionRef.current += 1
        setVoiceStatus('inactif')
      } else {
        googleRecognitionRef.current.stop()
        setVoiceStatus('transcription')
      }
      return
    }
    voiceSessionRef.current += 1
    if (abort) recognitionRef.current?.abort()
    else recognitionRef.current?.stop()
    recognitionRef.current = null
    microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
    microphoneStreamRef.current = null
    setVoiceStatus('inactif')
  }

  async function transcribeLocalAudio(
    wav: Blob,
    language: 'fr-FR' | 'en-GB',
    session: number,
  ) {
    const controller = new AbortController()
    localSTTAbortRef.current = controller
    try {
      const formData = new FormData()
      formData.append('file', wav, 'capture.wav')
      formData.append('language', language)
      const result = await request('/api/voice/stt/local/transcribe', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'X-Atlas-Voice-Request': '1' },
        body: formData,
      }) as { transcript: string; language: string; duration_ms: number }
      if (session !== voiceSessionRef.current || controller.signal.aborted) return
      const recognized = result.transcript.trim()
      if (!recognized) throw new Error('Whisper n’a reconnu aucune parole.')
      setTranscript(transcriptRetention ? recognized : '')
      setVoiceError('')
      setVoiceStatus('transcription')
      const handled = await runVoiceRecoveryCommand(recognized)
      if (session !== voiceSessionRef.current) return
      if (handled) {
        voiceDraftRef.current = false
        setInput('')
        setTranscript('')
        setVoiceStatus('inactif')
        return
      }
      voiceDraftRef.current = true
      setPage('Accueil')
      setVoiceStatus('inactif')
      void sendMessage(undefined, recognized)
    } catch (error) {
      if (controller.signal.aborted || session !== voiceSessionRef.current) return
      const detail = `Transcription locale échouée: ${(error as Error).message}`
      setVoiceError(detail)
      setVoiceStatus('erreur')
      void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
    } finally {
      if (localSTTAbortRef.current === controller) localSTTAbortRef.current = null
    }
  }

  async function startListening() {
    if (microphoneMutedRef.current || privateVoiceModeRef.current) {
      setRecoveryNotice('Le microphone est désactivé; réactivez-le depuis l’interface.')
      return
    }
    if (sttProvider !== 'local' && remoteSttConsentProvider !== sttProvider) {
      setVoiceError(
        'Autorisez explicitement le traitement audio pour le moteur STT sélectionné avant d’activer le microphone.',
      )
      setVoiceStatus('erreur')
      return
    }
    stopDoubleClapWake()
    if (
      recognitionRef.current
      || googleRecognitionRef.current
      || localAudioCaptureRef.current
      || localSTTAbortRef.current
    ) return
    const session = ++voiceSessionRef.current
    voiceEndedSessionRef.current = null
    voiceSubmissionSessionRef.current = null
    voiceTranscriptReadyRef.current = false
    if (voiceStatus === 'parole' || voiceStatus === 'synthèse') stopSpeaking(false)
    if (sttProvider === 'local') {
      if (!voiceServiceStatus?.stt.local.configured) {
        setVoiceError('Whisper local et son modèle multilingue ne sont pas installés.')
        setVoiceStatus('erreur')
        return
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
        setVoiceError('Capture microphone ou Web Audio indisponible dans ce navigateur.')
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
        const capture = await startLocalAudioCapture(
          stream,
          (wav) => {
            if (session !== voiceSessionRef.current) return
            localAudioCaptureRef.current = null
            microphoneStreamRef.current = null
            setVoiceStatus('transcription')
            void transcribeLocalAudio(wav, voiceLanguage, session)
          },
          (detail) => {
            if (session !== voiceSessionRef.current) return
            localAudioCaptureRef.current = null
            microphoneStreamRef.current = null
            setVoiceError(detail)
            setVoiceStatus('erreur')
            void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
          },
          (level) => {
            if (session === voiceSessionRef.current) setMicrophoneLevel(level)
          },
        )
        if (session !== voiceSessionRef.current) {
          capture.abort()
          return
        }
        localAudioCaptureRef.current = capture
        setTranscript('')
        setVoiceStatus('écoute')
      } catch (error) {
        if (session !== voiceSessionRef.current) return
        const detail = `Capture microphone locale impossible: ${(error as Error).message}`
        setVoiceError(detail)
        setVoiceStatus('erreur')
        microphoneStreamRef.current?.getTracks().forEach((track) => track.stop())
        microphoneStreamRef.current = null
        void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
      }
      return
    }
    if (sttProvider === 'google' || sttProvider === 'deepgram') {
      if (voiceProviderTests[sttProvider]?.status !== 'connected') {
        setVoiceError(`Testez d’abord la connexion ${sttProvider} depuis les paramètres.`)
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
        googleRecognitionRef.current = startSpeechStream(
          stream,
          voiceLanguage,
          (result) => {
            if (session !== voiceSessionRef.current) return
            setTranscript(result.transcript)
            setInput(result.transcript)
            voiceDraftRef.current = true
            voiceTranscriptReadyRef.current = true
            setVoiceStatus(result.final ? 'écoute' : 'transcription')
            clearVoiceTurnTimer()
            if (result.final && continuousConversationRef.current) {
              voiceSilenceTimerRef.current = window.setTimeout(() => {
                voiceSilenceTimerRef.current = null
                if (
                  session !== voiceSessionRef.current
                  || !continuousConversationRef.current
                ) return
                voiceSubmissionSessionRef.current = session
                googleRecognitionRef.current?.stop()
              }, 1200)
            }
          },
          () => {
            if (session === voiceSessionRef.current) setVoiceStatus('écoute')
          },
          (detail) => {
            if (session !== voiceSessionRef.current) return
            stopVoiceActivityMonitor()
            clearVoiceTurnTimer()
            voiceSubmissionSessionRef.current = null
            setVoiceError(detail)
            setVoiceStatus('erreur')
            void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
            googleRecognitionRef.current?.abort()
          },
          () => {
            if (session !== voiceSessionRef.current) return
            stopVoiceActivityMonitor()
            clearVoiceTurnTimer()
            googleRecognitionRef.current = null
            microphoneStreamRef.current = null
            setVoiceStatus((current) => current === 'erreur' ? 'erreur' : 'inactif')
            if (voiceSubmissionSessionRef.current === session) submitVoiceTurn(session)
          },
          sttProvider,
        )
        if (sttProvider === 'deepgram' && continuousConversationRef.current) {
          startVoiceActivityMonitor(stream, session)
        }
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
          if (continuousConversationRef.current) {
            voiceSubmissionSessionRef.current = session
            voiceTranscriptReadyRef.current = false
            recognition.stop()
          }
          void runVoiceRecoveryCommand(finalText).then((handled) => {
            if (session !== voiceSessionRef.current) return
            if (!handled) {
              setInput((current) => current ? `${current} ${finalText}`.trim() : finalText)
              voiceDraftRef.current = true
              voiceTranscriptReadyRef.current = true
              if (
                continuousConversationRef.current
                && voiceEndedSessionRef.current === session
              ) submitVoiceTurn(session)
            } else {
              voiceSubmissionSessionRef.current = null
              voiceTranscriptReadyRef.current = false
              if (continuousConversationRef.current) resumeContinuousListening()
            }
            setVoiceStatus('inactif')
          }).catch((error) => {
            voiceSubmissionSessionRef.current = null
            voiceTranscriptReadyRef.current = false
            const detail = `Commande vocale RECOVERY échouée: ${(error as Error).message}`
            setVoiceError(detail)
            setVoiceStatus('erreur')
            void recordRecoveryEvent('incident', 'ATLAS RECOVERY', 'failed', detail)
          })
        }
      }
      recognition.onerror = (event) => {
        if (session !== voiceSessionRef.current) return
        voiceSubmissionSessionRef.current = null
        voiceTranscriptReadyRef.current = false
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
          voiceEndedSessionRef.current = session
          if (voiceSubmissionSessionRef.current === session) submitVoiceTurn(session)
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

  function stopSpeaking(resumeListening = true) {
    const interrupted = ttsPlaybackActiveRef.current
      || voiceStatus === 'parole'
      || voiceStatus === 'synthèse'
    ttsPlaybackActiveRef.current = false
    setVoiceOutputLevel(0)
    stopBargeInMonitor()
    speechSessionRef.current += 1
    ttsAbortRef.current?.abort()
    ttsAbortRef.current = null
    window.speechSynthesis?.cancel()
    if (interrupted) {
      setVoiceStatus('interrompu')
      window.setTimeout(() => {
        setVoiceStatus((current) => current === 'interrompu' ? 'inactif' : current)
      }, 650)
    } else {
      setVoiceStatus((current) => current === 'écoute' || current === 'transcription' ? current : 'inactif')
    }
    if (resumeListening) resumeContinuousListening()
  }

  function speakText(text: string, forceLocal = false) {
    if (!voiceEnabled) {
      setVoiceError('F.R.I.D.A.Y. VOICE est désactivé dans les paramètres.')
      return
    }
    const selectedProvider = forceLocal ? 'local' : ttsProvider
    if (selectedProvider === 'local' || selectedProvider === 'elevenlabs' || selectedProvider === 'google' || selectedProvider === 'cartesia') {
      if (
        selectedProvider === 'local'
        && (forceLocal
          ? !voiceServiceStatus?.tts.local.configured
          : voiceProviderTests.local?.status !== 'connected')
      ) {
        setVoiceError('Piper local n’est pas prêt. Testez-le dans les paramètres; le navigateur ne sera pas utilisé automatiquement.')
        setVoiceStatus('erreur')
        return
      }
      if (selectedProvider === 'local') {
        const controller = new AbortController()
        ttsAbortRef.current?.abort()
        ttsAbortRef.current = controller
        const session = ++speechSessionRef.current
        setVoiceStatus('synthèse')
        setVoiceError('')
        void playElevenLabsStream(text, voiceLanguage, rate, volume, controller.signal, () => {
          if (session === speechSessionRef.current) {
            ttsPlaybackActiveRef.current = true
            setVoiceStatus('parole')
            void startBargeInMonitoring(session)
          }
        }, 'local', (level) => {
          if (session === speechSessionRef.current) setVoiceOutputLevel(level)
        }, (error) => {
          if (session === speechSessionRef.current) {
            setVoiceError(`Synchronisation audio holographique indisponible: ${error.message}`)
          }
        }).then(() => {
          if (session === speechSessionRef.current) {
            ttsPlaybackActiveRef.current = false
            setVoiceOutputLevel(0)
            stopBargeInMonitor()
            setVoiceStatus('inactif')
            resumeContinuousListening()
          }
        }).catch((error) => {
          if (controller.signal.aborted || session !== speechSessionRef.current) return
          ttsPlaybackActiveRef.current = false
          setVoiceOutputLevel(0)
          stopBargeInMonitor()
          const detail = `Synthèse locale échouée: ${(error as Error).message}`
          setVoiceError(detail)
          setVoiceStatus('erreur')
          void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
        }).finally(() => {
          if (ttsAbortRef.current === controller) ttsAbortRef.current = null
        })
        return
      }
      const testName = selectedProvider === 'google' ? 'google_tts' : selectedProvider
      if (voiceProviderTests[testName]?.status !== 'connected') {
        setVoiceError(`Testez d’abord la connexion ${selectedProvider} depuis les paramètres.`)
        setVoiceStatus('erreur')
        return
      }
      if (!voiceServiceStatus?.tts[selectedProvider].voices[voiceLanguage]) {
        setVoiceError(`Service vocal non configuré: aucune voix ${selectedProvider} n’est définie pour ${voiceLanguage}.`)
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
        if (session === speechSessionRef.current) {
          ttsPlaybackActiveRef.current = true
          setVoiceStatus('parole')
          void startBargeInMonitoring(session)
        }
      }, selectedProvider).then(() => {
        if (session === speechSessionRef.current) {
          ttsPlaybackActiveRef.current = false
          stopBargeInMonitor()
          setVoiceStatus('inactif')
          resumeContinuousListening()
        }
      }).catch((error) => {
        if (controller.signal.aborted) return
        if (session !== speechSessionRef.current) return
        ttsPlaybackActiveRef.current = false
        stopBargeInMonitor()
        const detail = `Synthèse ${selectedProvider} échouée: ${(error as Error).message}`
        setVoiceError(detail)
        setVoiceStatus('erreur')
        void recordRecoveryEvent('incident', 'F.R.I.D.A.Y. VOICE', 'failed', detail)
      }).finally(() => {
        if (ttsAbortRef.current === controller) ttsAbortRef.current = null
      })
      return
    }
    if (forceLocal) {
      setVoiceError('Le moteur Piper local n’est pas disponible; aucune synthèse distante ou navigateur ne sera utilisée en repli.')
      setVoiceStatus('erreur')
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
      if (session === speechSessionRef.current) {
        ttsPlaybackActiveRef.current = true
        setVoiceStatus('parole')
        void startBargeInMonitoring(session)
      }
    }
    utterance.onend = () => {
      if (session === speechSessionRef.current) {
        ttsPlaybackActiveRef.current = false
        stopBargeInMonitor()
        setVoiceStatus('inactif')
        resumeContinuousListening()
      }
    }
    utterance.onerror = (event) => {
      if (session !== speechSessionRef.current) return
      ttsPlaybackActiveRef.current = false
      stopBargeInMonitor()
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

  function changeSttProvider(value: 'browser' | 'google' | 'deepgram' | 'local') {
    if (
      value !== sttProvider
      && (continuousConversationRef.current
        || voiceStatus === 'écoute'
        || voiceStatus === 'transcription'
        || voiceStatus === 'connexion')
    ) stopListening(false, true)
    if (value === 'local' && continuousConversationRef.current) {
      continuousConversationRef.current = false
      setContinuousConversationState(false)
      localStorage.setItem('atlas.voice.continuous', 'false')
    }
    setSttProvider(value)
    localStorage.setItem('atlas.voice.sttProvider', value)
  }

  function changeRemoteSttConsent(enabled: boolean) {
    if (
      !enabled
      && (
        recognitionRef.current
        || googleRecognitionRef.current
        || microphoneStreamRef.current
        || voiceStatus === 'connexion'
        || voiceStatus === 'écoute'
        || voiceStatus === 'transcription'
      )
    ) stopListening(false, true)
    const approvedProvider = enabled && sttProvider !== 'local' ? sttProvider : ''
    setRemoteSttConsentProvider(approvedProvider)
    if (approvedProvider) {
      localStorage.setItem('atlas.voice.remoteSttConsentProvider', approvedProvider)
    } else {
      localStorage.removeItem('atlas.voice.remoteSttConsentProvider')
    }
  }

  function changeTtsProvider(value: 'browser' | 'elevenlabs' | 'google' | 'cartesia' | 'local') {
    stopSpeaking(false)
    setTtsProvider(value)
    localStorage.setItem('atlas.voice.ttsProvider', value)
  }

  function changeTranscriptRetention(enabled: boolean) {
    setTranscriptRetention(enabled)
    localStorage.setItem('atlas.voice.retainTranscripts', String(enabled))
  }

  function changeBargeInEnabled(enabled: boolean) {
    setBargeInEnabled(enabled)
    localStorage.setItem('atlas.voice.bargeIn', String(enabled))
    if (!enabled) stopBargeInMonitor()
  }

  function changeAutoSpeak(enabled: boolean) {
    if (!enabled && continuousConversationRef.current) changeContinuousConversation(false)
    setVoiceMode(enabled)
    localStorage.setItem('atlas.voice.autoSpeak', String(enabled))
  }

  function changeContinuousConversation(enabled: boolean) {
    if (!enabled) {
      stopListening()
      return
    }
    if (microphoneMutedRef.current || privateVoiceModeRef.current) {
      setRecoveryNotice('Activez le microphone depuis l’interface avant de lancer l’écoute continue.')
      return
    }
    continuousConversationRef.current = true
    setContinuousConversationState(true)
    localStorage.setItem('atlas.voice.continuous', 'true')
    changeAutoSpeak(true)
    if (page !== 'Accueil' && page !== 'Conversations') setPage('Accueil')
    if (voiceStatus !== 'parole' && voiceStatus !== 'synthèse') {
      void startListening()
    }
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
    if (mode === 'local') {
      if (!voiceServiceStatus?.stt.local.configured) {
        setVoiceError('Whisper local et son modèle multilingue ne sont pas installés.')
        return
      }
      setVoiceRouteMode(mode)
      localStorage.setItem('atlas.voice.mode', mode)
      changeSttProvider('local')
      changeTtsProvider('local')
      return
    }
    if (mode === 'hybrid') {
      setVoiceError('Le mode hybride n’est pas activé; aucun basculement automatique vers un fournisseur distant.')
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
      stopDoubleClapWake()
      changeAutoSpeak(false)
      stopListening(false, true)
      stopSpeaking(false)
    }
  }

  const compatibleVoices = voices.filter((voice) =>
    voiceLanguage === 'en-GB'
      ? voice.lang.toLowerCase().replace('_', '-').startsWith('en-gb')
      : voice.lang.toLowerCase().replace('_', '-').startsWith('fr'),
  )

  useEffect(() => {
    const stopWhenHidden = () => {
      if (document.visibilityState === 'hidden') stopDoubleClapWake()
    }
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => document.removeEventListener('visibilitychange', stopWhenHidden)
  }, [stopDoubleClapWake])

  useEffect(() => {
    void checkAuthSession()
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    const updateViewportHeight = () => {
      const root = document.documentElement
      root.style.setProperty('--app-height', `${viewport?.height ?? window.innerHeight}px`)
      root.style.setProperty('--app-top', `${viewport?.offsetTop ?? 0}px`)
    }

    updateViewportHeight()
    window.addEventListener('resize', updateViewportHeight)
    viewport?.addEventListener('resize', updateViewportHeight)
    viewport?.addEventListener('scroll', updateViewportHeight)
    return () => {
      window.removeEventListener('resize', updateViewportHeight)
      viewport?.removeEventListener('resize', updateViewportHeight)
      viewport?.removeEventListener('scroll', updateViewportHeight)
      document.documentElement.style.removeProperty('--app-height')
      document.documentElement.style.removeProperty('--app-top')
    }
  }, [])

  useEffect(() => {
    if (page === 'Stratégie') loadStrategyHistory().catch(() => undefined)
    if (page === 'Jeux') loadSavedGames().catch(() => undefined)
  }, [page])

  useEffect(() => {
    if (page === 'Accueil' || page === 'Conversations') return
    if (
      continuousConversationRef.current
      || recognitionRef.current
      || googleRecognitionRef.current
      || localAudioCaptureRef.current
      || localSTTAbortRef.current
    ) {
      stopListening(false, true)
    }
  }, [page])

  const stopListeningEvent = useEffectEvent(stopListening)
  const stopSpeakingEvent = useEffectEvent(stopSpeaking)

  useEffect(() => {
    const stopBackgroundVoice = () => {
      if (document.visibilityState === 'hidden') {
        stopDoubleClapWake()
        stopBargeInMonitor()
        stopListeningEvent(false, true)
        stopSpeakingEvent(false)
      }
    }
    document.addEventListener('visibilitychange', stopBackgroundVoice)
    return () => document.removeEventListener('visibilitychange', stopBackgroundVoice)
  }, [stopBargeInMonitor, stopDoubleClapWake])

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
    if (!shouldAutoScrollRef.current) return
    const container = messagesContainerRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
    setIsAtLatestMessage(true)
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

  async function loadSavedGames() {
    const [records, progress] = await Promise.all([
      request('/api/games/records'),
      request('/api/games/progress'),
    ])
    setSavedGames(records)
    setGameProgress(progress.games)
  }

  function gameResultLabel(result: string) {
    if (result === 'white_win') return 'Victoire du joueur'
    if (result === 'black_win') return 'Victoire d’A.T.L.A.S.'
    if (result === 'draw') return 'Partie nulle'
    if (result === 'abandoned') return 'Partie abandonnée'
    return 'Partie en cours'
  }

  function progressForGame(gameType: GameType) {
    return gameProgress.find((item) => item.game_type === gameRecordTypes[gameType])
  }

  async function selectGame(gameType: GameType) {
    setGameTab(gameType)
    const gameId = gameType === 'chess' ? chessGameId
      : gameType === 'draughts' ? draughtGameId
      : gameType === 'connect4' ? connectFourGameId
      : ticTacToeGameId
    if (!gameId) {
      setGameMessages([])
      setGameCreatedAt(null)
      setGameFinishedAt(null)
      setGameOutcome('in_progress')
      return
    }
    try {
      const [conversation, record] = await Promise.all([
        request(`/api/games/${gameType}/${gameId}/conversation`),
        request(`/api/games/records/${gameId}`),
      ])
      setGameMessages(conversation.messages)
      setGameCreatedAt(record.created_at)
      setGameFinishedAt(record.finished_at || null)
      setGameOutcome(record.result)
    } catch (error) {
      setBackendError(`Conversation de jeu inaccessible: ${(error as Error).message}`)
    }
  }

  async function updateGamePreference(gameType: GameType, changes: Partial<GameProgress>) {
    try {
      const progress = await request(`/api/games/progress/${gameRecordTypes[gameType]}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      })
      setGameProgress((current) => current.map((item) => (
        item.game_type === progress.game_type ? progress : item
      )))
    } catch (error) {
      setBackendError(`Paramètre de jeu non enregistré: ${(error as Error).message}`)
    }
  }

  async function resetGameProgress(gameType: GameType) {
    if (!window.confirm('Réinitialiser la progression et le niveau estimé de ce jeu ? Les parties enregistrées seront conservées.')) return
    try {
      const progress = await request(`/api/games/progress/${gameRecordTypes[gameType]}/reset`, { method: 'POST' })
      setGameProgress((current) => current.map((item) => (
        item.game_type === progress.game_type ? progress : item
      )))
    } catch (error) {
      setBackendError(`Progression non réinitialisée: ${(error as Error).message}`)
    }
  }

  async function persistGameMessage(gameType: GameType, gameId: string, message: { role: 'user' | 'atlas'; content: string }) {
    try {
      await request(`/api/games/${gameType}/${gameId}/conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: message.role, content: message.content }),
      })
    } catch (error) {
      setBackendError(`Conversation de jeu non enregistrée: ${(error as Error).message}`)
    }
  }

  async function addGameCommentary(gameType: GameType, gameId: string, event: string) {
    if (progressForGame(gameType)?.commentary === false) return
    try {
      const response = await request(`/api/games/${gameType}/${gameId}/commentary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event }),
      })
      const message = { role: 'atlas' as const, content: response.commentary }
      setGameMessages((messages) => [...messages, message])
      await persistGameMessage(gameType, gameId, message)
    } catch {
      if (!gameCommentaryUnavailable) {
        setGameCommentaryUnavailable(true)
        setGameMessages((messages) => [...messages, {
          role: 'notice',
          content: 'Les commentaires sont momentanément indisponibles; la partie reste jouable.',
        }])
      }
    }
  }

  async function sendGameMessage() {
    const message = gameDraft.trim()
    const gameType = gameTab
    const gameId = gameType === 'chess' ? chessGameId
      : gameType === 'draughts' ? draughtGameId
      : gameType === 'connect4' ? connectFourGameId
      : ticTacToeGameId
    if (!message || !gameId || gameChatSubmissionLockRef.current) return
    gameChatSubmissionLockRef.current = true
    setGameDraft('')
    const userMessage = { role: 'user' as const, content: message }
    setGameMessages((messages) => [...messages, userMessage])
    await persistGameMessage(gameType, gameId, userMessage)
    try {
      const response = await request(`/api/games/${gameType}/${gameId}/commentary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      })
      const atlasMessage = { role: 'atlas' as const, content: response.commentary }
      setGameMessages((messages) => [...messages, atlasMessage])
      await persistGameMessage(gameType, gameId, atlasMessage)
    } catch {
      setGameMessages((messages) => [...messages, {
        role: 'notice',
        content: 'A.T.L.A.S. ne peut pas commenter pour le moment. La partie n’est pas affectée.',
      }])
    } finally {
      gameChatSubmissionLockRef.current = false
    }
  }

  async function resumeSavedGame(recordId: number) {
    const result = await request(`/api/games/records/${recordId}`)
    const gameType: GameType = result.game_type === 'draughts_10x10' ? 'draughts' : result.game_type
    setGameCreatedAt(result.created_at)
    setGameFinishedAt(result.finished_at || null)
    setGameOutcome(result.result)
    setGameMessages(result.conversation || [])
    setGameCommentaryUnavailable(false)
    if (gameType === 'chess') {
      chess.load(result.fen)
      setChessGameId(result.game_id)
      setChessFen(result.fen)
      setChessHistory(result.history)
      setChessLegalMoves(result.legal_moves)
      setChessLastMove(result.last_move?.uci || null)
      setSelectedSquare(null)
      setChessFinished(result.game_over)
      setChessStatus(gameResultLabel(result.result))
      setGameTab('chess')
    } else if (gameType === 'draughts') {
      setDraughtGameId(result.game_id)
      setDraughtBoard(result.board)
      setDraughtTurn(result.turn)
      setDraughtHistory(result.history)
      setDraughtLegalMoves(result.legal_moves)
      setDraughtLastMove(result.last_move || null)
      setDraughtSelected(null)
      setDraughtFinished(result.game_over)
      setDraughtStatus(gameResultLabel(result.result))
      setGameTab('draughts')
    } else if (gameType === 'connect4') {
      setConnectFourGameId(result.game_id)
      setConnectFourBoard(result.board)
      setConnectFourTurn(result.turn)
      setConnectFourLegalMoves(result.legal_moves)
      setConnectFourHistory(result.history)
      setConnectFourLastMove(result.last_move)
      setConnectFourStatus(gameResultLabel(result.result))
      setConnectFourFinished(result.game_over)
      setGameTab('connect4')
    } else {
      setTicTacToeGameId(result.game_id)
      setTicTacToeBoard(result.board)
      setTicTacToeTurn(result.turn)
      setTicTacToeLegalMoves(result.legal_moves)
      setTicTacToeHistory(result.history)
      setTicTacToeLastMove(result.last_move)
      setTicTacToeStatus(gameResultLabel(result.result))
      setTicTacToeFinished(result.game_over)
      setGameTab('tic_tac_toe')
    }
  }

  async function startGame(gameType: GameType) {
    const progress = progressForGame(gameType)
    const query = progress && !progress.adaptive
      ? `?difficulty=${progress.manual_difficulty}`
      : ''
    const result = await request(`/api/games/${gameType}/new${query}`, { method: 'POST' })
    setGameCreatedAt(result.created_at)
    setGameFinishedAt(null)
    setGameOutcome('in_progress')
    if (gameType === 'chess') {
      chess.reset()
      setChessGameId(result.game_id)
      setChessFen(result.fen)
      setChessHistory(result.history)
      setChessLegalMoves(result.legal_moves)
      setChessLastMove(null)
      setSelectedSquare(null)
      setChessFinished(false)
      setChessStatus('À vous de jouer')
    } else if (gameType === 'draughts') {
      setDraughtGameId(result.game_id)
      setDraughtBoard(result.board)
      setDraughtTurn(result.turn)
      setDraughtHistory(result.history)
      setDraughtLegalMoves(result.legal_moves)
      setDraughtLastMove(null)
      setDraughtSelected(null)
      setDraughtFinished(false)
      setDraughtStatus('À vous de jouer')
    } else if (gameType === 'connect4') {
      setConnectFourGameId(result.game_id)
      setConnectFourBoard(result.board)
      setConnectFourTurn(result.turn)
      setConnectFourLegalMoves(result.legal_moves)
      setConnectFourHistory(result.history)
      setConnectFourLastMove(null)
      setConnectFourFinished(false)
      setConnectFourStatus('À vous de jouer')
    } else {
      setTicTacToeGameId(result.game_id)
      setTicTacToeBoard(result.board)
      setTicTacToeTurn(result.turn)
      setTicTacToeLegalMoves(result.legal_moves)
      setTicTacToeHistory(result.history)
      setTicTacToeLastMove(null)
      setTicTacToeFinished(false)
      setTicTacToeStatus('À vous de jouer')
    }
    setGameTab(gameType)
    setGameMessages([])
    setGameCommentaryUnavailable(false)
    await loadSavedGames()
    return result
  }

  async function newChessGame() {
    await startGame('chess')
  }

  async function newDraughtGame() {
    await startGame('draughts')
  }

  async function squareClick(square: Square) {
    if (gameMoveLockRef.current) return
    if (chessFinished) return
    let activeGameId = chessGameId
    if (!activeGameId) {
      const result = await startGame('chess')
      activeGameId = result.game_id
    }
    if (!selectedSquare) {
      const piece = chess.get(square)
      if (piece?.color === 'w') setSelectedSquare(square)
      return
    }
    try {
      const uciPrefix = `${selectedSquare}${square}`
      if (!chessLegalMoves.some((move) => move.startsWith(uciPrefix))) {
        const piece = chess.get(square)
        setSelectedSquare(piece?.color === 'w' ? square : null)
        return
      }
      const move = chess.move({ from: selectedSquare, to: square, promotion: 'q' })
      if (!move) {
        setSelectedSquare(null)
        return
      }
      gameMoveLockRef.current = true
      const uci = `${selectedSquare}${square}${move.promotion || ''}`
      const result = await request(`/api/games/chess/${activeGameId}/move?uci=${uci}`, { method: 'POST' })
      if (result.last_move?.captured_square) {
        await animateCapturedPieces('chess', [result.last_move.captured_square])
      }
      chess.load(result.fen)
      setChessFen(result.fen)
      setChessHistory(result.history)
      setChessLegalMoves(result.legal_moves)
      setChessLastMove(result.last_move?.uci || null)
      setSelectedSquare(null)
      setChessFinished(result.game_over)
      setChessStatus(result.game_over ? gameResultLabel(result.result) : 'A.T.L.A.S. réfléchit')
      setGameOutcome(result.result)
      setGameFinishedAt(result.finished_at || null)
      await animateGameMove(
        'chess',
        `${8 - Number(uci[1])},${uci.charCodeAt(0) - 97}`,
        `${8 - Number(uci[3])},${uci.charCodeAt(2) - 97}`,
        {
          capture: Boolean(result.last_move?.capture),
          promotion: Boolean(result.last_move?.promotion),
          extraMoves: result.last_move?.rook_move
            ? [{
              from: result.last_move.rook_move.from.join(','),
              to: result.last_move.rook_move.to.join(','),
            }]
            : [],
        },
      )
      if (result.last_move?.capture || result.last_move?.promotion || result.check || result.game_over) {
        await addGameCommentary('chess', activeGameId, 'Coup important du joueur')
      }
      if (!result.game_over) {
        const ai = await request(`/api/games/chess/${activeGameId}/ai?think_time=0.5`, { method: 'POST' })
        if (ai.last_move?.captured_square) {
          await animateCapturedPieces('chess', [ai.last_move.captured_square])
        }
        chess.load(ai.fen)
        setChessFen(ai.fen)
        setChessHistory(ai.history)
        setChessLegalMoves(ai.legal_moves)
        setChessLastMove(ai.last_move?.uci || null)
        setChessFinished(ai.game_over)
        setChessStatus(ai.game_over ? gameResultLabel(ai.result) : 'À vous de jouer')
        setGameOutcome(ai.result)
        setGameFinishedAt(ai.finished_at || null)
        if (ai.last_move?.uci) {
          await animateGameMove(
            'chess',
            `${8 - Number(ai.last_move.uci[1])},${ai.last_move.uci.charCodeAt(0) - 97}`,
            `${8 - Number(ai.last_move.uci[3])},${ai.last_move.uci.charCodeAt(2) - 97}`,
            {
              capture: Boolean(ai.last_move.capture),
              promotion: Boolean(ai.last_move.promotion),
              extraMoves: ai.last_move.rook_move
                ? [{
                  from: ai.last_move.rook_move.from.join(','),
                  to: ai.last_move.rook_move.to.join(','),
                }]
                : [],
            },
          )
        }
        if (ai.last_move?.capture || ai.last_move?.promotion || ai.check || ai.game_over) {
          await addGameCommentary('chess', activeGameId, 'Coup important d’A.T.L.A.S.')
        }
      }
      await loadSavedGames()
    } catch (error) {
      chess.load(chessFen)
      setSelectedSquare(null)
      setChessStatus((error as Error).message)
    } finally {
      gameMoveLockRef.current = false
    }
  }

  async function draughtSquare(row: number, col: number) {
    if (gameMoveLockRef.current) return
    if (!draughtGameId || draughtFinished) return
    if (!draughtSelected) {
      if (
        draughtBoard[row]?.[col] > 0
        && draughtLegalMoves.some((move) => move.from[0] === row && move.from[1] === col)
      ) setDraughtSelected([row, col])
      return
    }
    try {
      const selectedMoves = draughtLegalMoves.filter(
        (move) => move.from[0] === draughtSelected[0] && move.from[1] === draughtSelected[1],
      )
      if (!selectedMoves.some((move) => move.to[0] === row && move.to[1] === col)) {
        if (draughtBoard[row]?.[col] > 0) setDraughtSelected([row, col])
        else setDraughtSelected(null)
        return
      }
      gameMoveLockRef.current = true
      const result = await request(
        `/api/games/draughts/${draughtGameId}/move?from_row=${draughtSelected[0]}&from_col=${draughtSelected[1]}&to_row=${row}&to_col=${col}`,
        { method: 'POST' },
      )
      if (!result.continuation && result.last_move?.captured?.length) {
        await animateCapturedPieces('draughts', result.last_move.captured)
      }
      setDraughtBoard(result.board)
      setDraughtTurn(result.turn)
      setDraughtHistory(result.history)
      setDraughtLegalMoves(result.legal_moves)
      setDraughtLastMove(result.last_move || null)
      setDraughtSelected(null)
      setDraughtFinished(result.game_over)
      setDraughtStatus(result.game_over ? gameResultLabel(result.result) : result.continuation ? 'Continuez la prise' : 'A.T.L.A.S. réfléchit')
      setGameOutcome(result.result)
      setGameFinishedAt(result.finished_at || null)
      await animateGameMove(
        'draughts',
        `${draughtSelected[0]},${draughtSelected[1]}`,
        `${row},${col}`,
        { capture: Boolean(result.last_move?.capture_count), promotion: Boolean(result.last_move?.promotion) },
      )
      if (!result.continuation && (result.last_move?.capture_count || result.last_move?.promotion || result.game_over)) {
        await addGameCommentary('draughts', draughtGameId, 'Prise ou promotion du joueur')
      }
      if (!result.continuation && !result.game_over) {
        const ai = await request(`/api/games/draughts/${draughtGameId}/ai`, { method: 'POST' })
        if (ai.last_move?.captured?.length) {
          await animateCapturedPieces('draughts', ai.last_move.captured)
        }
        setDraughtBoard(ai.board)
        setDraughtTurn(ai.turn)
        setDraughtHistory(ai.history)
        setDraughtLegalMoves(ai.legal_moves)
        setDraughtLastMove(ai.last_move || null)
        setDraughtFinished(ai.game_over)
        setDraughtStatus(ai.game_over ? gameResultLabel(ai.result) : 'À vous de jouer')
        setGameOutcome(ai.result)
        setGameFinishedAt(ai.finished_at || null)
        if (ai.last_move) {
          const actions = ai.last_move.actions as Array<{ from: number[]; to: number[] }> | undefined
          const path = actions?.length
            ? [actions[0].from, ...actions.map((action) => action.to)].map((point) => point.join(','))
            : undefined
          await animateGameMove(
            'draughts',
            `${ai.last_move.from[0]},${ai.last_move.from[1]}`,
            `${ai.last_move.to[0]},${ai.last_move.to[1]}`,
            {
              capture: Boolean(ai.last_move.capture_count),
              promotion: Boolean(ai.last_move.promotion),
              path,
            },
          )
        }
        if (ai.last_move?.capture_count || ai.last_move?.promotion || ai.game_over) {
          await addGameCommentary('draughts', draughtGameId, 'Prise ou promotion d’A.T.L.A.S.')
        }
      }
      await loadSavedGames()
    } catch (error) {
      setDraughtStatus((error as Error).message)
    } finally {
      gameMoveLockRef.current = false
    }
  }

  async function playConnectFourColumn(column: number) {
    if (gameMoveLockRef.current) return
    if (!connectFourGameId || connectFourFinished || connectFourTurn !== 'white') return
    gameMoveLockRef.current = true
    try {
      const player = await request(`/api/games/connect4/${connectFourGameId}/move?column=${column}`, { method: 'POST' })
      setConnectFourBoard(player.board)
      setConnectFourTurn(player.turn)
      setConnectFourLegalMoves(player.legal_moves)
      setConnectFourHistory(player.history)
      setConnectFourLastMove(player.last_move)
      setConnectFourFinished(player.game_over)
      setConnectFourStatus(player.game_over ? gameResultLabel(player.result) : 'A.T.L.A.S. réfléchit')
      setGameOutcome(player.result)
      setGameFinishedAt(player.finished_at || null)
      if (player.last_move) {
        await animateGameMove('connect4', `0,${column}`, `${player.last_move.row},${player.last_move.column}`, { drop: true })
      }
      if (player.game_over) {
        await addGameCommentary('connect4', connectFourGameId, 'La partie vient de se terminer.')
      } else {
        const ai = await request(`/api/games/connect4/${connectFourGameId}/ai`, { method: 'POST' })
        setConnectFourBoard(ai.board)
        setConnectFourTurn(ai.turn)
        setConnectFourLegalMoves(ai.legal_moves)
        setConnectFourHistory(ai.history)
        setConnectFourLastMove(ai.last_move)
        setConnectFourFinished(ai.game_over)
        setConnectFourStatus(ai.game_over ? gameResultLabel(ai.result) : 'À vous de jouer')
        setGameOutcome(ai.result)
        setGameFinishedAt(ai.finished_at || null)
        if (ai.last_move) {
          await animateGameMove('connect4', `0,${ai.last_move.column}`, `${ai.last_move.row},${ai.last_move.column}`, { drop: true })
        }
        if (ai.game_over) await addGameCommentary('connect4', connectFourGameId, 'La partie vient de se terminer.')
      }
      await loadSavedGames()
    } catch (error) {
      setConnectFourStatus((error as Error).message)
    } finally {
      gameMoveLockRef.current = false
    }
  }

  async function playTicTacToeCell(row: number, column: number) {
    if (gameMoveLockRef.current) return
    if (!ticTacToeGameId || ticTacToeFinished || ticTacToeTurn !== 'white') return
    gameMoveLockRef.current = true
    try {
      const player = await request(`/api/games/tic_tac_toe/${ticTacToeGameId}/move?row=${row}&column=${column}`, { method: 'POST' })
      setTicTacToeBoard(player.board)
      setTicTacToeTurn(player.turn)
      setTicTacToeLegalMoves(player.legal_moves)
      setTicTacToeHistory(player.history)
      setTicTacToeLastMove(player.last_move)
      setTicTacToeFinished(player.game_over)
      setTicTacToeStatus(player.game_over ? gameResultLabel(player.result) : 'A.T.L.A.S. réfléchit')
      setGameOutcome(player.result)
      setGameFinishedAt(player.finished_at || null)
      if (player.last_move) {
        await animateGameMove('tic_tac_toe', `${row},${column}`, `${row},${column}`)
      }
      if (player.game_over) {
        await addGameCommentary('tic_tac_toe', ticTacToeGameId, 'La partie vient de se terminer.')
      } else {
        const ai = await request(`/api/games/tic_tac_toe/${ticTacToeGameId}/ai`, { method: 'POST' })
        setTicTacToeBoard(ai.board)
        setTicTacToeTurn(ai.turn)
        setTicTacToeLegalMoves(ai.legal_moves)
        setTicTacToeHistory(ai.history)
        setTicTacToeLastMove(ai.last_move)
        setTicTacToeFinished(ai.game_over)
        setTicTacToeStatus(ai.game_over ? gameResultLabel(ai.result) : 'À vous de jouer')
        setGameOutcome(ai.result)
        setGameFinishedAt(ai.finished_at || null)
        if (ai.last_move) {
          await animateGameMove('tic_tac_toe', `${ai.last_move.row},${ai.last_move.column}`, `${ai.last_move.row},${ai.last_move.column}`)
        }
        if (ai.game_over) await addGameCommentary('tic_tac_toe', ticTacToeGameId, 'La partie vient de se terminer.')
      }
      await loadSavedGames()
    } catch (error) {
      setTicTacToeStatus((error as Error).message)
    } finally {
      gameMoveLockRef.current = false
    }
  }

  async function undoCurrentGame() {
    if (gameMoveLockRef.current) return
    const gameType = gameTab
    const gameId = gameType === 'chess' ? chessGameId
      : gameType === 'draughts' ? draughtGameId
      : gameType === 'connect4' ? connectFourGameId
      : ticTacToeGameId
    if (!gameId) return
    gameMoveLockRef.current = true
    try {
      const state = await request(`/api/games/${gameType}/${gameId}/undo`, { method: 'POST' })
      setGameOutcome(state.result)
      setGameFinishedAt(state.finished_at || null)
      if (gameType === 'chess') {
        chess.load(state.fen)
        setChessFen(state.fen)
        setChessHistory(state.history)
        setChessLegalMoves(state.legal_moves)
        setChessLastMove(state.last_move?.uci || null)
        setSelectedSquare(null)
        setChessFinished(state.game_over)
        setChessStatus('À vous de jouer')
      } else if (gameType === 'draughts') {
        setDraughtBoard(state.board)
        setDraughtTurn(state.turn)
        setDraughtHistory(state.history)
        setDraughtLegalMoves(state.legal_moves)
        setDraughtLastMove(state.last_move || null)
        setDraughtSelected(null)
        setDraughtFinished(state.game_over)
        setDraughtStatus('À vous de jouer')
      } else if (gameType === 'connect4') {
        setConnectFourBoard(state.board)
        setConnectFourTurn(state.turn)
        setConnectFourLegalMoves(state.legal_moves)
        setConnectFourHistory(state.history)
        setConnectFourLastMove(state.last_move || null)
        setConnectFourFinished(state.game_over)
        setConnectFourStatus('À vous de jouer')
      } else {
        setTicTacToeBoard(state.board)
        setTicTacToeTurn(state.turn)
        setTicTacToeLegalMoves(state.legal_moves)
        setTicTacToeHistory(state.history)
        setTicTacToeLastMove(state.last_move || null)
        setTicTacToeFinished(state.game_over)
        setTicTacToeStatus('À vous de jouer')
      }
    } catch (error) {
      setBackendError(`Tour non annulé: ${(error as Error).message}`)
    } finally {
      gameMoveLockRef.current = false
    }
  }

  async function abandonCurrentGame() {
    const gameId = gameTab === 'chess' ? chessGameId
      : gameTab === 'draughts' ? draughtGameId
      : gameTab === 'connect4' ? connectFourGameId
      : ticTacToeGameId
    if (!gameId) return
    const gameType = gameTab
    const result = await request(`/api/games/${gameType}/${gameId}/abandon`, { method: 'POST' })
    setGameOutcome(result.result)
    setGameFinishedAt(result.finished_at || null)
    if (gameType === 'chess') {
      setChessStatus(gameResultLabel(result.result))
      setChessLegalMoves(result.legal_moves)
      setChessFinished(result.game_over)
    } else if (gameType === 'draughts') {
      setDraughtStatus(gameResultLabel(result.result))
      setDraughtLegalMoves(result.legal_moves)
      setDraughtFinished(result.game_over)
    } else if (gameType === 'connect4') {
      setConnectFourStatus(gameResultLabel(result.result))
      setConnectFourLegalMoves(result.legal_moves)
      setConnectFourFinished(result.game_over)
    } else {
      setTicTacToeStatus(gameResultLabel(result.result))
      setTicTacToeLegalMoves(result.legal_moves)
      setTicTacToeFinished(result.game_over)
    }
    await loadSavedGames()
  }

  const navItems = ['Accueil', 'Conversations', 'Organisation', 'Intelligence', 'Stratégie', 'Jeux', 'Mémoire', 'Voix', 'Diagnostic matériel', 'Enregistreur vocal', 'Récupération', 'Environnement', 'A.T.L.A.S. MUSIC', 'A.T.L.A.S. TRANSLATE', 'A.T.L.A.S. DESKTOP', 'Sentinel & Aegis', 'Cyber', 'World Scout', 'Centre de contrôle', 'Paramètres']
  const voicePlaybackActive = voiceStatus === 'parole' || voiceStatus === 'synthèse'
  const visualState: AtlasVisualState =
    status?.emergency_stop ? 'emergency'
      : privateVoiceMode ? 'privacy'
      : microphoneMuted ? 'muted'
      : recorderStatus === 'recording' ? 'recording'
      : recorderStatus === 'paused' ? 'paused'
      : doubleClapWakeActive || doubleClapWakePending ? 'standby'
      : backendError || voiceStatus === 'erreur' ? 'error'
      : voiceStatus === 'interrompu' ? 'interrupted'
      : voiceStatus === 'écoute' ? 'listening'
      : voiceStatus === 'transcription' ? 'transcribing'
      : voiceStatus === 'connexion' || voiceStatus === 'synthèse' ? 'synthesizing'
      : voiceStatus === 'parole' ? 'speaking'
      : loading || voiceStatus === 'réflexion' ? 'reasoning'
      : 'idle'
  const activeGameProfile = progressForGame(gameTab)
  const activeGameFinished = gameTab === 'chess' ? chessFinished
    : gameTab === 'draughts' ? draughtFinished
    : gameTab === 'connect4' ? connectFourFinished
    : ticTacToeFinished
  const activeGameDuration = gameCreatedAt && gameFinishedAt
    ? Math.max(0, new Date(gameFinishedAt).getTime() - new Date(gameCreatedAt).getTime())
    : 0
  const durationMinutes = Math.floor(activeGameDuration / 60000)
  const durationSeconds = Math.floor((activeGameDuration % 60000) / 1000)
  const outcomeMessages: Record<string, string[]> = {
    white_win: [
      'Belle partie. Votre victoire est méritée.',
      'Bien joué. Cette fois, le tableau vous appartient.',
      'Vous avez trouvé le bon plan. Belle victoire.',
    ],
    draw: [
      'Une partie équilibrée. Nous remettons cela ?',
      'Aucun de nous n’a cédé. Jolie bataille.',
      'On se partage la manche; la revanche est tentante.',
    ],
    abandoned: [
      'Partie terminée. Vous pourrez reprendre quand vous le souhaitez.',
      'Nous gardons cette position pour une prochaine fois.',
    ],
    black_win: [
      'Cette fois, A.T.L.A.S. prend la manche. Une revanche ?',
      'Jolie bataille. J’ai trouvé une ouverture à exploiter.',
      'La partie m’échappe moins que prévu; à vous la revanche.',
    ],
  }
  const outcomeVariants = outcomeMessages[gameOutcome] || outcomeMessages.black_win
  const outcomeSeed = [...(gameCreatedAt || '')].reduce((sum, character) => sum + character.charCodeAt(0), 0)
  const activeGameResultMessage = outcomeVariants[outcomeSeed % outcomeVariants.length]

  const activeTheme = themePreference === 'system'
    ? (systemThemeIsLight ? 'light' : 'dark')
    : themePreference
  const themeToggleLabel = activeTheme === 'dark'
    ? 'Thème sombre actif. Basculer vers le thème clair.'
    : 'Thème clair actif. Basculer vers le thème sombre.'

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const applyTheme = () => {
      setSystemThemeIsLight(media.matches)
      const theme = themePreference === 'system'
        ? (media.matches ? 'light' : 'dark')
        : themePreference
      document.documentElement.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
    }
    applyTheme()
    media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [themePreference])

  function changeThemePreference(preference: ThemePreference) {
    localStorage.setItem('atlas.theme', preference)
    setThemePreference(preference)
  }

  function toggleTheme() {
    changeThemePreference(activeTheme === 'dark' ? 'light' : 'dark')
  }

  if (authLoading || !authStatus?.authenticated) {
    return (
      <main className="auth-shell">
        <button
          type="button"
          className="auth-theme-toggle"
          aria-label={themeToggleLabel}
          title={themeToggleLabel}
          onClick={toggleTheme}
        >
          {activeTheme === 'dark' ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
        </button>
        <section className={`auth-card ${authError ? 'auth-card-error-state' : ''}`} aria-busy={authLoading || authSubmitting}>
          <div className={`auth-presence ${authLoading ? 'is-connecting' : ''}`} aria-hidden="true">
            <div className="auth-presence-rings"><i /><i /><i /></div>
            <div className="auth-presence-core">A</div>
          </div>
          <strong className="auth-brand-name">A.T.L.A.S.</strong>
          <span>A.T.L.A.S. · ACCÈS LOCAL</span>
          {!authLoading && !authStatus ? (
            <>
              <h1>Backend inaccessible</h1>
              <p>Vérifiez que le backend local est démarré puis réessayez.</p>
              <button type="button" className="auth-retry" onClick={() => { void retryAuthSession() }}>
                RÉESSAYER LA CONNEXION
              </button>
            </>
          ) : !authLoading && authStatus && !authStatus.configured ? (
            <>
              <h1>Configuration propriétaire requise</h1>
              <p>Définissez ATLAS_AUTH_PASSWORD_HASH dans backend/.env puis redémarrez le backend. Le mot de passe n’est pas stocké en clair.</p>
              <code>cd backend; python -m app.auth</code>
            </>
          ) : authLoading ? (
            <>
              <h1>Vérification de la session…</h1>
              <p>Connexion sécurisée au backend local.</p>
              <div className="auth-activity" role="status">
                <span className="auth-activity-indicator" aria-hidden="true" />
                Vérification en cours
              </div>
            </>
          ) : (
            <>
              <h1>Connexion propriétaire</h1>
              <form onSubmit={login}>
                <div className="auth-password-field">
                  <input
                    type={showAuthPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={authPassword}
                    onChange={(event) => setAuthPassword(event.target.value)}
                    placeholder="Mot de passe"
                    aria-label="Mot de passe propriétaire"
                    required
                  />
                  <button
                    type="button"
                    className="auth-password-toggle"
                    aria-label={showAuthPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={showAuthPassword}
                    onClick={() => setShowAuthPassword((visible) => !visible)}
                  >
                    {showAuthPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
                <button type="submit" disabled={authSubmitting} aria-busy={authSubmitting}>
                  {authSubmitting ? 'VÉRIFICATION…' : 'SE CONNECTER'}
                </button>
              </form>
            </>
          )}
          {authError && <p className="auth-error" role="alert">{authError}</p>}
        </section>
      </main>
    )
  }

  return (
    <main className={`atlas-shell ${authTransition ? 'auth-entry-active' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      {authTransition && (
        <div className="auth-success-overlay" role="status" aria-live="polite">
          <div className="auth-presence auth-presence-success" aria-hidden="true">
            <div className="auth-presence-rings"><i /><i /><i /></div>
            <div className="auth-presence-core">A</div>
          </div>
          <strong>A.T.L.A.S.</strong>
          <span>Accès propriétaire confirmé</span>
        </div>
      )}
      {sidebarOpen && <button className="backdrop" aria-label="Fermer le menu" title="Fermer le menu" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <IconButton
            className="brand-menu-button"
            label="Masquer la barre latérale"
            icon={<Menu />}
            onClick={toggleSidebar}
          />
          <div className="brand-copy"><strong>ATLAS</strong><span>SYSTÈME PERSONNEL</span></div>
        </div>
        {sidebarOpen && <IconButton className="sidebar-close" label="Fermer le menu" icon={<X />} onClick={() => setSidebarOpen(false)} />}
        <nav>
          {navItems.map((item) => (
            <button
              key={item}
              className={page === item ? 'active' : ''}
              aria-label={moduleLabels[item] || item}
              title={moduleLabels[item] || item}
              onClick={() => {
                if (item === 'Cyber' || item === 'World Scout' || item === 'Sentinel & Aegis') setPage(item)
                else setPage(item)
                if (item === 'A.T.L.A.S. DESKTOP') {
                  void desktopModuleRef.current?.activate()
                }
                setSidebarOpen(false)
              }}
            >
              <span className="nav-icon" aria-hidden="true">{navIcons[item]}</span>
              <span>{moduleLabels[item] || item}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-status">
          <span className={backendError ? 'offline' : ''} />
          <span className="sidebar-status-label">
            {backendError ? 'BACKEND INACCESSIBLE' : 'BACKEND OPÉRATIONNEL'}
          </span>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <IconButton
            className="menu-button"
            label={sidebarCollapsed ? 'Afficher la barre latérale' : 'Ouvrir le menu'}
            icon={<Menu />}
            onClick={toggleSidebar}
          />
          <div className="system-state">
            <span className={`state-dot ${loading || voiceStatus === 'parole' || voiceStatus === 'synthèse' ? 'processing' : ''}`} />
            {voiceStatus === 'écoute' ? 'ÉCOUTE' : voiceStatus === 'transcription' ? 'TRANSCRIPTION' : voiceStatus === 'synthèse' ? 'SYNTHÈSE' : voiceStatus === 'connexion' ? 'CONNEXION VOCALE' : voiceStatus === 'parole' ? 'PAROLE' : voiceStatus === 'interrompu' ? 'INTERRUPTION' : voiceStatus === 'réflexion' || loading ? 'TRAITEMENT' : voiceStatus === 'erreur' ? 'ERREUR VOCALE' : status?.emergency_stop ? 'ARRÊT D’URGENCE' : 'INACTIF'}
          </div>
          {voicePlaybackActive && (
            <button
              type="button"
              className="voice-listening-stop"
              aria-label="Interrompre immédiatement la réponse vocale"
              title="Couper immédiatement la parole"
              onClick={() => stopSpeaking()}
            >
              <VolumeX size={16} aria-hidden="true" />
              <span>STOP AUDIO</span>
            </button>
          )}
          {(voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion') && (
            <button
              type="button"
              className="voice-listening-stop"
              aria-label="Arrêter l’écoute vocale"
              title="Arrêter immédiatement l’écoute vocale"
              onClick={() => stopListening()}
            >
              <Mic size={16} aria-hidden="true" />
              <span>MIC</span>
            </button>
          )}
          <button
            className={`emergency-button ${status?.emergency_stop ? 'is-active' : ''}`}
            data-state={status ? status.emergency_stop ? 'active' : 'normal' : 'checking'}
            onClick={() => {
              if (window.confirm('Activer l’arrêt d’urgence SENTINEL ? La voix et les interactions seront interrompues, puis le verrouillage sera demandé au backend.')) {
                void emergencyInterrupt()
              }
            }}
            disabled={status?.emergency_stop}
            aria-label={status?.emergency_stop
              ? 'SENTINEL: arrêt d’urgence activé'
              : 'Activer l’arrêt d’urgence SENTINEL; interrompre voix et interaction'}
            aria-pressed={Boolean(status?.emergency_stop)}
            title={status?.emergency_stop
              ? 'Arrêt d’urgence SENTINEL activé'
              : 'Arrêt d’urgence SENTINEL — interrompre la voix et l’interaction'}
          >
            {status?.emergency_stop
              ? <ShieldOff size={21} strokeWidth={2} aria-hidden="true" />
              : <ShieldAlert size={21} strokeWidth={2} aria-hidden="true" />}
          </button>
          {(recorderStatus === 'recording' || recorderStatus === 'paused' || recorderStatus === 'saving') && (
            <button
              type="button"
              className={`recorder-global-indicator ${recorderStatus}`}
              onClick={() => setPage('Enregistreur vocal')}
              aria-label={`Enregistreur vocal ${recorderStatus === 'recording' ? 'actif' : recorderStatus === 'paused' ? 'en pause' : 'en cours de sauvegarde'}`}
            >
              <span aria-hidden="true" />
              {recorderStatus === 'recording' ? 'REC' : recorderStatus === 'paused' ? 'REC PAUSE' : 'REC SAVE'}
            </button>
          )}
          {doubleClapWakeActive && (
            <button type="button" className="wake-listening-indicator" onClick={() => setPage('Voix')}>
              DOUBLE-CLAP · MICRO ACTIF
            </button>
          )}
          <IconButton
            className="top-icon-button theme-toggle"
            label={themeToggleLabel}
            icon={activeTheme === 'dark' ? <Moon /> : <Sun />}
            onClick={toggleTheme}
          />
          <IconButton className="top-icon-button" label="Déconnexion" icon={<LogOut />} onClick={() => { void logout() }} />
          <IconButton className="top-icon-button" label="Paramètres" icon={<Settings />} onClick={() => setPage('Paramètres')} />
        </header>

        {backendError && <div className="error-banner">{backendError}</div>}

        <MusicModule ref={musicModuleRef} active={page === 'A.T.L.A.S. MUSIC'} />
        <TranslateModule
          ref={translateModuleRef}
          active={page === 'A.T.L.A.S. TRANSLATE'}
        />
        <DesktopModule ref={desktopModuleRef} active={page === 'A.T.L.A.S. DESKTOP'} />
        <VoiceRecorderModule
          active={page === 'Enregistreur vocal'}
          startRequestId={recorderStartRequestId}
          stopRequestId={recorderStopRequestId}
          controlRequest={recorderControlRequest}
          searchRequest={recorderSearchRequest}
          onStateChange={setRecorderStatus}
          onBeforeRecording={() => {
            stopDoubleClapWake()
            stopBargeInMonitor()
            stopListening()
            stopSpeaking(false)
          }}
        />

        {(page === 'Accueil' || page === 'Conversations') && (
          <div className={`chat-view ${page === 'Accueil' ? 'home-chat-view' : ''}`}>
            {page === 'Conversations' && (
              <aside className="conversation-pane">
                <IconButton className="new-conversation" label="Nouvelle conversation" icon={<SquarePen />} onClick={createConversation} />
                {conversations.map((conversation) => (
                  <div key={conversation.id} className={`conversation-row ${conversationId === conversation.id ? 'active' : ''}`}>
                    <button onClick={() => openConversation(conversation.id)}>{conversation.title}</button>
                    <IconButton className="row-delete destructive-icon-button" label={`Supprimer la conversation ${conversation.title}`} icon={<Trash2 />} onClick={() => {
                      if (window.confirm(`Supprimer définitivement la conversation « ${conversation.title} » ?`)) {
                        void deleteConversation(conversation.id)
                      }
                    }} />
                  </div>
                ))}
                {conversations.length === 0 && <p className="empty-copy">Aucune conversation enregistrée.</p>}
              </aside>
            )}
            <div className="chat-column">
              <div className={`atlas-presence ${messages.length === 0 ? 'welcome' : 'compact'}`}>
                <Suspense fallback={<div className="atlas-hologram fallback idle"><div className="fallback-neural"><i /><i /><i /><i /><i /></div></div>}>
                  <AtlasHologram
                    state={visualState}
                    inputLevel={microphoneLevel}
                    outputLevel={voiceOutputLevel}
                    quality={environment?.recommendedGraphicsQuality ?? 'balanced'}
                    onRendererStatus={reportWebglStatus}
                    onQualityChange={reportRenderQuality}
                  />
                </Suspense>
                {messages.length === 0 && <h1>A.T.L.A.S.</h1>}
              </div>
              {messages.length === 0 && <div className="welcome-spacer" aria-hidden="true" />}
              {messages.length > 0 && (
                <div className="messages" ref={messagesContainerRef} onScroll={handleMessagesScroll}>
                  {messages.map((message) => (
                    <article className={`message ${message.role}`} key={message.id}>
                      <div className="message-label">{message.role === 'assistant' ? 'A.T.L.A.S.' : 'UTILISATEUR'}</div>
                      <p>{formatMessageContent(messageContentForDisplay(message))}</p>
                    </article>
                  ))}
                  {loading && <div className="processing-line">Traitement en cours</div>}
                </div>
              )}
              {messages.length > 0 && !isAtLatestMessage && (
                <IconButton className="jump-to-latest" label="Revenir aux derniers messages" icon={<ArrowDown />} onClick={jumpToLatestMessage} />
              )}
              <form ref={chatFormRef} className="composer" onSubmit={sendMessage}>
                <IconButton className="new-chat-button" label="Nouvelle conversation" icon={<SquarePen />} onClick={createConversation} />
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
                <IconButton
                  type="button"
                  className="attachment-button"
                  label="Joindre une image"
                  title="Joindre une image ou une capture d’écran (JPEG, PNG, WebP; 6 Mio maximum)"
                  icon={<Paperclip />}
                  disabled={loading}
                  onClick={() => imageInputRef.current?.click()}
                />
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
                <IconButton
                  type="button"
                  className="microphone-button"
                  disabled={!voiceEnabled || microphoneMuted || privateVoiceMode}
                  label={
                    loading ? 'Annuler l’interaction'
                      : voicePlaybackActive ? 'Interrompre la réponse vocale'
                      : microphoneMuted || privateVoiceMode ? 'Microphone coupé dans les contrôles de confidentialité'
                      : voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? 'Arrêter l’écoute'
                      : continuousConversation ? 'Activer le microphone'
                      : 'Démarrer une conversation vocale continue'
                  }
                  icon={
                    loading ? <StopSquare />
                      : voicePlaybackActive ? <VolumeX />
                      : voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? <StopSquare />
                      : <Mic />
                  }
                  onClick={
                    loading ? () => { void cancelInteraction() }
                      : voicePlaybackActive ? () => stopSpeaking()
                      : voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? () => stopListening()
                      : continuousConversation ? startListening
                      : () => changeContinuousConversation(true)
                  }
                />
                <IconButton className="send-button" type="submit" label="Envoyer" icon={<Send />} disabled={(!input.trim() && !selectedImage) || loading} />
              </form>
              {selectedImage && (
                <div className="image-attachment-notice">
                  <span>{selectedImage.name} · {(selectedImage.size / 1024).toFixed(0)} Ko</span>
                  <span>
                    L’image sera analysée pour produire une observation textuelle. Le fichier original n’est pas conservé durablement.
                  </span>
                  <IconButton
                    type="button"
                    label="Retirer l’image jointe"
                    icon={<X />}
                    disabled={loading}
                    onClick={() => {
                      setSelectedImage(null)
                      if (imageInputRef.current) imageInputRef.current.value = ''
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {page === 'Organisation' && <PlannerPanel />}

        {page === 'Mémoire' && (
          <div className="page-view">
            <header><span>GRIOT · MÉMOIRE</span><h1>SOUVENIRS PERSISTANTS</h1></header>
            <label className="memory-search-field">
              <Search size={17} aria-hidden="true" />
              <input className="memory-search" value={memorySearch} onChange={(event) => searchMemory(event.target.value)} placeholder="Rechercher dans les souvenirs..." />
            </label>
            <section className="griot-section">
              <h2>Mémoires G.R.I.O.T.</h2>
              <p className="memory-notice">Enregistrement explicite uniquement. Pour le CORE, préfixez la clé par Projet, Expérience, Compétence, Formation ou Certification. Le profil créateur n’est réutilisé localement qu’avec une source HTTPS, sans expiration ni contradiction; les déclarations de portfolio restent distinctes des faits confirmés. Le stockage des informations sensibles est bloqué car aucun chiffrement au repos n’est configuré.</p>
              <form className="griot-form" onSubmit={saveGriotMemory}>
                <input value={griotKey} onChange={(event) => setGriotKey(event.target.value)} placeholder="Sujet ou clé" required />
                <select value={griotCategory} onChange={(event) => setGriotCategory(event.target.value as MemoryCategory)} aria-label="Catégorie mémoire">
                  <option value="working">Travail</option>
                  <option value="long_term">Long terme</option>
                  <option value="procedural">Procédurale</option>
                  <option value="episodic">Épisodique</option>
                  <option value="knowledge">Connaissances</option>
                  <option value="creator_profile">Profil créateur</option>
                </select>
                <select value={griotClassification} onChange={(event) => setGriotClassification(event.target.value as MemoryClassification)} aria-label="Nature de l’information">
                  <option value="unknown">Non vérifiée</option>
                  <option value="fact">Fait</option>
                  <option value="declaration">Déclaration (source non vérifiée)</option>
                  <option value="hypothesis">Hypothèse</option>
                  <option value="opinion">Opinion</option>
                </select>
                <input value={griotSource} onChange={(event) => setGriotSource(event.target.value)} placeholder="Provenance" required />
                <input value={griotReference} onChange={(event) => setGriotReference(event.target.value)} placeholder="Lien de référence (facultatif)" />
                <input type="number" min="0" max="1" step="0.05" value={griotConfidence} onChange={(event) => setGriotConfidence(event.target.value)} placeholder="Confiance 0–1" aria-label="Niveau de confiance (0 à 1)" />
                <input type="datetime-local" value={griotExpiresAt} onChange={(event) => setGriotExpiresAt(event.target.value)} aria-label="Date de révision du fait" />
                <textarea value={griotContent} onChange={(event) => setGriotContent(event.target.value)} placeholder="Information à mémoriser" required />
                <button>{editingGriotId ? 'ENREGISTRER LA CORRECTION' : 'ENREGISTRER'}</button>
                {editingGriotId && <button type="button" className="griot-cancel" onClick={() => { setEditingGriotId(null); setGriotKey(''); setGriotContent(''); setGriotExpiresAt('') }}>ANNULER</button>}
              </form>
              <div className="memory-grid griot-memory-grid">
                {griotMemories.map((item) => (
                  <article key={item.id}>
                    <div className="griot-card-actions">
                      <IconButton label={`Modifier ${item.key}`} icon={<Pencil />} onClick={() => editGriotMemory(item)} />
                      <IconButton className="destructive-icon-button" label={`Supprimer la mémoire ${item.key}`} icon={<Trash2 />} onClick={() => {
                        if (window.confirm(`Supprimer définitivement la mémoire « ${item.key} » ?`)) {
                          void deleteGriotMemory(item.id)
                        }
                      }} />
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
                    {item.is_expired
                      ? <strong className="griot-warning">Information expirée — à vérifier.</strong>
                      : item.expires_at && <small>Révision prévue: {new Date(item.expires_at).toLocaleString()}</small>}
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
                  <article key={item.id}><IconButton className="destructive-icon-button" label={`Supprimer la mémoire ${item.key}`} icon={<Trash2 />} onClick={() => {
                    if (window.confirm(`Supprimer définitivement la mémoire « ${item.key} » ?`)) {
                      void deleteMemory(item.id)
                    }
                  }} /><h2>{item.key}</h2><p>{item.value}</p></article>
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
              {(['chess', 'draughts', 'connect4', 'tic_tac_toe'] as GameType[]).map((type) => {
                const profile = progressForGame(type)
                return (
                  <button
                    key={type}
                    className={gameTab === type ? 'active' : ''}
                    aria-pressed={gameTab === type}
                    onClick={() => { void selectGame(type) }}
                  >
                    <strong>{gameLabels[type]}</strong>
                    <span>{profile?.games_played || 0} parties jouées</span>
                  </button>
                )
              })}
            </div>
            <p className="game-onboarding">Choisissez un jeu et lancez la partie. A.T.L.A.S. commence au niveau débutant et ajuste progressivement son jeu.</p>
            <div className={`game-stage ${activeGameProfile?.animations === false ? 'no-animations' : ''}`}>
              {activeGameFinished && (
                <section className={`game-result-card ${gameOutcome === 'white_win' ? 'victory' : gameOutcome === 'draw' ? 'draw' : 'defeat'}`} aria-live="polite">
                  <div>
                    <span className="game-result-eyebrow">{gameOutcome === 'white_win' ? 'VICTOIRE' : gameOutcome === 'draw' ? 'MATCH NUL' : gameOutcome === 'abandoned' ? 'PARTIE TERMINÉE' : 'FIN DE PARTIE'}</span>
                    <h2>{gameResultLabel(gameOutcome)}</h2>
                    <p>{activeGameResultMessage}</p>
                  </div>
                  <div className="game-result-stats">
                    <span><strong>{gameFinishedAt ? `${durationMinutes}:${String(durationSeconds).padStart(2, '0')}` : '—'}</strong>Durée</span>
                    <span><strong>{activeGameProfile?.games_played ?? 0}</strong>Parties jouées</span>
                    <span><strong>{activeGameProfile?.wins ?? 0} / {activeGameProfile?.draws ?? 0} / {activeGameProfile?.losses ?? 0}</strong>V / N / D</span>
                  </div>
                  <button type="button" onClick={() => void startGame(gameTab)}>REJOUER</button>
                </section>
              )}
              {gameTab === 'chess' && (
                <div className="game-layout">
                <div className="chess-board" data-game-board="chess" aria-label="Plateau d'échecs">
                  {chess.board().map((rank, row) =>
                    rank.map((piece, col) => {
                      const square = `${'abcdefgh'[col]}${8 - row}` as Square
                      const legalTarget = selectedSquare && chessLegalMoves.some((move) => move.startsWith(`${selectedSquare}${square}`))
                      const lastFrom = chessLastMove?.slice(0, 2) === square
                      const lastTo = chessLastMove?.slice(2, 4) === square
                      return <button key={square} data-cell={`${row},${col}`} aria-label={`Case ${square}${piece ? `, ${piece.color === 'w' ? 'blanc' : 'noir'} ${piece.type}` : ''}`} className={`${(row + col) % 2 ? 'dark' : 'light'} ${selectedSquare === square ? 'selected' : ''} ${legalTarget ? 'legal-target' : ''} ${lastFrom || lastTo ? 'last-move' : ''}`} onClick={() => void squareClick(square)}>{piece && <ChessPiece type={piece.type} color={piece.color} />}</button>
                    }),
                  )}
                </div>
                <aside className="game-panel">
                  <h2>Échecs</h2>
                  <p><strong>Tour:</strong> {chess.turn() === 'w' ? 'Vous' : 'A.T.L.A.S.'}</p>
                  <p><strong>État:</strong> {chessStatus || 'Nouvelle partie requise'}</p>
                  <p><strong>Dernier coup:</strong> {chessHistory[chessHistory.length - 1] || '—'}</p>
                  <button onClick={newChessGame}>NOUVELLE PARTIE</button>
                  <button onClick={() => void undoCurrentGame()} disabled={!chessGameId || chessFinished || chessHistory.length === 0}>ANNULER LE TOUR</button>
                  <button onClick={() => { void abandonCurrentGame() }} disabled={!chessGameId || chessFinished}>ABANDONNER</button>
                  <h3>Historique</h3>
                  <div className="move-history">{chessHistory.map((move, index) => <span key={`${move}-${index}`}>{index + 1}. {move}</span>)}</div>
                  {chessFen && <p className="fen">{chessFen}</p>}
                </aside>
                </div>
              )}
              {gameTab === 'draughts' && (
                <div className="game-layout">
                <div className="draught-board" data-game-board="draughts" aria-label="Plateau de dames 10×10">
                  {draughtBoard.flatMap((rank, row) =>
                    rank.map((piece, col) => {
                      const legalTarget = draughtSelected && draughtLegalMoves.some(
                        (move) => move.from[0] === draughtSelected[0]
                          && move.from[1] === draughtSelected[1]
                          && move.to[0] === row
                          && move.to[1] === col,
                      )
                      const lastFrom = draughtLastMove?.from[0] === row && draughtLastMove.from[1] === col
                      const lastTo = draughtLastMove?.to[0] === row && draughtLastMove.to[1] === col
                      return <button key={`${row}-${col}`} data-cell={`${row},${col}`} aria-label={`Case ${String.fromCharCode(97 + col)}${10 - row}${piece !== 0 ? ', occupée' : ''}`} className={`${(row + col) % 2 ? 'dark' : 'light'} ${draughtSelected?.[0] === row && draughtSelected?.[1] === col ? 'selected' : ''} ${legalTarget ? 'legal-target' : ''} ${lastFrom || lastTo ? 'last-move' : ''}`} onClick={() => void draughtSquare(row, col)}>
                        {piece !== 0 && (
                          <span className={`${piece > 0 ? 'white-piece' : 'black-piece'} draught-piece`} data-game-piece>
                            {Math.abs(piece) === 2 && (
                              <svg viewBox="0 0 32 32" aria-hidden="true">
                                <path d="M5 24h22l-2 4H7zM7 22l2-11 7 6 7-6 2 11zM8 7l1.5 2L11 7l1.5 2L14 7l1.5 2L17 7l1.5 2L20 7l1.5 2L23 7l1.5 2L26 7l-2 3H8z" />
                              </svg>
                            )}
                          </span>
                        )}
                      </button>
                    }),
                  )}
                </div>
                <aside className="game-panel">
                  <h2>Dames internationales</h2>
                  <p><strong>Tour:</strong> {draughtTurn === 'white' ? 'Blanc' : 'Noir'}</p>
                  <p><strong>État:</strong> {draughtStatus || 'Nouvelle partie requise'}</p>
                  <p><strong>Dernier coup:</strong> {draughtHistory[draughtHistory.length - 1] || '—'}</p>
                  <button onClick={newDraughtGame}>NOUVELLE PARTIE</button>
                  <button onClick={() => void undoCurrentGame()} disabled={!draughtGameId || draughtFinished || draughtHistory.length === 0}>ANNULER LE TOUR</button>
                  <button onClick={() => { void abandonCurrentGame() }} disabled={!draughtGameId || draughtFinished}>ABANDONNER</button>
                  <h3>Historique</h3>
                  <div className="move-history">{draughtHistory.map((move, index) => <span key={`${move}-${index}`}>{index + 1}. {move}</span>)}</div>
                  <p>Dames internationales · prise obligatoire maximale · rois volants.</p>
                </aside>
                </div>
              )}
              {gameTab === 'connect4' && (
                <div className="game-layout">
                  <div className="connect-four-column">
                    <div className="connect-columns" aria-label="Choisir une colonne">
                      {Array.from({ length: 7 }, (_, column) => (
                        <button
                          key={column}
                          type="button"
                          aria-label={`Jouer dans la colonne ${column + 1}`}
                          disabled={!connectFourGameId || connectFourFinished || !connectFourLegalMoves.includes(column)}
                          onClick={() => void playConnectFourColumn(column)}
                        >
                          <ArrowDown size={18} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                    <div className="connect-four-board" data-game-board="connect4" role="grid" aria-label="Plateau de Puissance 4">
                      {connectFourBoard.map((row, rowIndex) => (
                        <div key={rowIndex} role="row" className="connect-board-row">
                          {row.map((piece, column) => (
                            <div
                              key={`${rowIndex}-${column}`}
                              data-cell={`${rowIndex},${column}`}
                              role="gridcell"
                              aria-label={`Ligne ${rowIndex + 1}, colonne ${column + 1}${piece ? ', occupée' : ''}`}
                              className={`connect-cell ${piece === 1 ? 'player-disc' : piece === -1 ? 'atlas-disc' : ''} ${connectFourLastMove?.row === rowIndex && connectFourLastMove.column === column ? 'last-move' : ''}`}
                            >
                              <span data-game-piece={piece !== 0 ? '' : undefined} />
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                  <aside className="game-panel">
                    <h2>Puissance 4</h2>
                    <p><strong>Tour:</strong> {connectFourTurn === 'white' ? 'Vous' : 'A.T.L.A.S.'}</p>
                    <p><strong>État:</strong> {connectFourStatus || 'Nouvelle partie requise'}</p>
                    <p><strong>Dernier coup:</strong> {connectFourLastMove ? `Colonne ${connectFourLastMove.column + 1}` : '—'}</p>
                    <button onClick={() => void startGame('connect4')}>NOUVELLE PARTIE</button>
                    <button onClick={() => void undoCurrentGame()} disabled={!connectFourGameId || connectFourFinished || connectFourHistory.length === 0}>ANNULER LE TOUR</button>
                    <button onClick={() => { void abandonCurrentGame() }} disabled={!connectFourGameId || connectFourFinished}>ABANDONNER</button>
                    <h3>Historique</h3>
                    <div className="move-history">{connectFourHistory.map((column, index) => <span key={`${column}-${index}`}>{index + 1}. C{column + 1}</span>)}</div>
                  </aside>
                </div>
              )}
              {gameTab === 'tic_tac_toe' && (
                <div className="game-layout">
                  <div className="tic-tac-toe-board" data-game-board="tic_tac_toe" role="group" aria-label="Plateau de morpion">
                    {ticTacToeBoard.flatMap((row, rowIndex) => row.map((piece, column) => {
                      const legal = ticTacToeLegalMoves.some((move) => move.row === rowIndex && move.column === column)
                      return (
                        <button
                          key={`${rowIndex}-${column}`}
                          data-cell={`${rowIndex},${column}`}
                          type="button"
                          aria-label={`Case ${rowIndex + 1}, ${column + 1}${piece ? `, occupée, ${piece === 1 ? 'X' : 'O'}` : ''}`}
                          disabled={!ticTacToeGameId || ticTacToeFinished || !legal}
                          className={`${piece === 1 ? 'player-mark' : piece === -1 ? 'atlas-mark' : ''} ${ticTacToeLastMove?.row === rowIndex && ticTacToeLastMove.column === column ? 'last-move' : ''}`}
                          onClick={() => void playTicTacToeCell(rowIndex, column)}
                        >
                          {piece !== 0 && (
                            <span className="tic-mark" data-game-piece aria-hidden="true">
                              {piece === 1 ? (
                                <svg viewBox="0 0 100 100" focusable="false">
                                  <path d="M27 27 73 73M73 27 27 73" />
                                </svg>
                              ) : (
                                <svg viewBox="0 0 100 100" focusable="false">
                                  <circle cx="50" cy="50" r="29" />
                                </svg>
                              )}
                            </span>
                          )}
                        </button>
                      )
                    }))}
                  </div>
                  <aside className="game-panel">
                    <h2>Morpion</h2>
                    <p><strong>Tour:</strong> {ticTacToeTurn === 'white' ? 'Vous · X' : 'A.T.L.A.S. · O'}</p>
                    <p><strong>État:</strong> {ticTacToeStatus || 'Nouvelle partie requise'}</p>
                    <p><strong>Dernier coup:</strong> {ticTacToeLastMove ? `${ticTacToeLastMove.row + 1}, ${ticTacToeLastMove.column + 1}` : '—'}</p>
                    <button onClick={() => void startGame('tic_tac_toe')}>NOUVELLE PARTIE</button>
                    <button onClick={() => void undoCurrentGame()} disabled={!ticTacToeGameId || ticTacToeFinished || ticTacToeHistory.length === 0}>ANNULER LE TOUR</button>
                    <button onClick={() => { void abandonCurrentGame() }} disabled={!ticTacToeGameId || ticTacToeFinished}>ABANDONNER</button>
                    <h3>Historique</h3>
                    <div className="move-history">{ticTacToeHistory.map((cell, index) => <span key={`${cell}-${index}`}>{index + 1}. {String.fromCharCode(65 + (cell % 3))}{Math.floor(cell / 3) + 1}</span>)}</div>
                  </aside>
                </div>
              )}
              <section className="game-chat">
                <h2>Conversation avec A.T.L.A.S.</h2>
                <div className="game-chat-messages" aria-live="polite">
                  {gameMessages.map((message, index) => (
                    <div className={`game-chat-message ${message.role}`} key={`${message.role}-${index}`}>
                      <strong>{message.role === 'user' ? 'VOUS' : message.role === 'atlas' ? 'A.T.L.A.S.' : 'SYSTÈME'}</strong>
                      <span>{message.content}</span>
                    </div>
                  ))}
                  {gameMessages.length === 0 && <p className="empty-copy">Lance une partie pour discuter de la position avec A.T.L.A.S.</p>}
                </div>
                <form className="game-chat-input" onSubmit={(event) => { event.preventDefault(); void sendGameMessage() }}>
                  <input value={gameDraft} onChange={(event) => setGameDraft(event.target.value)} placeholder="Parlez de la partie…" />
                  <IconButton type="submit" label="Envoyer le message" icon={<Send />} disabled={!(gameTab === 'chess' ? chessGameId : gameTab === 'draughts' ? draughtGameId : gameTab === 'connect4' ? connectFourGameId : ticTacToeGameId) || !gameDraft.trim()} />
                </form>
              </section>
            </div>
            <details className="game-preferences">
              <summary>Options et progression de {gameLabels[gameTab]}</summary>
              <div className="game-preference-mode">
                <label>
                  <input
                    type="checkbox"
                    checked={activeGameProfile?.animations ?? true}
                    onChange={(event) => void updateGamePreference(gameTab, { animations: event.target.checked })}
                  />
                  Animations
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={activeGameProfile?.commentary ?? true}
                    onChange={(event) => void updateGamePreference(gameTab, { commentary: event.target.checked })}
                  />
                  Commentaires contextuels
                </label>
                <button type="button" onClick={() => void resetGameProgress(gameTab)}>Réinitialiser la progression</button>
              </div>
              <div className="game-statistics">
                <span><strong>{activeGameProfile?.level_name || 'Débutant'}</strong>Niveau A.T.L.A.S.</span>
                <span><strong>{activeGameProfile?.rating ?? 800}</strong>Indice estimé</span>
                <span><strong>{activeGameProfile?.wins ?? 0} / {activeGameProfile?.draws ?? 0} / {activeGameProfile?.losses ?? 0}</strong>Victoires / nulles / défaites</span>
                <span><strong>{Math.round((activeGameProfile?.avg_decision_quality ?? 0.5) * 100)} %</strong>Qualité des décisions</span>
                <span><strong>{activeGameProfile?.tactical_errors ?? 0}</strong>Erreurs tactiques repérées</span>
                <span><strong>{activeGameProfile?.missed_opportunities ?? 0}</strong>Occasions manquées</span>
              </div>
              <p>Progression indépendante pour chaque jeu. Le moteur valide les coups et les résultats; les commentaires n’influencent jamais les règles.</p>
            </details>
            <details className="saved-games">
              <summary>Historique des parties</summary>
              {savedGames.length === 0
                ? <p>Aucune partie enregistrée.</p>
                : savedGames.map((game) => (
                  <button key={game.id} onClick={() => { void resumeSavedGame(game.id) }}>
                    {(game.game_type === 'draughts_10x10' ? gameLabels.draughts
                      : game.game_type === 'connect4' ? gameLabels.connect4
                      : game.game_type === 'tic_tac_toe' ? gameLabels.tic_tac_toe
                      : gameLabels.chess)}
                    {' · '}{gameResultLabel(game.result)} · Niveau {game.difficulty} · {new Date(game.created_at).toLocaleDateString()}
                  </button>
                ))}
            </details>
          </div>
        )}

        {page === 'Intelligence' && (
          <div className="page-view">
            <header><span>INTELLIGENCE</span><h1>FOURNISSEURS IA</h1></header>
            {authStatus?.role === 'owner' && (
              <IconButton label="Recharger la configuration des fournisseurs" icon={<RefreshCw />} onClick={() => { void reloadProviderSettings() }} />
            )}
            {authStatus?.role === 'owner' ? (
              <div className="provider-grid">
                {providers.map((item) => (
                  <article key={item.provider}>
                    <div><h2>{item.provider.toUpperCase()}</h2><span className={`provider-status ${item.status}`}>{item.status === 'connected' ? 'CONNECTÉ' : item.status === 'tested' ? 'TEST RÉUSSI' : item.status === 'observed' ? 'RÉPONSE OBSERVÉE' : item.status === 'not_tested' ? 'NON TESTÉ' : item.status === 'configuration_required' ? 'CONFIGURATION REQUISE' : item.status === 'disabled' ? 'DÉSACTIVÉ' : item.status === 'rate_limited' ? 'QUOTA / DÉBIT' : 'ERREUR'}</span></div>
                    <p>{item.detail}</p>
                    {item.status !== 'connected' && item.status !== 'disabled' && <button onClick={() => setPage('Paramètres')}>CONFIGURER</button>}
                    {item.enabled && item.configured && (
                      <button onClick={() => { void testAIProvider(item.provider) }}>TESTER CE FOURNISSEUR</button>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className="memory-notice">Les détails techniques sont réservés à l’administration.</p>
            )}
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
                    <option value="local" disabled={!voiceServiceStatus?.stt.local.configured}>Local — Whisper.cpp</option>
                    <option value="hybrid" disabled>Hybride — STT local requis</option>
                  </select>
                </label>
                <label>Reconnaissance (STT)
                  <select value={sttProvider} onChange={(event) => changeSttProvider(event.target.value as 'browser' | 'google' | 'deepgram' | 'local')}>
                    <option value="browser">Moteur navigateur</option>
                    <option value="google">Google Cloud Speech-to-Text</option>
                    <option value="deepgram">Deepgram (transcription après capture)</option>
                    <option value="local" disabled={!voiceServiceStatus?.stt.local.configured}>STT local — Whisper.cpp</option>
                  </select>
                </label>
                <label><input type="checkbox" checked={remoteSttConsentProvider === sttProvider} disabled={sttProvider === 'local'} onChange={(event) => changeRemoteSttConsent(event.target.checked)} /> J’autorise l’envoi de l’audio au moteur STT sélectionné</label>
                <p>Le moteur navigateur peut traiter l’audio à distance. La capture vocale de conversation reste bloquée sans autorisation; l’enregistreur est séparé.</p>
                <p>Whisper local : {voiceProviderTests.local_stt?.status || voiceServiceStatus?.stt.local.state || 'non vérifié'}</p>
                <button disabled={!voiceServiceStatus?.stt.local.configured} onClick={() => { void testVoiceProvider('local_stt') }}>TESTER WHISPER LOCAL</button>
                {voiceProviderTests.local_stt && <p>{voiceProviderTests.local_stt.detail}</p>}
                <p>Google Cloud : {voiceProviderTests.google?.status || voiceServiceStatus?.stt.google.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('google') }}>TESTER LA CONNEXION GOOGLE</button>
                {voiceProviderTests.google && <p>{voiceProviderTests.google.detail}</p>}
                <p>Deepgram : {voiceProviderTests.deepgram?.status || voiceServiceStatus?.stt.deepgram.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('deepgram') }}>TESTER LA CONNEXION DEEPGRAM</button>
                {voiceProviderTests.deepgram && <p>{voiceProviderTests.deepgram.detail}</p>}
              </article>
              <article>
                <h2>Synthèse (TTS)</h2>
                <label>Fournisseur
                  <select value={ttsProvider} onChange={(event) => changeTtsProvider(event.target.value as 'browser' | 'elevenlabs' | 'google' | 'cartesia' | 'local')}>
                    <option value="browser">Voix du navigateur</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="google">Google Cloud Text-to-Speech</option>
                    <option value="cartesia">Cartesia</option>
                    <option value="local">Piper local (sans cloud)</option>
                  </select>
                </label>
                <p>ElevenLabs : {voiceProviderTests.elevenlabs?.status || voiceServiceStatus?.tts.elevenlabs.state || 'non vérifié'}</p>
                <p>Google TTS : {voiceProviderTests.google_tts?.status || voiceServiceStatus?.tts.google.state || 'non vérifié'}</p>
                <p>Cartesia : {voiceProviderTests.cartesia?.status || voiceServiceStatus?.tts.cartesia.state || 'non vérifié'}</p>
                <p>Piper local : {voiceProviderTests.local?.status || voiceServiceStatus?.tts.local.state || 'non vérifié'}</p>
                <p>Profil {voiceLanguage}: {ttsProvider === 'local' ? 'modèle Piper local' : ttsProvider !== 'browser' && voiceServiceStatus?.tts[ttsProvider].voices[voiceLanguage] ? 'voix configurée côté serveur' : ttsProvider === 'browser' ? 'voix système/navigateur' : 'identifiant de voix à configurer pour ce fournisseur'}</p>
                <button onClick={() => { void testVoiceProvider('elevenlabs') }}>TESTER LA CONNEXION ELEVENLABS</button>
                {voiceProviderTests.elevenlabs && <p>{voiceProviderTests.elevenlabs.detail}</p>}
                <button onClick={() => { void testVoiceProvider('google_tts') }}>TESTER GOOGLE TTS</button>
                {voiceProviderTests.google_tts && <p>{voiceProviderTests.google_tts.detail}</p>}
                <button onClick={() => { void testVoiceProvider('cartesia') }}>TESTER CARTESIA</button>
                {voiceProviderTests.cartesia && <p>{voiceProviderTests.cartesia.detail}</p>}
                <button onClick={() => { void testVoiceProvider('local') }}>TESTER PIPER LOCAL</button>
                {voiceProviderTests.local && <p>{voiceProviderTests.local.detail}</p>}
                <button onClick={() => speakText(voiceLanguage === 'fr-FR' ? 'Bonjour. Ceci est un test vocal réel de F.R.I.D.A.Y.' : 'Hello. This is a real F.R.I.D.A.Y. voice test.')}>
                  TESTER LA SYNTHÈSE RÉELLE
                </button>
              </article>
            </section>
            <section className="voice-grid">
              <article className="voice-status-card">
                <h2>État vocal</h2>
                <strong className={`voice-state ${voiceStatus === 'erreur' ? 'error' : voiceStatus === 'interrompu' ? 'interrupted' : ''}`}>{voiceStatus.toUpperCase()}</strong>
                <p>{voiceError || 'Le microphone de conversation ne démarre qu’à votre demande. L’enregistreur est séparé et persiste uniquement après un consentement explicite.'}</p>
                <p>Microphone: {microphoneMuted ? 'coupé' : 'état contrôlé dans Diagnostic matériel; capture uniquement sur demande'} · Mode privé: {privateVoiceMode ? 'actif' : 'inactif'}</p>
                <button type="button" onClick={() => setPage('Diagnostic matériel')}>OUVRIR LE DIAGNOSTIC MATÉRIEL</button>
                {voiceServiceStatus?.wake_word && <p>Activation « A.T.L.A.S. » : {voiceServiceStatus.wake_word.state}. {voiceServiceStatus.wake_word.detail}</p>}
                <section className="double-clap-panel">
                  <h3>Réveil local par double-clap</h3>
                  <label>
                    <input
                      type="checkbox"
                      checked={doubleClapWakeActive || doubleClapWakePending}
                      disabled={
                        !voiceEnabled
                        || microphoneMuted
                        || privateVoiceMode
                        || recorderStatus === 'recording'
                        || recorderStatus === 'paused'
                      }
                      onChange={(event) => { void toggleDoubleClapWake(event.target.checked) }}
                    />
                    Activer l’écoute locale double-clap
                  </label>
                  <label>Seuil de détection
                    <input
                      type="range"
                      min="0.08"
                      max="0.8"
                      step="0.02"
                      value={doubleClapThreshold}
                      onChange={(event) => {
                        const threshold = Number(event.target.value)
                        setDoubleClapThreshold(threshold)
                        localStorage.setItem('atlas.voice.doubleClapThreshold', String(threshold))
                      }}
                    />
                  </label>
                  <p>
                    {doubleClapWakePending
                      ? 'Attente de l’autorisation du navigateur; désactivez la case pour annuler cette demande.'
                      : doubleClapWakeActive
                      ? 'Le microphone reste ouvert, le signal est traité localement et aucun audio n’est enregistré ou envoyé. Masquer l’application arrête cette veille.'
                      : 'Cette fonction n’écoute qu’après activation explicite. Aucun mot de réveil local n’est disponible; le microphone ne s’active pas au démarrage.'}
                  </p>
                  <p>La détection n’a pas encore été validée sur un microphone physique; adaptez le seuil à votre environnement.</p>
                </section>
                <section className="barge-in-panel">
                  <h3>Interruption naturelle pendant la synthèse</h3>
                  <label>
                    <input
                      type="checkbox"
                      checked={bargeInEnabled}
                      onChange={(event) => changeBargeInEnabled(event.target.checked)}
                    />
                    Autoriser la détection locale de prise de parole
                  </label>
                  <label>Seuil de détection
                    <input
                      type="range"
                      min="0.01"
                      max="0.15"
                      step="0.005"
                      value={bargeInSensitivity}
                      onChange={(event) => {
                        const sensitivity = Number(event.target.value)
                        setBargeInSensitivity(sensitivity)
                        localStorage.setItem('atlas.voice.bargeInSensitivity', String(sensitivity))
                      }}
                    />
                  </label>
                  <p>
                    {bargeInActive
                      ? 'Microphone actif pendant la synthèse; analyse acoustique locale, sans sauvegarde ni transmission.'
                      : bargeInEnabled
                        ? 'Option activée; le microphone ne s’ouvre que pendant la réponse vocale en conversation continue.'
                        : 'Option désactivée; aucune détection d’interruption ni ouverture dédiée du microphone.'}
                  </p>
                  <p>Microphone distinct du STT et de l’enregistreur; non testée sur matériel physique et susceptible de faux positifs ou d’échos.</p>
                </section>
                <div className="voice-privacy-controls">
                  <button type="button" onClick={toggleMicrophoneMute}>
                    {microphoneMuted ? 'RÉACTIVER LE MICROPHONE' : 'COUPER LE MICROPHONE'}
                  </button>
                  <button type="button" onClick={togglePrivateVoiceMode}>
                    {privateVoiceMode ? 'QUITTER LE MODE PRIVÉ' : 'ACTIVER LE MODE PRIVÉ'}
                  </button>
                </div>
                <div className="voice-actions">
                  <IconButton label={voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? 'Arrêter l’écoute' : 'Activer le microphone'} icon={voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? <StopSquare /> : <Mic />} disabled={!voiceEnabled || microphoneMuted || privateVoiceMode} onClick={voiceStatus === 'écoute' || voiceStatus === 'transcription' || voiceStatus === 'connexion' ? () => stopListening() : startListening} />
                  <IconButton label="Couper la voix" icon={<VolumeX />} onClick={() => stopSpeaking()} />
                  <IconButton label="Répéter la dernière réponse" icon={<AudioLines />} onClick={repeatLastResponse} />
                </div>
              </article>
              <article>
                <h2>Reconnaissance vocale</h2>
                <p><strong>STT sélectionné:</strong> {sttProvider === 'google' ? 'Google Cloud Speech-to-Text' : sttProvider === 'deepgram' ? 'Deepgram (transcription après capture)' : sttProvider === 'local' ? voiceServiceStatus?.stt.local.configured ? 'Whisper.cpp local' : 'Whisper local indisponible' : (window.SpeechRecognition || window.webkitSpeechRecognition) ? 'Service navigateur disponible' : 'SERVICE VOCAL NON CONFIGURÉ'}</p>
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
                <p><strong>TTS sélectionné:</strong> {ttsProvider === 'elevenlabs' ? 'ElevenLabs' : ttsProvider === 'google' ? 'Google Cloud Text-to-Speech' : ttsProvider === 'cartesia' ? 'Cartesia' : ttsProvider === 'local' ? 'Piper local (sans cloud)' : 'Voix navigateur'}</p>
                <label><input type="checkbox" checked={voiceMode} disabled={!voiceEnabled} onChange={(event) => changeAutoSpeak(event.target.checked)} /> Lire automatiquement les réponses</label>
                <label><input type="checkbox" checked={continuousConversation} disabled={!voiceEnabled || microphoneMuted || privateVoiceMode} onChange={(event) => changeContinuousConversation(event.target.checked)} /> Conversation vocale continue (envoi après une pause, puis réécoute)</label>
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
        {page === 'Diagnostic matériel' && (
          <AudioHardwareDiagnostic
            language={voiceLanguage}
            sttState={voiceServiceStatus?.stt[sttProvider === 'google' || sttProvider === 'deepgram' ? sttProvider : 'local'].state || (sttProvider === 'browser' ? voiceServiceStatus?.stt.browser.state || 'browser_dependent' : 'indisponible')}
            ttsState={voiceServiceStatus?.tts[ttsProvider === 'elevenlabs' || ttsProvider === 'google' || ttsProvider === 'cartesia' || ttsProvider === 'local' ? ttsProvider : 'browser'].state || 'non vérifié'}
          />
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
              <div><h2>Journal des incidents et récupérations</h2><IconButton label="Actualiser le journal" icon={<RefreshCw />} onClick={() => { void loadRecoveryEvents().catch((error) => setRecoveryNotice(`Journal RECOVERY inaccessible: ${(error as Error).message}`)) }} /></div>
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
              <article className="theme-setting">
                <h2>Apparence</h2>
                <label htmlFor="theme-preference">Thème de l’application</label>
                <select
                  id="theme-preference"
                  value={themePreference}
                  onChange={(event) => changeThemePreference(event.target.value as ThemePreference)}
                >
                  <option value="dark">Sombre</option>
                  <option value="light">Clair</option>
                  <option value="system">Automatique (préférence système)</option>
                </select>
                <p>Le thème s’applique immédiatement à tous les modules et suit les changements système en mode automatique.</p>
              </article>
              {authStatus?.role === 'owner' && (
                <article><h2>Fournisseur actif</h2><select value={provider} onChange={(event) => setProvider(event.target.value)}>
                  <option value="">Aucun fournisseur sélectionné</option>
                  {Object.entries(status?.providers || {}).filter(([, configured]) => configured).map(([name]) => <option key={name} value={name}>{name}</option>)}
                </select><p>La sélection est actuelle pour la session. Les clés restent côté backend.</p></article>
              )}
              <article><h2>Langue vocale</h2><select value={voiceLanguage} onChange={(event) => changeVoiceLanguage(event.target.value as 'fr-FR' | 'en-GB')}>
                <option value="fr-FR">Français (fr-FR)</option>
                <option value="en-GB">Anglais britannique (en-GB)</option>
              </select><p>La langue sélectionnée pilote à la fois la reconnaissance et la synthèse.</p></article>
              <article><h2>Modules</h2><p>A.T.L.A.S. / CORE: {status?.core}</p><p>GRIOT / MÉMOIRE: {status?.memory}</p><p>E.D.I.T.H. / CONTRÔLES SENTINEL LIMITÉS: {status?.sentinel}</p></article>
              <article>
                <h2>E.D.I.T.H. · CONTRÔLES ACTUELS LIMITÉS</h2>
                <p>Le contrôle SENTINEL bloque certains motifs de demande et journalise des actions; il ne constitue pas un système complet de permissions ou de cybersécurité.</p>
                <button
                  className="danger-button sentinel-toggle-button"
                  onClick={() => { void toggleEmergencyStop() }}
                  aria-pressed={Boolean(status?.emergency_stop)}
                  aria-label={status?.emergency_stop ? 'Désactiver l’arrêt d’urgence SENTINEL' : 'Activer l’arrêt d’urgence SENTINEL'}
                >
                  {status?.emergency_stop ? <ShieldOff size={17} aria-hidden="true" /> : <ShieldAlert size={17} aria-hidden="true" />}
                  {status?.emergency_stop ? 'DÉSACTIVER SENTINEL' : 'ARRÊT D’URGENCE SENTINEL'}
                </button>
              </article>
              <article><h2>Sessions propriétaire</h2><p>Révoque toutes les sessions actives immédiatement, y compris celle-ci.</p><button className="danger-button" onClick={() => { void revokeAllSessions() }}>RÉVOQUER TOUTES LES SESSIONS</button></article>
            </section>
            {authStatus?.role === 'owner' && (
              <details className="legacy-memory admin-diagnostics">
                <summary>Diagnostics techniques — espace administrateur</summary>
                <p className="memory-notice">
                  Informations d’exécution réservées au propriétaire : rôles sollicités, états, erreurs, durées et coûts disponibles. Les analyses détaillées et chaînes de pensée ne sont pas exposées.
                </p>
                <IconButton label="Actualiser les diagnostics" icon={<RefreshCw />} onClick={() => { void loadCouncilDiagnostics() }} />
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
                    <h2>Métadonnées des réponses — conversation ouverte</h2>
                    {messages
                      .filter((message) => message.role === 'assistant' && message.provider !== 'atlas' && message.provider !== 'system')
                      .map((message) => (
                        <p key={message.id}>
                          Réponse {message.id} · {message.provider} · {message.model || 'modèle non communiqué'} · {message.mode}
                        </p>
                      ))}
                    {!messages.some((message) => message.role === 'assistant' && message.provider !== 'atlas' && message.provider !== 'system') && (
                      <p className="empty-copy">Aucune métadonnée fournisseur/modèle disponible dans cette conversation.</p>
                    )}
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
                <label><input type="checkbox" checked={continuousConversation} disabled={!voiceEnabled || microphoneMuted || privateVoiceMode} onChange={(event) => changeContinuousConversation(event.target.checked)} /> Conversation vocale continue (envoi après une pause, puis réécoute)</label>
                <label><input type="checkbox" checked={transcriptRetention} onChange={(event) => changeTranscriptRetention(event.target.checked)} /> Conserver les transcriptions vocales dans la conversation</label>
                <label><input type="checkbox" checked={autoVoiceFallback} disabled /> Basculement automatique entre moteurs désactivé</label>
                <p>Le micro de conversation démarre après votre activation, envoie la phrase à la fin de la parole et peut se réactiver après la réponse. L’écoute s’arrête si vous quittez le chat ou masquez l’application. L’audio n’est pas conservé par le STT; l’enregistreur local est distinct et affiche un indicateur REC visible.</p>
              </article>
              <article>
                <h2>Mode et langue</h2>
                <label>Mode vocal
                  <select value={voiceRouteMode} onChange={(event) => changeVoiceRouteMode(event.target.value as VoiceRouteMode)}>
                    <option value="browser">Compatibilité navigateur</option>
                    <option value="cloud">Cloud</option>
                    <option value="local" disabled={!voiceServiceStatus?.stt.local.configured}>Local — Whisper.cpp</option>
                    <option value="hybrid" disabled>Hybride — STT local requis</option>
                  </select>
                </label>
                <label>Langue par défaut
                  <select value={voiceLanguage} onChange={(event) => changeVoiceLanguage(event.target.value as 'fr-FR' | 'en-GB')}>
                    <option value="fr-FR">Français (fr-FR)</option>
                    <option value="en-GB">Anglais britannique (en-GB)</option>
                  </select>
                </label>
                <label>Reconnaissance STT
                  <select value={sttProvider} onChange={(event) => changeSttProvider(event.target.value as 'browser' | 'google' | 'deepgram' | 'local')}>
                    <option value="browser">Moteur navigateur</option>
                    <option value="google">Google Cloud Speech-to-Text</option>
                    <option value="deepgram">Deepgram (transcription après capture)</option>
                    <option value="local" disabled={!voiceServiceStatus?.stt.local.configured}>STT local — Whisper.cpp</option>
                  </select>
                </label>
                <label><input type="checkbox" checked={remoteSttConsentProvider === sttProvider} disabled={sttProvider === 'local'} onChange={(event) => changeRemoteSttConsent(event.target.checked)} /> J’autorise l’envoi de l’audio au moteur STT sélectionné</label>
                <p>Le moteur navigateur peut traiter l’audio à distance. La capture vocale de conversation reste bloquée sans autorisation; l’enregistreur est séparé.</p>
                <p>Whisper local : {voiceProviderTests.local_stt?.status || voiceServiceStatus?.stt.local.state || 'non vérifié'}</p>
                <button disabled={!voiceServiceStatus?.stt.local.configured} onClick={() => { void testVoiceProvider('local_stt') }}>TESTER WHISPER LOCAL</button>
                {voiceProviderTests.local_stt && <p>{voiceProviderTests.local_stt.detail}</p>}
                <label>Synthèse TTS
                  <select value={ttsProvider} onChange={(event) => changeTtsProvider(event.target.value as 'browser' | 'elevenlabs' | 'google' | 'cartesia' | 'local')}>
                    <option value="browser">Voix navigateur</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="google">Google Cloud Text-to-Speech</option>
                    <option value="cartesia">Cartesia</option>
                    <option value="local">Piper local (sans cloud)</option>
                  </select>
                </label>
                <label>Volume <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => changeVoiceVolume(Number(event.target.value))} /></label>
                <label>Vitesse <input type="range" min="0.7" max="1.2" step="0.1" value={rate} onChange={(event) => changeVoiceRate(Number(event.target.value))} /></label>
              </article>
              <article>
                <h2>Tests réels des fournisseurs</h2>
                <p>Google Cloud : {voiceProviderTests.google?.status || voiceServiceStatus?.stt.google.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('google') }}>TESTER GOOGLE STT</button>
                <p>Deepgram : {voiceProviderTests.deepgram?.status || voiceServiceStatus?.stt.deepgram.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('deepgram') }}>TESTER DEEPGRAM STT</button>
                <p>ElevenLabs : {voiceProviderTests.elevenlabs?.status || voiceServiceStatus?.tts.elevenlabs.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('elevenlabs') }}>TESTER ELEVENLABS</button>
                <p>Google TTS : {voiceProviderTests.google_tts?.status || voiceServiceStatus?.tts.google.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('google_tts') }}>TESTER GOOGLE TTS</button>
                <p>Cartesia : {voiceProviderTests.cartesia?.status || voiceServiceStatus?.tts.cartesia.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('cartesia') }}>TESTER CARTESIA</button>
                <p>Piper local : {voiceProviderTests.local?.status || voiceServiceStatus?.tts.local.state || 'non vérifié'}</p>
                <button onClick={() => { void testVoiceProvider('local') }}>TESTER PIPER LOCAL</button>
                {Object.values(voiceProviderTests).map((test) => <p key={test.provider}>{test.detail}</p>)}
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
              <article><h2>Intelligence</h2><strong>{provider ? 'A.T.L.A.S. CONFIGURÉ' : 'CONFIGURATION REQUISE'}</strong></article>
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
