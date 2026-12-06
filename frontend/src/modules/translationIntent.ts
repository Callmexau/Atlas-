export type TranslationIntent = { text: string; targetLanguage: string }

const LANGUAGE_ALIASES: Record<string, string> = {
  anglais: 'English',
  english: 'English',
  français: 'Français',
  francais: 'Français',
  french: 'Français',
  espagnol: 'Español',
  espagnole: 'Español',
  spanish: 'Español',
  portugais: 'Português',
  portuguese: 'Português',
  allemand: 'Deutsch',
  german: 'Deutsch',
  italien: 'Italiano',
  italian: 'Italiano',
  arabe: 'العربية',
  arabic: 'العربية',
  chinois: '中文',
  chinese: '中文',
  japonais: '日本語',
  japanese: '日本語',
  russe: 'Русский',
  russian: 'Русский',
  hindi: 'हिन्दी',
}

function normalizeLanguage(value: string): string | null {
  const key = value.trim().toLocaleLowerCase().replace(/[.!?]+$/, '').trim()
  return LANGUAGE_ALIASES[key] ?? null
}

export function parseTranslationIntent(message: string): TranslationIntent | null {
  const sourceFirst = message.match(
    /^\s*(?:(?:s'il te plaît|please|peux-tu|peux tu|pourrais-tu|pourrais tu)\s+)?(?:traduis(?:[-\s]moi)?|traduire|translate)\s+["«]?([\s\S]+?)["»]?\s+(?:en|vers|to)\s+([a-zÀ-ÿ]+)[.!?]*\s*$/i,
  )
  if (sourceFirst) {
    const targetLanguage = normalizeLanguage(sourceFirst[2])
    const text = sourceFirst[1].trim().replace(/^["«]|["»]$/g, '').trim()
    if (targetLanguage && text) return { text, targetLanguage }
  }

  const targetFirst = message.match(
    /^\s*(?:(?:s'il te plaît|please|peux-tu|peux tu|pourrais-tu|pourrais tu)\s+)?(?:traduis(?:[-\s]moi)?|traduire|translate)\s+(?:ce texte|this text)\s+(?:en|vers|to)\s+([a-zÀ-ÿ]+)\s*[:：]\s*([\s\S]+?)\s*$/i,
  )
  if (targetFirst) {
    const targetLanguage = normalizeLanguage(targetFirst[1])
    const text = targetFirst[2].trim().replace(/^["«]|["»]$/g, '').trim()
    if (targetLanguage && text) return { text, targetLanguage }
  }
  return null
}
