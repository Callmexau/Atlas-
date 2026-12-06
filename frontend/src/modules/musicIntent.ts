export type MusicIntent =
  | { action: 'play'; query?: string }
  | { action: 'pause' | 'resume' | 'next' | 'previous' | 'stop' }
  | { action: 'create_playlist'; source: 'favorites' | 'library' }

export function parseMusicIntent(message: string): MusicIntent | null {
  const command = message.toLocaleLowerCase().trim()
  const hasMusicContext = /\b(?:musique|music|morceau|piste|track|lecteur|chanson|song|playlist|album|artiste|genre|lecture|playback|jazz|rock|pop|classique|classical|hip[- ]?hop)\b/.test(command)
  if (!hasMusicContext) return null

  if (/\b(?:crée|creer|créer|create|make)\b/.test(command) && /\bplaylist\b/.test(command)) {
    const favorites = /\b(?:favori(?:s|tes)?|préféré(?:s|es)?|preferidos?|favorite|favourites?)\b/.test(command)
    return { action: 'create_playlist', source: favorites ? 'favorites' : 'library' }
  }
  if (/\b(?:pause|mets en pause|met en pause)\b/.test(command)) return { action: 'pause' }
  if (/\b(?:reprends|continue|resume|continue playing)\b/.test(command)) return { action: 'resume' }
  if (/\b(?:suivant|next|skip)\b/.test(command)) return { action: 'next' }
  if (/\b(?:précédent|precedent|previous)\b/.test(command)) return { action: 'previous' }
  if (/\b(?:arrête|arrete|stop)\b/.test(command)) return { action: 'stop' }
  if (/\b(?:joue|lance|mets|met|play|start)\b/.test(command)) {
    const query = command.match(/\b(?:du|de|des|par|artiste|album|genre)\s+(.+?)(?:\s*[.!?]|$)/)?.[1]?.trim()
      ?? command.match(/\b(jazz|rock|pop|classique|classical|hip[- ]?hop)\b/)?.[1]
    return query ? { action: 'play', query } : { action: 'play' }
  }
  return null
}
