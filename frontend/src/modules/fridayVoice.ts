export interface SpeechTranscript {
  transcript: string
  final: boolean
}

export interface StreamingRecognition {
  stop(): void
  abort(): void
}

export function startSpeechStream(
  stream: MediaStream,
  language: 'fr-FR' | 'en-GB',
  onTranscript: (result: SpeechTranscript) => void,
  onStart: () => void,
  onError: (message: string) => void,
  onEnd: () => void,
  provider: 'google' | 'deepgram' = 'google',
): StreamingRecognition {
  const mediaType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
    .find((candidate) => MediaRecorder.isTypeSupported(candidate))
  if (!mediaType) {
    throw new Error('Ce navigateur ne fournit aucun format audio compatible pour le streaming.')
  }

  const socketUrl = new URL('/api/voice/stt/stream', 'http://127.0.0.1:8000')
  socketUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  socketUrl.searchParams.set('language', language)
  socketUrl.searchParams.set('provider', provider)
  socketUrl.searchParams.set('media_type', mediaType.split(';', 1)[0])
  const socket = new WebSocket(socketUrl)
  let recorder: MediaRecorder | null = null
  let finalText = ''
  let stopRequested = false
  let closed = false

  const stopRecorder = () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }

  socket.onopen = () => {
    if (closed) {
      socket.close()
      return
    }
    if (stopRequested) {
      socket.close(1000, 'Écoute annulée.')
      return
    }
    try {
      recorder = new MediaRecorder(stream, { mimeType: mediaType })
      recorder.ondataavailable = (event) => {
        if (event.data.size && socket.readyState === WebSocket.OPEN) {
          void event.data.arrayBuffer().then((chunk) => {
            if (socket.readyState === WebSocket.OPEN) socket.send(chunk)
          }).catch(() => onError('Impossible de lire un segment du microphone.'))
        }
      }
      recorder.onerror = () => onError('La capture audio du navigateur a échoué.')
      recorder.onstop = () => {
        if (stopRequested && socket.readyState === WebSocket.OPEN) socket.send('stop')
      }
      recorder.start(200)
      onStart()
    } catch (error) {
      onError(`Capture microphone indisponible: ${(error as Error).message}`)
      socket.close()
    }
  }

  socket.onmessage = (event) => {
    let message: { type?: string; transcript?: string; final?: boolean; detail?: string }
    try {
      message = JSON.parse(String(event.data))
    } catch {
      onError('Réponse de reconnaissance vocale invalide.')
      return
    }
    if (message.type === 'error') {
      onError(message.detail || 'Erreur de reconnaissance vocale.')
      return
    }
    if (message.type !== 'transcript' || !message.transcript) return
    if (message.final) finalText = `${finalText} ${message.transcript}`.trim()
    onTranscript({
      transcript: message.final
        ? finalText
        : `${finalText} ${message.transcript}`.trim(),
      final: Boolean(message.final),
    })
  }

  socket.onerror = () => {
    onError(`Le flux ${provider} Speech-to-Text est indisponible. Vérifiez le backend et sa configuration.`)
  }

  socket.onclose = (event) => {
    closed = true
    stopRecorder()
    stream.getTracks().forEach((track) => track.stop())
    if (event.code === 1013) onError('Service vocal non configuré.')
    else if (event.code !== 1000 && event.code !== 1001) {
      onError(event.reason || 'Le flux de reconnaissance a été interrompu.')
    }
    onEnd()
  }

  return {
    stop() {
      if (closed || stopRequested) return
      stopRequested = true
      if (recorder?.state === 'recording') recorder.stop()
      else if (socket.readyState === WebSocket.OPEN) socket.send('stop')
    },
    abort() {
      if (closed) return
      closed = true
      stopRecorder()
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close(1000, 'Écoute annulée.')
      }
      stream.getTracks().forEach((track) => track.stop())
    },
  }
}

export function startGoogleSpeechStream(
  stream: MediaStream,
  language: 'fr-FR' | 'en-GB',
  onTranscript: (result: SpeechTranscript) => void,
  onStart: () => void,
  onError: (message: string) => void,
  onEnd: () => void,
): StreamingRecognition {
  return startSpeechStream(stream, language, onTranscript, onStart, onError, onEnd, 'google')
}

export async function playElevenLabsStream(
  text: string,
  language: 'fr-FR' | 'en-GB',
  speed: number,
  volume: number,
  signal: AbortSignal,
  onStart: () => void,
  provider: 'elevenlabs' | 'google' | 'cartesia' | 'local' = 'elevenlabs',
): Promise<void> {
  if (provider !== 'local' && (!('MediaSource' in window) || !MediaSource.isTypeSupported('audio/mpeg'))) {
    throw new Error('Ce navigateur ne prend pas en charge la lecture audio progressive requise.')
  }

  const response = await fetch('http://127.0.0.1:8000/api/voice/tts/stream', {
    method: 'POST',
    signal,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Atlas-Voice-Request': '1',
    },
    body: JSON.stringify({ text, language, speed, provider }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: 'Erreur de synthèse vocale.' }))
    throw new Error(body.detail || 'Erreur de synthèse vocale.')
  }
  if (provider === 'local') {
    const audio = new Audio()
    const objectUrl = URL.createObjectURL(await response.blob())
    audio.src = objectUrl
    audio.volume = volume
    const ended = new Promise<void>((resolve, reject) => {
      audio.addEventListener('ended', () => resolve(), { once: true })
      audio.addEventListener('error', () => reject(new Error('La lecture audio locale a échoué.')), { once: true })
    })
    let abortHandler: (() => void) | undefined
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => {
        audio.pause()
        reject(new DOMException('Lecture interrompue.', 'AbortError'))
      }
      if (signal.aborted) abortHandler()
      else signal.addEventListener('abort', abortHandler, { once: true })
    })
    try {
      await Promise.race([audio.play(), aborted])
      onStart()
      await Promise.race([ended, aborted])
    } finally {
      if (abortHandler) signal.removeEventListener('abort', abortHandler)
      audio.pause()
      URL.revokeObjectURL(objectUrl)
    }
    return
  }
  if (!response.body) throw new Error('Le navigateur ne permet pas de lire le flux audio.')

  const mediaSource = new MediaSource()
  const audio = new Audio()
  audio.volume = volume
  const objectUrl = URL.createObjectURL(mediaSource)
  const sourceOpen = new Promise<SourceBuffer>((resolve, reject) => {
    mediaSource.addEventListener('sourceopen', () => {
      try {
        resolve(mediaSource.addSourceBuffer('audio/mpeg'))
      } catch (error) {
        reject(error)
      }
    }, { once: true })
    mediaSource.addEventListener('error', () => reject(new Error('Impossible d’ouvrir le flux audio.')), { once: true })
  })
  audio.src = objectUrl
  const sourceBuffer = await sourceOpen
  const reader = response.body.getReader()
  let stopped = false
  let started = false

  const append = (chunk: Uint8Array) => new Promise<void>((resolve, reject) => {
    if (stopped || signal.aborted) {
      reject(new DOMException('Lecture interrompue.', 'AbortError'))
      return
    }
    const onUpdate = () => {
      sourceBuffer.removeEventListener('updateend', onUpdate)
      sourceBuffer.removeEventListener('error', onError)
      resolve()
    }
    const onError = () => {
      sourceBuffer.removeEventListener('updateend', onUpdate)
      sourceBuffer.removeEventListener('error', onError)
      reject(new Error('Erreur pendant le décodage du flux audio.'))
    }
    sourceBuffer.addEventListener('updateend', onUpdate, { once: true })
    sourceBuffer.addEventListener('error', onError, { once: true })
    try {
      const buffer = new ArrayBuffer(chunk.byteLength)
      new Uint8Array(buffer).set(chunk)
      sourceBuffer.appendBuffer(buffer)
    } catch (error) {
      sourceBuffer.removeEventListener('updateend', onUpdate)
      sourceBuffer.removeEventListener('error', onError)
      reject(error)
    }
  })

  const stop = () => {
    stopped = true
    audio.pause()
    try {
      if (sourceBuffer.updating) sourceBuffer.abort()
      if (mediaSource.readyState === 'open') mediaSource.endOfStream()
    } catch {
      // The media source may already have been closed by the browser.
    }
    URL.revokeObjectURL(objectUrl)
  }
  signal.addEventListener('abort', stop, { once: true })

  try {
    while (!stopped) {
      const { done, value } = await reader.read()
      if (done) break
      await append(value)
      if (!started) {
        await audio.play()
        started = true
        onStart()
      }
    }
    if (!stopped && mediaSource.readyState === 'open' && !sourceBuffer.updating) {
      mediaSource.endOfStream()
    }
    if (stopped) throw new DOMException('Lecture interrompue.', 'AbortError')
    if (!started) throw new Error('ElevenLabs n’a renvoyé aucun segment audio.')
    await Promise.race([
      new Promise<void>((resolve, reject) => {
        audio.addEventListener('ended', () => resolve(), { once: true })
        audio.addEventListener('error', () => reject(new Error('La lecture audio a échoué.')), { once: true })
      }),
      new Promise<never>((_, reject) => {
        if (signal.aborted) {
          reject(new DOMException('Lecture interrompue.', 'AbortError'))
          return
        }
        signal.addEventListener(
          'abort',
          () => reject(new DOMException('Lecture interrompue.', 'AbortError')),
          { once: true },
        )
      }),
    ])
  } catch (error) {
    stop()
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
    URL.revokeObjectURL(objectUrl)
  }
}
