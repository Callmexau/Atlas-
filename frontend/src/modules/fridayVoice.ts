export interface SpeechTranscript {
  transcript: string
  final: boolean
}

export interface StreamingRecognition {
  stop(): void
  abort(): void
}

export interface LocalAudioCapture {
  stop(): void
  abort(): void
}

function toMonoPcmWav(samples: Float32Array, sourceSampleRate: number): Blob {
  const sampleRate = 16_000
  if (!samples.length || !Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0) {
    throw new Error('Aucune donnée audio exploitable n’a été capturée.')
  }
  const boundedSamples = samples.subarray(0, Math.floor(sourceSampleRate * 30))
  const sampleCount = Math.ceil(boundedSamples.length * sampleRate / sourceSampleRate)
  if (sampleCount < sampleRate * 0.35) {
    throw new Error('La capture audio est trop courte; parlez pendant au moins une seconde.')
  }
  const wav = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(wav)
  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + sampleCount * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, sampleCount * 2, true)
  for (let index = 0; index < sampleCount; index += 1) {
    const position = index * sourceSampleRate / sampleRate
    const lower = Math.floor(position)
    const upper = Math.min(lower + 1, boundedSamples.length - 1)
    const fraction = position - lower
    const sample = boundedSamples[lower]
      + (boundedSamples[upper] - boundedSamples[lower]) * fraction
    const value = Math.max(-1, Math.min(1, sample))
    view.setInt16(
      44 + index * 2,
      value < 0 ? value * 0x8000 : value * 0x7fff,
      true,
    )
  }
  return new Blob([wav], { type: 'audio/wav' })
}

export async function startLocalAudioCapture(
  stream: MediaStream,
  onComplete: (wav: Blob) => void,
  onError: (message: string) => void,
  onLevel: (level: number) => void = () => {},
): Promise<LocalAudioCapture> {
  if (typeof AudioContext === 'undefined' || !AudioContext.prototype.createScriptProcessor) {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('La capture audio Web Audio est indisponible dans ce navigateur.')
  }
  let closed = false
  let timeoutId = 0
  let context: AudioContext | null = null
  let source: MediaStreamAudioSourceNode | null = null
  let processor: ScriptProcessorNode | null = null
  let silentGain: GainNode | null = null
  const samples: Float32Array[] = []
  let stopCapture = () => {}
  let speechStartedAt = 0
  let lastSpeechAt = 0
  let speechDetected = false

  try {
    context = new AudioContext()
    source = context.createMediaStreamSource(stream)
    processor = context.createScriptProcessor(4096, 1, 1)
    silentGain = context.createGain()
    silentGain.gain.value = 0
    source.connect(processor)
    processor.connect(silentGain)
    silentGain.connect(context.destination)
    processor.onaudioprocess = (event) => {
      if (closed) return
      const input = event.inputBuffer.getChannelData(0)
      samples.push(new Float32Array(input))
      let sumSquares = 0
      for (let index = 0; index < input.length; index += 1) {
        sumSquares += input[index] * input[index]
      }
      const rms = Math.sqrt(sumSquares / input.length)
      onLevel(rms)
      const now = performance.now()
      if (rms >= 0.01) {
        if (!speechStartedAt) speechStartedAt = now
        if (!speechDetected && now - speechStartedAt >= 180) speechDetected = true
        if (speechDetected) lastSpeechAt = now
      } else {
        speechStartedAt = 0
        if (speechDetected && now - lastSpeechAt >= 1700) stopCapture()
      }
    }
    await context.resume()
    if (context.state !== 'running') {
      throw new Error('Le contexte audio n’a pas pu démarrer.')
    }
  } catch (error) {
    window.clearTimeout(timeoutId)
    stream.getTracks().forEach((track) => track.stop())
    source?.disconnect()
    processor?.disconnect()
    silentGain?.disconnect()
    if (context && context.state !== 'closed') await context.close()
    throw error
  }
  if (!context || !source || !processor || !silentGain) {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('Impossible d’initialiser la capture audio locale.')
  }
  const audioContext = context
  const audioProcessor = processor
  const release = async () => {
    window.clearTimeout(timeoutId)
    audioProcessor.onaudioprocess = null
    source?.disconnect()
    audioProcessor.disconnect()
    silentGain?.disconnect()
    stream.getTracks().forEach((track) => track.stop())
    if (audioContext.state !== 'closed') await audioContext.close()
    samples.length = 0
  }
  stopCapture = () => {
    if (closed) return
    closed = true
    onLevel(0)
    const sampleCount = samples.reduce((total, chunk) => total + chunk.length, 0)
    const captured = new Float32Array(sampleCount)
    let offset = 0
    for (const chunk of samples) {
      captured.set(chunk, offset)
      offset += chunk.length
    }
    void release().then(() => {
      if (!speechDetected) {
        onError('Aucune parole détectée pendant la capture locale.')
        return
      }
      try {
        onComplete(toMonoPcmWav(captured, audioContext.sampleRate))
      } catch (error) {
        onError(`Conversion audio locale échouée: ${error instanceof Error ? error.message : 'erreur inconnue'}`)
      }
    }).catch((error: unknown) => {
      onError(`Libération audio locale échouée: ${error instanceof Error ? error.message : 'erreur inconnue'}`)
    })
  }
  timeoutId = window.setTimeout(stopCapture, 30_000)

  return {
    stop: stopCapture,
    abort() {
      if (closed) return
      closed = true
      onLevel(0)
      void release()
    }
  }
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
  onLevel?: (level: number) => void,
  onLevelError?: (error: Error) => void,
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
    let levelContext: AudioContext | null = null
    let levelSource: MediaElementAudioSourceNode | null = null
    let levelAnalyser: AnalyserNode | null = null
    let levelSamples: Float32Array<ArrayBuffer> | null = null
    let levelFrame = 0
    let lastLevelReportedAt = 0
    if (onLevel && typeof AudioContext === 'undefined') {
      onLevelError?.(new Error('Web Audio est indisponible pour mesurer la sortie.'))
    } else if (onLevel) {
      try {
        levelContext = new AudioContext()
        await levelContext.resume()
        if (levelContext.state !== 'running') {
          throw new Error('Le contexte audio de mesure n’a pas pu démarrer.')
        }
        levelSource = levelContext.createMediaElementSource(audio)
        levelAnalyser = levelContext.createAnalyser()
        levelAnalyser.fftSize = 256
        levelSource.connect(levelAnalyser)
        levelAnalyser.connect(levelContext.destination)
        levelSamples = new Float32Array(levelAnalyser.fftSize)
      } catch (error) {
        onLevelError?.(error instanceof Error ? error : new Error('Mesure du niveau audio indisponible.'))
        if (levelSource && levelContext?.state === 'running') {
          try {
            levelSource.disconnect()
            levelSource.connect(levelContext.destination)
          } catch (fallbackError) {
            onLevelError?.(fallbackError instanceof Error ? fallbackError : new Error('Routage audio indisponible.'))
            levelSource = null
          }
        } else {
          levelSource = null
        }
        if (!levelSource) {
          if (levelContext && levelContext.state !== 'closed') await levelContext.close()
          levelContext = null
        }
        levelAnalyser = null
        levelSamples = null
      }
    }
    const ended = new Promise<void>((resolve, reject) => {
      audio.addEventListener('ended', () => resolve(), { once: true })
      audio.addEventListener('error', () => reject(new Error('La lecture audio locale a échoué.')), { once: true })
    })
    const reportLevel = () => {
      if (!levelAnalyser || !levelSamples || audio.paused || audio.ended) {
        onLevel?.(0)
        return
      }
      levelAnalyser.getFloatTimeDomainData(levelSamples)
      let sumSquares = 0
      for (let index = 0; index < levelSamples.length; index += 1) {
        sumSquares += levelSamples[index] * levelSamples[index]
      }
      const now = performance.now()
      if (now - lastLevelReportedAt >= 80) {
        onLevel?.(Math.sqrt(sumSquares / levelSamples.length))
        lastLevelReportedAt = now
      }
      levelFrame = window.requestAnimationFrame(reportLevel)
    }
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
      if (levelAnalyser) reportLevel()
      await Promise.race([ended, aborted])
    } finally {
      if (abortHandler) signal.removeEventListener('abort', abortHandler)
      window.cancelAnimationFrame(levelFrame)
      onLevel?.(0)
      audio.pause()
      levelSource?.disconnect()
      levelAnalyser?.disconnect()
      if (levelContext && levelContext.state !== 'closed') await levelContext.close()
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
