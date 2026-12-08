export type BargeInMonitorHandle = {
  stop: () => Promise<void>
}

export async function startBargeInMonitor(
  onSpeechDetected: () => void,
  sensitivity: number,
): Promise<BargeInMonitorHandle> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new Error('Microphone local ou AudioContext indisponible dans ce navigateur.')
  }
  if (!Number.isFinite(sensitivity) || sensitivity < 0.01 || sensitivity > 0.15) {
    throw new Error('Sensibilité de détection vocale invalide.')
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })

  let context: AudioContext | null = null
  let frame = 0
  let running = true
  let disposed = false
  try {
    context = new AudioContext()
    const source = context.createMediaStreamSource(stream)
    const highPass = context.createBiquadFilter()
    highPass.type = 'highpass'
    highPass.frequency.value = 100
    const lowPass = context.createBiquadFilter()
    lowPass.type = 'lowpass'
    lowPass.frequency.value = 3200
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    source.connect(highPass)
    highPass.connect(lowPass)
    lowPass.connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const startedAt = performance.now()
    let speechStartedAt = 0
    let lastVoiceAt = 0

    const detect = () => {
      if (!running || !context || context.state === 'closed') return
      analyser.getFloatTimeDomainData(samples)
      const rms = Math.sqrt(
        samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length,
      )
      const now = performance.now()
      if (now - startedAt > 300 && rms >= sensitivity) {
        if (speechStartedAt === 0) speechStartedAt = now
        lastVoiceAt = now
        if (now - speechStartedAt >= 420) {
          running = false
          window.cancelAnimationFrame(frame)
          onSpeechDetected()
          return
        }
      } else if (speechStartedAt && now - lastVoiceAt > 180) {
        speechStartedAt = 0
        lastVoiceAt = 0
      }
      frame = window.requestAnimationFrame(detect)
    }

    await context.resume()
    frame = window.requestAnimationFrame(detect)
    const activeContext = context
    return {
      stop: async () => {
        if (disposed) return
        disposed = true
        running = false
        window.cancelAnimationFrame(frame)
        source.disconnect()
        highPass.disconnect()
        lowPass.disconnect()
        analyser.disconnect()
        stream.getTracks().forEach((track) => track.stop())
        if (activeContext.state !== 'closed') await activeContext.close()
      },
    }
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    if (context && context.state !== 'closed') await context.close()
    throw error
  }
}
