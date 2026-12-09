import { useCallback, useEffect, useRef, useState } from 'react'

type AudioDevice = {
  deviceId: string
  groupId: string
  label: string
}

type VoiceLanguage = 'fr-FR' | 'en-GB'
type DetailedTrackSettings = MediaTrackSettings & { volume?: number }

type MicrophoneDiagnostics = {
  label: string
  deviceId: string
  groupId: string
  readyState: MediaStreamTrackState
  enabled: boolean
  muted: boolean
  settings: DetailedTrackSettings
  contextState: AudioContextState
  contextSampleRate: number
  analyserFrames: number
  rms: number
  peak: number
  signalDetected: boolean
}

type GeneratedWav = {
  url: string
  bytes: number
  sampleRate: number
  channels: number
  duration: number
}

type BackendAvailability = 'not_checked' | 'checking' | 'available' | 'unavailable'
type PermissionState = 'checking' | 'granted' | 'prompt' | 'denied' | 'unsupported' | 'error'
type TestState = 'idle' | 'running' | 'passed' | 'failed'
type OutputSelectionDevices = MediaDevices & {
  selectAudioOutput?: (options?: { deviceId?: string }) => Promise<MediaDeviceInfo>
}

interface AudioHardwareDiagnosticProps {
  language: VoiceLanguage
  sttState: string
  ttsState: string
}

const API = 'http://127.0.0.1:8000'
const CAPTURE_DURATION_MS = 4000

function errorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Accès refusé par le navigateur. Autorisez le microphone pour 127.0.0.1 dans les paramètres du site, puis réessayez.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Aucun microphone utilisable n’est disponible. Vérifiez le branchement et le pilote.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Le microphone est occupé ou son pilote ne peut pas démarrer. Fermez les autres applications audio et réessayez.'
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Le microphone sélectionné n’est plus disponible. Choisissez un périphérique actif.'
  }
  if (error instanceof Error) return error.message
  return 'Erreur audio inconnue.'
}

export default function AudioHardwareDiagnostic({
  language,
  sttState,
  ttsState,
}: AudioHardwareDiagnosticProps) {
  const [secureContext] = useState(() => window.isSecureContext)
  const [microphonePermission, setMicrophonePermission] = useState<PermissionState>('unsupported')
  const [inputDevices, setInputDevices] = useState<AudioDevice[]>([])
  const [outputDevices, setOutputDevices] = useState<AudioDevice[]>([])
  const [selectedInputId, setSelectedInputId] = useState('')
  const [selectedOutputId, setSelectedOutputId] = useState('')
  const [microphoneDiagnostics, setMicrophoneDiagnostics] = useState<MicrophoneDiagnostics | null>(null)
  const [captureState, setCaptureState] = useState<TestState>('idle')
  const [captureMessage, setCaptureMessage] = useState('Aucun test micro exécuté.')
  const [inputLevel, setInputLevel] = useState(0)
  const [peakLevel, setPeakLevel] = useState(0)
  const [generatedWavs, setGeneratedWavs] = useState<Partial<Record<VoiceLanguage, GeneratedWav>>>({})
  const [backendAvailability, setBackendAvailability] = useState<BackendAvailability>('not_checked')
  const [backendMessage, setBackendMessage] = useState('Disponibilité locale non vérifiée.')
  const [generatingLanguage, setGeneratingLanguage] = useState<VoiceLanguage | null>(null)
  const [generationState, setGenerationState] = useState<TestState>('idle')
  const [playingLanguage, setPlayingLanguage] = useState<VoiceLanguage | null>(null)
  const [playbackStates, setPlaybackStates] = useState<Partial<Record<VoiceLanguage, TestState>>>({})
  const [audibleResults, setAudibleResults] = useState<Partial<Record<VoiceLanguage, boolean>>>({})
  const [playbackMessage, setPlaybackMessage] = useState('Aucun test de sortie exécuté.')
  const [awaitingAudibleConfirmation, setAwaitingAudibleConfirmation] = useState<VoiceLanguage | null>(null)
  const captureStreamRef = useRef<MediaStream | null>(null)
  const captureContextRef = useRef<AudioContext | null>(null)
  const captureTimerRef = useRef<number | null>(null)
  const captureAttemptRef = useRef(0)
  const permissionStatusRef = useRef<PermissionStatus | null>(null)
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null)
  const generatedWavUrlsRef = useRef<Partial<Record<VoiceLanguage, string>>>({})
  const generationControllerRef = useRef<AbortController | null>(null)
  const playbackControllerRef = useRef<AbortController | null>(null)
  const playingLanguageRef = useRef<VoiceLanguage | null>(null)

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const inputs = devices
        .filter((device) => device.kind === 'audioinput')
        .map((device) => ({ deviceId: device.deviceId, groupId: device.groupId, label: device.label }))
      const outputs = devices
        .filter((device) => device.kind === 'audiooutput')
        .map((device) => ({ deviceId: device.deviceId, groupId: device.groupId, label: device.label }))
      setInputDevices(inputs)
      setOutputDevices(outputs)
      setSelectedInputId((current) =>
        current && inputs.some((device) => device.deviceId === current) ? current : '',
      )
      setSelectedOutputId((current) =>
        current && outputs.some((device) => device.deviceId === current) ? current : '',
      )
    } catch (error) {
      setCaptureMessage(`Énumération des périphériques impossible : ${errorMessage(error)}`)
    }
  }, [])

  const stopCapture = useCallback((message?: string, state: TestState = 'idle', resetLevel = true) => {
    captureAttemptRef.current += 1
    if (captureTimerRef.current !== null) {
      window.clearInterval(captureTimerRef.current)
      captureTimerRef.current = null
    }
    const tracks = captureStreamRef.current?.getAudioTracks() ?? []
    tracks.forEach((track) => {
      track.onended = null
      track.onmute = null
      track.onunmute = null
      track.stop()
    })
    captureStreamRef.current = null
    const context = captureContextRef.current
    captureContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
    if (resetLevel) setInputLevel(0)
    setMicrophoneDiagnostics((current) => current ? {
      ...current,
      readyState: tracks[0]?.readyState ?? 'ended',
      enabled: tracks[0]?.enabled ?? false,
      muted: tracks[0]?.muted ?? current.muted,
      contextState: 'closed',
    } : current)
    if (message) {
      setCaptureMessage(message)
      setCaptureState(state)
    }
  }, [])

  const stopPlayback = useCallback((message?: string, state: TestState = 'idle') => {
    generationControllerRef.current?.abort()
    generationControllerRef.current = null
    playbackControllerRef.current?.abort()
    playbackControllerRef.current = null
    setGeneratingLanguage(null)
    setGenerationState((current) => current === 'running' ? 'idle' : current)
    const audio = playbackAudioRef.current
    playbackAudioRef.current = null
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    setPlayingLanguage(null)
    setAwaitingAudibleConfirmation(null)
    if (message) {
      setPlaybackMessage(message)
      const activeLanguage = playingLanguageRef.current
      if (activeLanguage) {
        setPlaybackStates((current) => ({ ...current, [activeLanguage]: state }))
      }
    }
    playingLanguageRef.current = null
  }, [])

  useEffect(() => {
    if (
      'mediaDevices' in navigator
      && 'getUserMedia' in navigator.mediaDevices
      && 'enumerateDevices' in navigator.mediaDevices
      && 'permissions' in navigator
      && 'query' in navigator.permissions
    ) {
      void navigator.permissions.query({ name: 'microphone' as PermissionName }).then((status) => {
        permissionStatusRef.current = status
        setMicrophonePermission(status.state)
        status.onchange = () => {
          setMicrophonePermission(status.state)
          if (status.state !== 'granted') {
            stopCapture('Permission micro révoquée; toutes les pistes audio ont été arrêtées.', 'failed')
          }
          void refreshDevices()
        }
      }).catch(() => undefined)
    }

    // Initial device enumeration synchronizes this view with MediaDevices after mount.
    // oxlint-disable-next-line react/set-state-in-effect
    void refreshDevices()
    const devices = navigator.mediaDevices
    const handleDeviceChange = () => {
      void refreshDevices()
    }
    devices?.addEventListener('devicechange', handleDeviceChange)

    return () => {
      devices?.removeEventListener('devicechange', handleDeviceChange)
      if (permissionStatusRef.current) permissionStatusRef.current.onchange = null
      stopCapture()
      stopPlayback()
      Object.values(generatedWavUrlsRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url)
      })
      generatedWavUrlsRef.current = {}
    }
  }, [refreshDevices, stopCapture, stopPlayback])

  async function requestOutputSelection() {
    const mediaDevices = navigator.mediaDevices as OutputSelectionDevices | undefined
    if (!mediaDevices?.selectAudioOutput) {
      setPlaybackMessage('La sélection de sortie n’est pas prise en charge par ce navigateur.')
      return
    }
    try {
      const device = await mediaDevices.selectAudioOutput(
        selectedOutputId ? { deviceId: selectedOutputId } : undefined,
      )
      setSelectedOutputId(device.deviceId)
      await refreshDevices()
      setPlaybackMessage(`Sortie sélectionnée : ${device.label || 'périphérique autorisé par le navigateur'}.`)
    } catch (error) {
      setPlaybackMessage(`Sélection de sortie annulée ou refusée : ${errorMessage(error)}`)
    }
  }

  async function checkBackendAvailability(parentSignal?: AbortSignal): Promise<boolean> {
    setBackendAvailability('checking')
    setBackendMessage(`Vérification locale de ${API}/api/health…`)
    const controller = new AbortController()
    const abortFromParent = () => controller.abort()
    parentSignal?.addEventListener('abort', abortFromParent, { once: true })
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetch(`${API}/api/health`, {
        credentials: 'include',
        signal: controller.signal,
      })
      if (!response.ok) {
        const contentType = response.headers.get('content-type') || ''
        const body = contentType.includes('json')
          ? await response.json().catch(() => null) as { detail?: string } | null
          : null
        throw new Error(`GET /api/health : HTTP ${response.status}${body?.detail ? ` — ${body.detail}` : ''}`)
      }
      const health = await response.json() as { backend?: string; security?: string }
      setBackendAvailability('available')
      setBackendMessage(`Backend joignable sur ${API} (${health.backend || 'état non précisé'}).`)
      return true
    } catch (error) {
      if (parentSignal?.aborted) throw error
      const message = controller.signal.aborted
        ? `GET /api/health a dépassé le délai de 5 s (${API}).`
        : error instanceof TypeError
          ? `GET /api/health impossible : réseau/CORS sur ${API}.`
          : errorMessage(error)
      setBackendAvailability('unavailable')
      setBackendMessage(message)
      return false
    } finally {
      window.clearTimeout(timeout)
      parentSignal?.removeEventListener('abort', abortFromParent)
    }
  }

  async function testMicrophone() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCaptureMessage('Capture impossible : contexte non sécurisé ou API microphone absente.')
      setCaptureState('failed')
      return
    }
    stopCapture()
    const attempt = ++captureAttemptRef.current
    setMicrophoneDiagnostics(null)
    setCaptureState('running')
    setCaptureMessage('Ouverture du microphone local; parlez pendant les 4 secondes. Aucun audio n’est enregistré ou envoyé.')
    setPeakLevel(0)

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(selectedInputId ? { deviceId: { exact: selectedInputId } } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      })
    } catch (error) {
      if (attempt !== captureAttemptRef.current) return
      setMicrophonePermission(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'denied'
          : microphonePermission,
      )
      setCaptureMessage(errorMessage(error))
      setCaptureState('failed')
      return
    }

    captureStreamRef.current = stream
    if (attempt !== captureAttemptRef.current) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    const track = stream.getAudioTracks()[0]
    if (!track) {
      stopCapture('Le navigateur a ouvert un flux sans piste audio.', 'failed')
      return
    }
    const settings = track.getSettings() as DetailedTrackSettings
    const diagnostics: MicrophoneDiagnostics = {
      label: track.label,
      deviceId: settings.deviceId || '',
      groupId: settings.groupId || '',
      readyState: track.readyState,
      enabled: track.enabled,
      muted: track.muted,
      settings,
      contextState: 'suspended',
      contextSampleRate: 0,
      analyserFrames: 0,
      rms: 0,
      peak: 0,
      signalDetected: false,
    }
    setMicrophoneDiagnostics(diagnostics)
    track.onended = () => {
      if (captureStreamRef.current) {
        stopCapture('La piste micro s’est arrêtée (périphérique retiré ou permission révoquée).', 'failed')
      }
    }
    track.onmute = () => setMicrophoneDiagnostics((current) => current ? { ...current, muted: true } : current)
    track.onunmute = () => setMicrophoneDiagnostics((current) => current ? { ...current, muted: false } : current)
    setMicrophonePermission('granted')
    await refreshDevices()
    if (attempt !== captureAttemptRef.current || captureStreamRef.current !== stream) return

    try {
      const context = new AudioContext()
      captureContextRef.current = context
      await context.resume()
      if (context.state !== 'running') {
        throw new Error(`AudioContext reste ${context.state} après la reprise.`)
      }
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let peak = 0
      let analyserFrames = 0
      let latestRms = 0
      const captureStartedAt = performance.now()
      setMicrophoneDiagnostics((current) => current ? {
        ...current,
        contextState: context.state,
        contextSampleRate: context.sampleRate,
      } : current)
      setCaptureMessage(`Capture locale en cours : ${track.label || 'microphone sélectionné'} · parlez maintenant. Aucun fichier n’est créé.`)
      captureTimerRef.current = window.setInterval(() => {
        if (attempt !== captureAttemptRef.current || captureStreamRef.current !== stream) return
        analyser.getFloatTimeDomainData(samples)
        let sumSquares = 0
        let framePeak = 0
        for (const sample of samples) {
          sumSquares += sample * sample
          framePeak = Math.max(framePeak, Math.abs(sample))
        }
        latestRms = Math.sqrt(sumSquares / samples.length)
        peak = Math.max(peak, framePeak)
        analyserFrames += 1
        setInputLevel(Math.min(1, latestRms * 8))
        setPeakLevel(peak)
        setMicrophoneDiagnostics((current) => current ? {
          ...current,
          readyState: track.readyState,
          enabled: track.enabled,
          muted: track.muted,
          contextState: context.state,
          contextSampleRate: context.sampleRate,
          analyserFrames,
          rms: latestRms,
          peak,
          signalDetected: peak >= 0.003,
        } : current)
        if (performance.now() - captureStartedAt >= CAPTURE_DURATION_MS) {
          const signalDetected = peak >= 0.003
          stopCapture(
            `${signalDetected ? 'Signal détecté' : 'Aucun signal détectable'} en 4 s. RMS ${latestRms.toFixed(4)} · crête ${peak.toFixed(4)} · analyseur ${analyserFrames} lectures. Audio non conservé.`,
            signalDetected ? 'passed' : 'failed',
            false,
          )
        }
      }, 100)
    } catch (error) {
      stopCapture(`Initialisation du test micro impossible : ${errorMessage(error)}`, 'failed')
    }
  }

  async function generatePiperTest(language: VoiceLanguage) {
    stopPlayback()
    if (!window.isSecureContext) {
      setPlaybackMessage('Génération refusée : cette page n’est pas dans un contexte sécurisé.')
      setGenerationState('failed')
      return
    }

    const controller = new AbortController()
    generationControllerRef.current = controller
    setGeneratingLanguage(language)
    setGenerationState('running')
    setPlaybackStates((current) => ({ ...current, [language]: 'idle' }))
    setAudibleResults((current) => ({ ...current, [language]: undefined }))
    setAwaitingAudibleConfirmation(null)
    setPlaybackMessage(`Génération Piper locale ${language} en cours…`)
    try {
      if (!await checkBackendAvailability(controller.signal)) {
        throw new Error('Backend local indisponible; consultez le contrôle de disponibilité ci-dessus.')
      }
      const response = await fetch(`${API}/api/voice/tts/stream`, {
        method: 'POST',
        signal: controller.signal,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Atlas-Voice-Request': '1',
        },
        body: JSON.stringify({
          text: language === 'fr-FR'
            ? 'Test de sortie audio locale A.T.L.A.S.'
            : 'A.T.L.A.S. local audio output test.',
          language,
          speed: 1,
          provider: 'local',
        }),
      })
      if (!response.ok) {
        const contentType = response.headers.get('content-type') || ''
        const body = contentType.includes('json')
          ? await response.json().catch(() => null) as { detail?: string } | null
          : null
        throw new Error(body?.detail || `Le backend Piper a répondu HTTP ${response.status}.`)
      }

      const blob = await response.blob()
      const contentType = response.headers.get('content-type') || blob.type
      if (blob.size < 44 || !contentType.includes('wav')) {
        throw new Error(`Type ou taille WAV invalide : ${contentType || 'type absent'}, ${blob.size} octets.`)
      }
      const wavHeader = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
      if (
        String.fromCharCode(...wavHeader.slice(0, 4)) !== 'RIFF'
        || String.fromCharCode(...wavHeader.slice(8, 12)) !== 'WAVE'
      ) {
        throw new Error('Le flux Piper ne contient pas une signature RIFF/WAVE valide.')
      }

      const decoder = new AudioContext()
      let decoded: AudioBuffer
      try {
        decoded = await decoder.decodeAudioData(await blob.arrayBuffer())
      } finally {
        await decoder.close()
      }
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const previousUrl = generatedWavUrlsRef.current[language]
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      generatedWavUrlsRef.current[language] = url
      const generated: GeneratedWav = {
        url,
        bytes: blob.size,
        sampleRate: decoded.sampleRate,
        channels: decoded.numberOfChannels,
        duration: decoded.duration,
      }
      setGeneratedWavs((current) => ({ ...current, [language]: generated }))
      setGenerationState('passed')
      setPlaybackMessage(
        `WAV Piper ${language} généré et décodé : ${blob.size} octets, ${decoded.sampleRate} Hz, ${decoded.numberOfChannels} canal(aux), ${decoded.duration.toFixed(2)} s. Il n’a pas encore été joué.`,
      )
    } catch (error) {
      if (controller.signal.aborted) return
      const detail = error instanceof TypeError
        ? 'Échec réseau/CORS avant réception du WAV. Vérifiez la réponse HTTP locale; aucun fournisseur distant n’est appelé.'
        : errorMessage(error)
      setPlaybackMessage(`Génération/décodage Piper ${language} échoué : ${detail}`)
      setGenerationState('failed')
    } finally {
      if (generationControllerRef.current === controller) {
        generationControllerRef.current = null
        setGeneratingLanguage(null)
      }
    }
  }

  async function playGeneratedWav(language: VoiceLanguage) {
    const generated = generatedWavs[language]
    if (!generated) return
    stopPlayback()
    const controller = new AbortController()
    playbackControllerRef.current = controller
    setPlayingLanguage(language)
    playingLanguageRef.current = language
    setPlaybackStates((current) => ({ ...current, [language]: 'running' }))
    setPlaybackMessage(`Lecture navigateur ${language} en cours; la confirmation physique sera demandée ensuite.`)
    try {
      const audio = new Audio(generated.url)
      playbackAudioRef.current = audio
      audio.volume = 0.8
      if (selectedOutputId) {
        if (typeof audio.setSinkId !== 'function') {
          throw new Error('Le navigateur ne permet pas de sélectionner une sortie audio.')
        }
        await audio.setSinkId(selectedOutputId)
      }
      const ended = new Promise<void>((resolve, reject) => {
        audio.addEventListener('ended', () => resolve(), { once: true })
        audio.addEventListener('error', () => reject(new Error('Le décodeur ou la sortie audio a échoué pendant la lecture.')), { once: true })
        controller.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Lecture interrompue.', 'AbortError')),
          { once: true },
        )
      })
      await audio.play()
      await ended
      setPlaybackMessage(`Lecture logicielle ${language} terminée. Confirmez séparément si le son a été entendu.`)
      setPlaybackStates((current) => ({ ...current, [language]: 'passed' }))
      setAwaitingAudibleConfirmation(language)
    } catch (error) {
      if (controller.signal.aborted) return
      const detail = error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Le navigateur a refusé la lecture (politique d’autoplay ou autorisation de sortie). Cliquez à nouveau sur Lire après interaction.'
        : errorMessage(error)
      setPlaybackMessage(`Lecture logicielle ${language} échouée : ${detail}`)
      setPlaybackStates((current) => ({ ...current, [language]: 'failed' }))
    } finally {
      if (playbackControllerRef.current === controller) {
        playbackControllerRef.current = null
      }
      if (playingLanguageRef.current === language) playingLanguageRef.current = null
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause()
        playbackAudioRef.current.removeAttribute('src')
        playbackAudioRef.current.load()
        playbackAudioRef.current = null
      }
      setPlayingLanguage(null)
    }
  }

  function confirmAudible(language: VoiceLanguage, heard: boolean) {
    setAwaitingAudibleConfirmation(null)
    setPlaybackMessage(heard
      ? `Vous confirmez avoir entendu le WAV ${language} sur la sortie physique sélectionnée.`
      : `La lecture logicielle ${language} s’est terminée, mais aucun son physique n’a été entendu.`)
    setAudibleResults((current) => ({ ...current, [language]: heard }))
  }

  const microphoneState = microphonePermission === 'granted'
    ? 'Autorisé par le navigateur'
    : microphonePermission === 'denied'
      ? 'Refusé par le navigateur'
      : microphonePermission === 'prompt'
        ? 'Autorisation requise au prochain test'
        : microphonePermission === 'unsupported'
          ? 'État non consultable dans ce navigateur'
          : microphonePermission === 'checking'
            ? 'Vérification en cours'
            : 'Indéterminé'

  return (
    <div className="page-view">
      <header><span>A.T.L.A.S. · MATÉRIEL</span><h1>DIAGNOSTIC AUDIO</h1></header>
      <section className="audio-diagnostic-grid">
        <article className="audio-diagnostic-card">
          <h2>Contexte et permissions</h2>
          <p>Origine : <strong>{window.location.origin}</strong></p>
          <p>Contexte sécurisé : <strong>{secureContext ? 'oui' : 'non'}</strong></p>
          <p>Permission navigateur micro : <strong>{microphoneState}</strong></p>
          <p>Accès audio côté backend : <strong>non utilisé — le navigateur capture et le backend synthétise uniquement sur demande</strong></p>
          <p>STT sélectionné : <strong>{sttState || 'non vérifié'}</strong></p>
          <p>Piper TTS : <strong>{ttsState || 'non vérifié'}</strong></p>
          <p className="audio-diagnostic-instructions">
            Windows : Paramètres → Confidentialité et sécurité → Microphone. Vérifiez « Accès au microphone »,
            « Autoriser les applications à accéder à votre microphone » et « Autoriser les applications de bureau ».
            Puis, dans Chrome/Edge, autorisez le microphone pour 127.0.0.1 dans les paramètres du site.
            Ne modifiez pas les protections globales Windows.
          </p>
          <button type="button" onClick={() => void refreshDevices()}>ACTUALISER LES PÉRIPHÉRIQUES</button>
        </article>

        <article className="audio-diagnostic-card">
          <h2>Entrée microphone</h2>
          {inputDevices.length > 0 ? (
            <label>Microphone
              <select value={selectedInputId} onChange={(event) => setSelectedInputId(event.target.value)}>
                <option value="">Microphone par défaut du système</option>
                {inputDevices.filter((device) => device.deviceId).map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Microphone détecté ${index + 1} (nom masqué par le navigateur)`}
                  </option>
                ))}
              </select>
            </label>
          ) : <p>Aucun microphone exposé par le navigateur; accord requis ou périphérique absent.</p>}
          <div className="audio-device-identifiers">
            <strong>Entrées exposées au navigateur</strong>
            {inputDevices.map((device, index) => (
              <p key={`${device.deviceId}-${index}`}>
                {device.label || `Microphone ${index + 1}`} · ID <code>{device.deviceId || 'non exposé'}</code>
              </p>
            ))}
          </div>
          <button type="button" onClick={() => void testMicrophone()} disabled={captureState === 'running'}>
            {captureState === 'running' ? 'CAPTURE EN COURS…' : 'TESTER LE MICROPHONE (4 S)'}
          </button>
          {captureState === 'running' && (
            <button type="button" onClick={() => stopCapture('Test micro arrêté; pistes audio fermées.', 'idle')}>
              ANNULER / ARRÊTER ET COUPER LE MICRO
            </button>
          )}
          <p role="status">{captureMessage}</p>
          <label className="audio-level-meter">Niveau audio
            <progress max="1" value={inputLevel} />
          </label>
          <p>Niveau temps réel · RMS {microphoneDiagnostics?.rms.toFixed(4) ?? '0.0000'} · crête max {peakLevel.toFixed(4)} · seuil signal 0.0030. Parlez pendant le test; aucun échantillon n’est stocké ou transmis.</p>
          {microphoneDiagnostics && (
            <div className="audio-device-identifiers">
              <strong>Flux réellement ouvert</strong>
              <p>Piste : {microphoneDiagnostics.label || 'nom non exposé'} · état {microphoneDiagnostics.readyState} · enabled {String(microphoneDiagnostics.enabled)} · muted {String(microphoneDiagnostics.muted)}</p>
              <p>Device ID piste : <code>{microphoneDiagnostics.deviceId || 'non exposé'}</code> · group ID : <code>{microphoneDiagnostics.groupId || 'non exposé'}</code></p>
              <p>Entrée : {microphoneDiagnostics.settings.sampleRate ?? 'n/d'} Hz · {microphoneDiagnostics.settings.channelCount ?? 'n/d'} canal(aux) · volume piste {microphoneDiagnostics.settings.volume ?? 'non exposé par navigateur'}</p>
              <p>DSP demandé désactivé · navigateur: écho {String(microphoneDiagnostics.settings.echoCancellation ?? 'n/d')}, réduction bruit {String(microphoneDiagnostics.settings.noiseSuppression ?? 'n/d')}, gain auto {String(microphoneDiagnostics.settings.autoGainControl ?? 'n/d')}</p>
              <p>AudioContext: {microphoneDiagnostics.contextState}, {microphoneDiagnostics.contextSampleRate || 'n/d'} Hz · analyseur Float32 · {microphoneDiagnostics.analyserFrames} lectures · signal {microphoneDiagnostics.signalDetected ? 'détecté' : 'non détecté'}</p>
            </div>
          )}
          <p>Le navigateur n’expose pas le gain/mute maître Windows. Vérifiez-les dans Paramètres Windows → Système → Son → Entrée; l’état `muted` ci-dessus est celui de la piste navigateur.</p>
        </article>

        <article className="audio-diagnostic-card">
          <h2>Sortie et test Piper</h2>
          <p>Langue de conversation active : <strong>{language}</strong>. Les deux tests Piper ci-dessous sont indépendants et restent strictement locaux.</p>
          <button type="button" onClick={() => void checkBackendAvailability()} disabled={backendAvailability === 'checking'}>
            {backendAvailability === 'checking' ? 'VÉRIFICATION BACKEND…' : 'VÉRIFIER LE BACKEND LOCAL'}
          </button>
          <p role="status">{backendMessage}</p>
          {outputDevices.length > 0 ? (
            <label>Sortie audio
              <select value={selectedOutputId} onChange={(event) => setSelectedOutputId(event.target.value)}>
                <option value="">Sortie par défaut du système</option>
                {outputDevices.filter((device) => device.deviceId).map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Sortie détectée ${index + 1} (nom masqué par le navigateur)`}
                  </option>
                ))}
              </select>
            </label>
          ) : <p>Aucune sortie n’est énumérée par le navigateur; la sortie système par défaut reste possible.</p>}
          <div className="audio-device-identifiers">
            <strong>Sorties exposées au navigateur</strong>
            {outputDevices.map((device, index) => (
              <p key={`${device.deviceId}-${index}`}>
                {device.label || `Sortie ${index + 1}`} · ID <code>{device.deviceId || 'non exposé'}</code>
              </p>
            ))}
          </div>
          {typeof (navigator.mediaDevices as OutputSelectionDevices | undefined)?.selectAudioOutput === 'function' && (
            <button type="button" onClick={() => void requestOutputSelection()}>
              AUTORISER / CHOISIR UNE SORTIE AUDIO
            </button>
          )}
          <div className="audio-test-actions">
            <button type="button" onClick={() => void generatePiperTest('fr-FR')} disabled={generatingLanguage !== null || playingLanguage !== null}>
              {generatingLanguage === 'fr-FR' ? 'GÉNÉRATION FR…' : 'GÉNÉRER / DÉCODER WAV FR'}
            </button>
            <button type="button" onClick={() => void generatePiperTest('en-GB')} disabled={generatingLanguage !== null || playingLanguage !== null}>
              {generatingLanguage === 'en-GB' ? 'GÉNÉRATION EN…' : 'GÉNÉRER / DÉCODER WAV EN'}
            </button>
          </div>
          <p>Génération/décodage : {generationState === 'passed' ? 'WAV valide, non encore joué' : generationState === 'running' ? 'en cours' : generationState === 'failed' ? 'échec' : 'aucun WAV généré'}.</p>
          {(['fr-FR', 'en-GB'] as const).map((voiceLanguage) => {
            const generated = generatedWavs[voiceLanguage]
            if (!generated) return null
            const languagePlaybackState = playbackStates[voiceLanguage] || 'idle'
            const audibleResult = audibleResults[voiceLanguage]
            return (
              <div className="audio-generated-wav" key={voiceLanguage}>
                <p>{voiceLanguage} · {generated.bytes} octets · {generated.sampleRate} Hz · {generated.channels} canal(aux) · {generated.duration.toFixed(2)} s</p>
                <p>Lecture logicielle : {languagePlaybackState === 'passed' ? 'terminée' : languagePlaybackState === 'running' ? 'en cours' : languagePlaybackState === 'failed' ? 'échec' : 'non testée'} · audition physique : {audibleResult === undefined ? 'non confirmée' : audibleResult ? 'confirmée' : 'aucun son entendu'}.</p>
                <button type="button" onClick={() => void playGeneratedWav(voiceLanguage)} disabled={playingLanguage !== null || generatingLanguage !== null}>
                  {playingLanguage === voiceLanguage ? 'LECTURE EN COURS…' : `LIRE WAV ${voiceLanguage}`}
                </button>
              </div>
            )
          })}
          {(generatingLanguage !== null || playingLanguage !== null) && (
            <button type="button" onClick={() => stopPlayback('Test audio arrêté; requête ou lecture interrompue.', 'idle')}>
              ARRÊTER LE TEST AUDIO
            </button>
          )}
          <p role="status">{playbackMessage}</p>
          {awaitingAudibleConfirmation && (
            <div className="audio-audible-confirmation">
              <span>Avez-vous réellement entendu le WAV {awaitingAudibleConfirmation} sur le périphérique physique ?</span>
              <button type="button" onClick={() => confirmAudible(awaitingAudibleConfirmation, true)}>OUI, ENTENDU</button>
              <button type="button" onClick={() => confirmAudible(awaitingAudibleConfirmation, false)}>NON, PAS DE SON</button>
            </div>
          )}
        </article>
      </section>
    </div>
  )
}
