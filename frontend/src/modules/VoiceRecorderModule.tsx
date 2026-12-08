import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteDraft,
  listDrafts,
  loadDraftAudio,
  saveChunk,
  saveDraft,
  type RecorderDraft,
} from './voiceRecorderStorage'

const API = 'http://127.0.0.1:8000'

type Recording = {
  id: string
  title: string
  category: string
  tags: string[]
  media_type: string
  byte_size: number
  duration_ms: number
  transcript: string
  summary: string
  participant_consent: boolean
  created_at: string
  audio_url: string
  export_url: string
}

export type VoiceRecorderStatus = 'idle' | 'recording' | 'paused' | 'saving' | 'error'

type Props = {
  active: boolean
  startRequestId: number
  stopRequestId: number
  controlRequest: { id: number; action: 'pause' | 'resume' | 'stop' | 'cancel' | 'play' } | null
  searchRequest: { id: number; query: string } | null
  onStateChange: (status: VoiceRecorderStatus) => void
  onBeforeRecording: () => void
}

const categoryLabels: Record<string, string> = {
  idea: 'Idée',
  reflection: 'Réflexion',
  voice_note: 'Note vocale',
  speech: 'Discours',
  conversation: 'Conversation consentie',
}

function formatDuration(milliseconds: number) {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

async function responseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: 'Erreur réseau.' }))
    throw new Error(body.detail || 'Erreur réseau.')
  }
  return response.json() as Promise<T>
}

export default function VoiceRecorderModule({
  active,
  startRequestId,
  stopRequestId,
  controlRequest,
  searchRequest,
  onStateChange,
  onBeforeRecording,
}: Props) {
  const [recordings, setRecordings] = useState<Recording[]>([])
  const [recoveredDrafts, setRecoveredDrafts] = useState<RecorderDraft[]>([])
  const [status, setStatus] = useState<VoiceRecorderStatus>('idle')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('idea')
  const [tagsText, setTagsText] = useState('')
  const [transcript, setTranscript] = useState('')
  const [summary, setSummary] = useState('')
  const [participantConsent, setParticipantConsent] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [durationMs, setDurationMs] = useState(0)
  const [editingId, setEditingId] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const draftRef = useRef<RecorderDraft | null>(null)
  const chunkIndexRef = useRef(0)
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve())
  const onStateChangeRef = useRef(onStateChange)
  const onBeforeRecordingRef = useRef(onBeforeRecording)
  const startRecordingRef = useRef<() => void>(() => undefined)
  const startRequestSeenRef = useRef(startRequestId)
  const stopRequestSeenRef = useRef(stopRequestId)
  const controlRequestSeenRef = useRef(controlRequest?.id ?? 0)
  const searchRequestSeenRef = useRef(searchRequest?.id ?? 0)
  const activeSinceRef = useRef<number | null>(null)
  const accumulatedDurationRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>())
  const audioContextRef = useRef<AudioContext | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const discardWhenStoppedRef = useRef(false)

  const setRecorderStatus = useCallback((next: VoiceRecorderStatus) => {
    setStatus(next)
    onStateChangeRef.current(next)
  }, [])

  useEffect(() => {
    onStateChangeRef.current = onStateChange
    onBeforeRecordingRef.current = onBeforeRecording
  }, [onBeforeRecording, onStateChange])

  const loadRecordings = useCallback(async () => {
    const query = new URLSearchParams()
    if (search.trim()) query.set('q', search.trim())
    if (categoryFilter) query.set('category', categoryFilter)
    const suffix = query.size ? `?${query.toString()}` : ''
    const response = await fetch(`${API}/api/voice/recordings${suffix}`, {
      credentials: 'include',
    })
    const result = await responseJson<{ recordings: Recording[] }>(response)
    setRecordings(result.recordings)
  }, [categoryFilter, search])

  const loadRecoveredDrafts = useCallback(async () => {
    const drafts = await listDrafts()
    setRecoveredDrafts(drafts)
  }, [])

  const uploadAudio = useCallback(async (
    draft: RecorderDraft,
    blob: Blob,
  ) => {
    const form = new FormData()
    const extension = draft.mimeType.includes('mp4') ? 'm4a' : 'webm'
    form.append('file', blob, `atlas-recording.${extension}`)
    form.append('title', draft.title)
    form.append('category', draft.category)
    form.append('duration_ms', String(Math.max(250, draft.durationMs)))
    form.append('tags_json', JSON.stringify(draft.tags))
    form.append('transcript', draft.transcript)
    form.append('summary', draft.summary)
    form.append('participant_consent', String(draft.participantConsent))
    const response = await fetch(`${API}/api/voice/recordings`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Atlas-Voice-Request': '1' },
      body: form,
    })
    await responseJson<Recording>(response)
    await deleteDraft(draft.id)
    await loadRecoveredDrafts()
    await loadRecordings()
  }, [loadRecordings, loadRecoveredDrafts])

  const stopVisualization = useCallback(() => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
    const canvas = canvasRef.current
    const context2d = canvas?.getContext('2d')
    if (canvas && context2d) {
      context2d.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [])

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop()
    }
  }, [])

  const finalizeRecording = useCallback(() => {
    const currentDraft = draftRef.current
    const stream = streamRef.current
    stream?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    stopTimer()
    stopVisualization()
    recorderRef.current = null
    if (!currentDraft) {
      setRecorderStatus('idle')
      return
    }
    const elapsed = activeSinceRef.current === null
      ? accumulatedDurationRef.current
      : accumulatedDurationRef.current + performance.now() - activeSinceRef.current
    const finalizedDraft: RecorderDraft = {
      ...currentDraft,
      durationMs: Math.max(0, Math.round(elapsed)),
      state: 'ready_to_upload',
    }
    activeSinceRef.current = null
    accumulatedDurationRef.current = finalizedDraft.durationMs
    draftRef.current = finalizedDraft
    setDurationMs(finalizedDraft.durationMs)
    setRecorderStatus('saving')
    setNotice('Audio local en cours de sauvegarde…')
    void writeQueueRef.current
      .then(async () => {
        if (discardWhenStoppedRef.current) {
          await deleteDraft(finalizedDraft.id)
          draftRef.current = null
          chunkIndexRef.current = 0
          discardWhenStoppedRef.current = false
          setRecorderStatus('idle')
          setNotice('Enregistrement annulé et brouillon supprimé.')
          return
        }
        await saveDraft(finalizedDraft)
        const blob = await loadDraftAudio(finalizedDraft.id)
        if (blob.size === 0) throw new Error('Aucun fragment audio récupérable.')
        await uploadAudio(finalizedDraft, blob)
        draftRef.current = null
        chunkIndexRef.current = 0
        setRecorderStatus('idle')
        setNotice('Enregistrement sauvegardé localement.')
        setError('')
      })
      .catch(async (failure: unknown) => {
        const detail = `Sauvegarde différée: ${(failure as Error).message}`
        setError(detail)
        setNotice('Le brouillon audio reste dans le stockage local; réessayez après vérification.')
        setRecorderStatus('error')
        await loadRecoveredDrafts().catch(() => undefined)
      })
  }, [loadRecoveredDrafts, setRecorderStatus, stopTimer, stopVisualization, uploadAudio])

  const startVisualization = useCallback((stream: MediaStream) => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const context = new AudioContext()
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      audioContextRef.current = context
      const samples = new Uint8Array(analyser.fftSize)
      const drawing = canvas.getContext('2d')
      if (!drawing) return
      const draw = () => {
        if (audioContextRef.current !== context) return
        analyser.getByteTimeDomainData(samples)
        drawing.clearRect(0, 0, canvas.width, canvas.height)
        drawing.beginPath()
        drawing.lineWidth = 2
        drawing.strokeStyle = '#ec727c'
        const step = canvas.width / samples.length
        samples.forEach((sample, index) => {
          const x = index * step
          const y = (sample / 255) * canvas.height
          if (index === 0) drawing.moveTo(x, y)
          else drawing.lineTo(x, y)
        })
        drawing.stroke()
        animationFrameRef.current = window.requestAnimationFrame(draw)
      }
      void context.resume().then(draw).catch((failure: unknown) => {
        setError(`Visualisation audio indisponible: ${(failure as Error).message}`)
      })
    } catch (failure) {
      setError(`Visualisation audio indisponible: ${(failure as Error).message}`)
    }
  }, [])

  const startRecording = useCallback(async () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return
    if (category === 'conversation' && !participantConsent) {
      setError('Confirmez d’abord que les participants sont informés et consentants.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('La capture audio MediaRecorder n’est pas prise en charge par ce navigateur.')
      return
    }
    setError('')
    setNotice('')
    onBeforeRecordingRef.current()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
    } catch (failure) {
      const detail = `Accès microphone refusé ou indisponible: ${(failure as Error).message}`
      setError(detail)
      setRecorderStatus('error')
      return
    }

    const mimeType = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ].find((candidate) => MediaRecorder.isTypeSupported(candidate))
    if (!mimeType) {
      stream.getTracks().forEach((track) => track.stop())
      setError('Aucun format MediaRecorder pris en charge par ce navigateur.')
      setRecorderStatus('error')
      return
    }

    const id = crypto.randomUUID()
    const draft: RecorderDraft = {
      id,
      title: title.trim() || `Note vocale ${new Date().toLocaleString()}`,
      category,
      tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean),
      transcript: transcript.trim(),
      summary: summary.trim(),
      participantConsent,
      mimeType,
      durationMs: 0,
      createdAt: new Date().toISOString(),
      state: 'recording',
    }
    try {
      await saveDraft(draft)
      await loadRecoveredDrafts()
    } catch (failure) {
      stream.getTracks().forEach((track) => track.stop())
      setError(`Le brouillon local ne peut pas être sécurisé: ${(failure as Error).message}`)
      setRecorderStatus('error')
      return
    }

    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, { mimeType })
    } catch (failure) {
      stream.getTracks().forEach((track) => track.stop())
      await deleteDraft(id).catch(() => undefined)
      setError(`Création de l’enregistrement impossible: ${(failure as Error).message}`)
      setRecorderStatus('error')
      return
    }
    draftRef.current = draft
    streamRef.current = stream
    recorderRef.current = recorder
    chunkIndexRef.current = 0
    writeQueueRef.current = Promise.resolve()
    accumulatedDurationRef.current = 0
    activeSinceRef.current = performance.now()
    setDurationMs(0)
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return
      const index = chunkIndexRef.current
      chunkIndexRef.current += 1
      writeQueueRef.current = writeQueueRef.current.then(() =>
        saveChunk(id, index, event.data),
      ).catch((failure: unknown) => {
        setError(`Écriture du fragment audio échouée: ${(failure as Error).message}`)
        if (recorder.state !== 'inactive') recorder.stop()
      })
    }
    recorder.onerror = (event) => {
      const detail = event.error?.message || 'Erreur MediaRecorder inconnue.'
      setError(`Erreur pendant l’enregistrement: ${detail}`)
      if (recorder.state !== 'inactive') recorder.stop()
    }
    recorder.onstop = finalizeRecording
    try {
      recorder.start(1000)
      startVisualization(stream)
      setRecorderStatus('recording')
      setNotice('REC actif — la capture reste locale et visible.')
      timerRef.current = window.setInterval(() => {
        const elapsed = activeSinceRef.current === null
          ? accumulatedDurationRef.current
          : accumulatedDurationRef.current + performance.now() - activeSinceRef.current
        setDurationMs(Math.round(elapsed))
      }, 200)
    } catch (failure) {
      stream.getTracks().forEach((track) => track.stop())
      await deleteDraft(id).catch(() => undefined)
      recorderRef.current = null
      setError(`Démarrage de l’enregistrement impossible: ${(failure as Error).message}`)
      setRecorderStatus('error')
    }
  }, [
    category,
    finalizeRecording,
    loadRecoveredDrafts,
    participantConsent,
    setRecorderStatus,
    startVisualization,
    summary,
    tagsText,
    title,
    transcript,
  ])

  useEffect(() => {
    startRecordingRef.current = () => { void startRecording() }
  }, [startRecording])

  const pauseRecording = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'recording') return
    recorder.pause()
    if (activeSinceRef.current !== null) {
      accumulatedDurationRef.current += performance.now() - activeSinceRef.current
      activeSinceRef.current = null
    }
    setRecorderStatus('paused')
    if (draftRef.current) {
      draftRef.current = {
        ...draftRef.current,
        durationMs: Math.round(accumulatedDurationRef.current),
      }
      void saveDraft(draftRef.current).catch((failure: unknown) => {
        setError(`Pause non persistée localement: ${(failure as Error).message}`)
      })
    }
  }, [setRecorderStatus])

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'paused') return
    recorder.resume()
    activeSinceRef.current = performance.now()
    setRecorderStatus('recording')
  }, [setRecorderStatus])

  const cancelRecording = useCallback(() => {
    if (!recorderRef.current || recorderRef.current.state === 'inactive') return
    if (!window.confirm('Annuler et supprimer définitivement l’enregistrement en cours ?')) return
    discardWhenStoppedRef.current = true
    stopRecording()
  }, [stopRecording])

  const recoverDraft = useCallback(async (draft: RecorderDraft) => {
    setError('')
    setNotice('Récupération du brouillon local…')
    try {
      const blob = await loadDraftAudio(draft.id)
      if (blob.size === 0) throw new Error('Aucun fragment audio récupérable.')
      const readyDraft = { ...draft, state: 'ready_to_upload' as const }
      await saveDraft(readyDraft)
      await uploadAudio(readyDraft, blob)
      setNotice('Brouillon récupéré et sauvegardé.')
    } catch (failure) {
      setError(`Récupération impossible: ${(failure as Error).message}`)
      await loadRecoveredDrafts().catch(() => undefined)
    }
  }, [loadRecoveredDrafts, uploadAudio])

  const discardDraft = useCallback(async (draft: RecorderDraft) => {
    if (!window.confirm('Supprimer définitivement ce brouillon audio local ?')) return
    try {
      await deleteDraft(draft.id)
      await loadRecoveredDrafts()
      setNotice('Brouillon local supprimé.')
      setError('')
    } catch (failure) {
      setError(`Suppression du brouillon échouée: ${(failure as Error).message}`)
    }
  }, [loadRecoveredDrafts])

  const updateRecording = useCallback(async (
    recordingId: string,
    values: Partial<Pick<Recording, 'title' | 'category' | 'tags' | 'transcript' | 'summary'>>,
  ) => {
    const response = await fetch(`${API}/api/voice/recordings/${recordingId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Voice-Request': '1',
      },
      body: JSON.stringify(values),
    })
    await responseJson<Recording>(response)
    await loadRecordings()
    setEditingId(null)
    setNotice('Métadonnées enregistrées.')
  }, [loadRecordings])

  const deleteRecording = useCallback(async (recording: Recording) => {
    if (!window.confirm(`Supprimer définitivement « ${recording.title} » et son fichier audio ?`)) return
    const response = await fetch(`${API}/api/voice/recordings/${recording.id}?confirm=true`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-Atlas-Voice-Request': '1' },
    })
    await responseJson<{ deleted: boolean }>(response)
    await loadRecordings()
    setNotice('Enregistrement supprimé.')
  }, [loadRecordings])

  const exportRecording = useCallback(async (recording: Recording) => {
    const response = await fetch(`${API}${recording.export_url}`, {
      credentials: 'include',
    })
    if (!response.ok) throw new Error('Export audio impossible.')
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = `atlas-recording-${recording.id}.${recording.media_type.includes('mp4') ? 'm4a' : 'webm'}`
    link.click()
    URL.revokeObjectURL(url)
  }, [])

  useEffect(() => {
    void loadRecordings().catch((failure: unknown) => {
      setError(`Chargement des enregistrements échoué: ${(failure as Error).message}`)
    })
    void loadRecoveredDrafts().catch((failure: unknown) => {
      setError(`Chargement des brouillons locaux échoué: ${(failure as Error).message}`)
    })
  }, [loadRecordings, loadRecoveredDrafts])

  useEffect(() => {
    if (startRequestId > startRequestSeenRef.current) {
      startRequestSeenRef.current = startRequestId
      if (active) startRecordingRef.current()
    }
  }, [active, startRequestId])

  useEffect(() => {
    if (stopRequestId > stopRequestSeenRef.current) {
      stopRequestSeenRef.current = stopRequestId
      stopRecording()
    }
  }, [stopRequestId, stopRecording])

  useEffect(() => {
    if (!controlRequest || controlRequest.id <= controlRequestSeenRef.current) return
    controlRequestSeenRef.current = controlRequest.id
    if (controlRequest.action === 'pause') pauseRecording()
    else if (controlRequest.action === 'resume') resumeRecording()
    else if (controlRequest.action === 'stop') stopRecording()
    else if (controlRequest.action === 'cancel') cancelRecording()
    else {
      const latest = recordings[0]
      const player = latest ? audioElementsRef.current.get(latest.id) : null
      if (!player) {
        setNotice('Aucun enregistrement à lire.')
      } else {
        void player.play().catch((failure: unknown) => {
          setError(`Lecture audio impossible: ${(failure as Error).message}`)
        })
      }
    }
  }, [cancelRecording, controlRequest, pauseRecording, recordings, resumeRecording, stopRecording])

  useEffect(() => {
    if (searchRequest && searchRequest.id > searchRequestSeenRef.current) {
      searchRequestSeenRef.current = searchRequest.id
      setSearch(searchRequest.query)
    }
  }, [searchRequest])

  useEffect(() => () => {
    stopTimer()
    stopVisualization()
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    } else {
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [stopTimer, stopVisualization])

  if (!active) return null

  return (
    <div className="page-view voice-recorder-page">
      <header><span>F.R.I.D.A.Y. · STOCKAGE LOCAL</span><h1>ENREGISTREUR VOCAL</h1></header>
      <p className="recorder-privacy">
        Les brouillons sont autosauvegardés dans le navigateur, puis les fichiers finalisés sont enregistrés dans le stockage local du backend.
        Aucun audio n’est envoyé automatiquement à un service STT, TTS ou IA. Le stockage n’est pas chiffré.
      </p>
      <section className="recorder-panel">
        <div className="recorder-heading">
          <strong className={`rec-indicator ${status === 'recording' ? 'active' : ''}`}>
            <span aria-hidden="true" />{status === 'recording' ? 'REC' : status === 'paused' ? 'EN PAUSE' : status === 'saving' ? 'SAUVEGARDE' : 'PRÊT'}
          </strong>
          <time aria-live="off">{formatDuration(durationMs)}</time>
        </div>
        <canvas ref={canvasRef} className="recorder-waveform" width={720} height={100} aria-label="Visualisation audio en direct" />
        <div className="recorder-form">
          <label>Titre
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Note vocale" disabled={status === 'recording' || status === 'paused'} />
          </label>
          <label>Catégorie
            <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={status === 'recording' || status === 'paused'}>
              {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Étiquettes
            <input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="séparées, par virgules" disabled={status === 'recording' || status === 'paused'} />
          </label>
        </div>
        <div className="recorder-text-fields">
          <label>Transcription facultative
            <textarea value={transcript} onChange={(event) => setTranscript(event.target.value)} maxLength={100000} placeholder="Saisie manuelle uniquement; aucune transcription automatique." disabled={status === 'recording' || status === 'paused'} />
          </label>
          <label>Résumé facultatif
            <textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={10000} placeholder="Résumé manuel" disabled={status === 'recording' || status === 'paused'} />
          </label>
        </div>
        {category === 'conversation' && (
          <label className="recorder-consent">
            <input type="checkbox" checked={participantConsent} onChange={(event) => setParticipantConsent(event.target.checked)} />
            J’ai informé les participants et confirmé leur consentement.
          </label>
        )}
        <div className="recorder-controls">
          {status !== 'recording' && status !== 'paused' ? (
            <button type="button" className="recorder-start" onClick={() => { void startRecording() }}>DÉMARRER L’ENREGISTREMENT</button>
          ) : (
            <>
              {status === 'recording'
                ? <button type="button" onClick={pauseRecording}>PAUSE</button>
                : <button type="button" onClick={resumeRecording}>REPRENDRE</button>}
              <button type="button" className="recorder-stop" onClick={stopRecording}>ARRÊTER ET SAUVEGARDER</button>
              <button type="button" className="recorder-delete" onClick={cancelRecording}>ANNULER</button>
            </>
          )}
        </div>
        {error && <p className="recorder-error" role="alert">{error}</p>}
        {notice && <p className="recorder-notice" role="status">{notice}</p>}
      </section>

      {recoveredDrafts.length > 0 && (
        <section className="recorder-recovery">
          <h2>Brouillons locaux à récupérer</h2>
          <p>Les fragments peuvent être incomplets si le navigateur s’est fermé avant la finalisation.</p>
          {recoveredDrafts.map((draft) => (
            <article key={draft.id} className="recorder-draft">
              <div><strong>{draft.title}</strong><span>{formatDuration(draft.durationMs)} · {draft.state === 'recording' ? 'interrompu' : 'sauvegarde en attente'}</span></div>
              <button type="button" onClick={() => { void recoverDraft(draft) }}>RÉCUPÉRER ET SAUVEGARDER</button>
              <button type="button" onClick={() => { void discardDraft(draft) }}>SUPPRIMER</button>
            </article>
          ))}
        </section>
      )}

      <section className="recordings-library">
        <div className="recordings-toolbar">
          <h2>Enregistrements sauvegardés</h2>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher titre, étiquette, transcription…" aria-label="Rechercher dans les enregistrements" />
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} aria-label="Filtrer par catégorie">
            <option value="">Toutes les catégories</option>
            {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {recordings.length === 0 ? <p>Aucun enregistrement local trouvé.</p> : recordings.map((recording) => {
          const editing = editingId === recording.id
          return (
            <article key={recording.id} className="recording-card">
              <div className="recording-card-heading">
                {editing
                  ? <input defaultValue={recording.title} aria-label="Titre" id={`recording-title-${recording.id}`} />
                  : <h3>{recording.title}</h3>}
                <span>{categoryLabels[recording.category] || recording.category} · {formatDuration(recording.duration_ms)} · {new Date(recording.created_at).toLocaleString()}</span>
              </div>
              <audio
                ref={(element) => {
                  if (element) audioElementsRef.current.set(recording.id, element)
                  else audioElementsRef.current.delete(recording.id)
                }}
                controls
                preload="none"
                src={`${API}${recording.audio_url}`}
              />
              {editing ? (
                <div className="recording-edit-fields">
                  <select defaultValue={recording.category} aria-label="Catégorie" id={`recording-category-${recording.id}`}>
                    {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <input defaultValue={recording.tags.join(', ')} aria-label="Étiquettes" id={`recording-tags-${recording.id}`} />
                  <textarea defaultValue={recording.transcript} aria-label="Transcription" id={`recording-transcript-${recording.id}`} placeholder="Transcription manuelle, aucune transcription automatique n’est envoyée." />
                  <textarea defaultValue={recording.summary} aria-label="Résumé" id={`recording-summary-${recording.id}`} placeholder="Résumé manuel" />
                </div>
              ) : (
                <>
                  {recording.tags.length > 0 && <p className="recording-tags">{recording.tags.join(' · ')}</p>}
                  {recording.transcript && <p className="recording-transcript">{recording.transcript}</p>}
                  {recording.summary && <p className="recording-summary">{recording.summary}</p>}
                </>
              )}
              <div className="recording-actions">
                {editing ? (
                  <>
                    <button type="button" onClick={() => {
                      const titleInput = document.getElementById(`recording-title-${recording.id}`) as HTMLInputElement | null
                      const categoryInput = document.getElementById(`recording-category-${recording.id}`) as HTMLSelectElement | null
                      const tagsInput = document.getElementById(`recording-tags-${recording.id}`) as HTMLInputElement | null
                      const transcriptInput = document.getElementById(`recording-transcript-${recording.id}`) as HTMLTextAreaElement | null
                      const summaryInput = document.getElementById(`recording-summary-${recording.id}`) as HTMLTextAreaElement | null
                      void updateRecording(recording.id, {
                        title: titleInput?.value || recording.title,
                        category: categoryInput?.value || recording.category,
                        tags: tagsInput?.value.split(',').map((tag) => tag.trim()).filter(Boolean) || recording.tags,
                        transcript: transcriptInput?.value || '',
                        summary: summaryInput?.value || '',
                      }).catch((failure: unknown) => setError(`Modification impossible: ${(failure as Error).message}`))
                    }}>ENREGISTRER</button>
                    <button type="button" onClick={() => setEditingId(null)}>ANNULER</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setEditingId(recording.id)}>MODIFIER LES MÉTADONNÉES</button>
                    <button type="button" onClick={() => {
                      void exportRecording(recording).catch((failure: unknown) => setError((failure as Error).message))
                    }}>EXPORTER</button>
                    <button type="button" className="recorder-delete" onClick={() => {
                      void deleteRecording(recording).catch((failure: unknown) => setError((failure as Error).message))
                    }}>SUPPRIMER</button>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}
