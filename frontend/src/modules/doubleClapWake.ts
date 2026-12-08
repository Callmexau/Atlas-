export type DoubleClapWakeHandle = {
  stop: () => Promise<void>
}

export async function startDoubleClapWake(
  onDetected: () => void,
  threshold: number,
): Promise<DoubleClapWakeHandle> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new Error('Microphone local ou AudioContext indisponible dans ce navigateur.')
  }
  if (!Number.isFinite(threshold) || threshold < 0.08 || threshold > 0.8) {
    throw new Error('Seuil de détection double-clap invalide.')
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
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
    highPass.frequency.value = 1400
    const lowPass = context.createBiquadFilter()
    lowPass.type = 'lowpass'
    lowPass.frequency.value = 6500
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    source.connect(highPass)
    highPass.connect(lowPass)
    lowPass.connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let armed = true
    let firstClapAt = 0
    let cooldownUntil = 0

    const detect = () => {
      if (!running || !context || context.state === 'closed') return
      analyser.getFloatTimeDomainData(samples)
      let peak = 0
      let sumSquares = 0
      for (const sample of samples) {
        const magnitude = Math.abs(sample)
        if (magnitude > peak) peak = magnitude
        sumSquares += sample * sample
      }
      const rms = Math.sqrt(sumSquares / samples.length)
      const transient = peak >= threshold
        && rms >= threshold * 0.1
        && peak >= rms * 2.2
      const now = performance.now()
      if (transient && armed) {
        armed = false
        if (now >= cooldownUntil) {
          if (firstClapAt === 0 || now - firstClapAt > 750) {
            firstClapAt = now
          } else if (now - firstClapAt >= 160) {
            cooldownUntil = now + 1800
            firstClapAt = 0
            running = false
            window.cancelAnimationFrame(frame)
            onDetected()
            return
          }
        }
      } else if (!transient && peak < threshold * 0.3) {
        armed = true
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
