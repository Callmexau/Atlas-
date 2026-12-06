export interface RecoverableRecognition extends EventTarget {
  abort(): void
}

export interface VoiceResetResult {
  sttAvailable: boolean
  ttsAvailable: boolean
  errors: string[]
}

export function resetBrowserVoice(
  recognition: RecoverableRecognition | null,
  stream: MediaStream | null,
  sttAvailable: boolean,
): VoiceResetResult {
  const errors: string[] = []

  try {
    recognition?.abort()
  } catch (error) {
    errors.push(`Arrêt de la reconnaissance: ${(error as Error).message}`)
  }

  stream?.getTracks().forEach((track) => {
    try {
      track.stop()
    } catch (error) {
      errors.push(`Arrêt du microphone: ${(error as Error).message}`)
    }
  })

  const ttsAvailable = 'speechSynthesis' in window
  try {
    window.speechSynthesis?.cancel()
  } catch (error) {
    errors.push(`Arrêt de la synthèse: ${(error as Error).message}`)
  }

  return { sttAvailable, ttsAvailable, errors }
}

export function normalizeRecoveryCommand(text: string): string {
  return text
    .toLocaleLowerCase('fr-FR')
    .replace(/[.!?;,:’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^atlas\s+/, '')
}
