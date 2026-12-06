export type DesktopIntent =
  | { action: 'launch_application'; application_query: string }
  | { action: 'open_url'; url: string }
  | { action: 'search_website'; site: 'youtube'; query: string }
  | { action: 'search_local_files'; query: string; extensions: string[] }
  | { action: 'open_folder'; folder_query: string }
  | { action: 'open_file'; query: string; extensions: string[] }
  | { action: 'play_media'; query: string; extensions: string[]; application_query?: string }
  | { action: 'control_application'; application_query: string; control: 'close' }

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg']
const VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.mov', '.webm']
const DOCUMENT_EXTENSIONS = ['.pdf', '.doc', '.docx', '.txt']
const SEARCH_FILLER = /\b(?:trouve|cherche|recherche|find|search|ouvre|open|joue|play|lis|lance|ferme|close|quitte|ma|mes?|my|fichiers?|documents?|pdf|musique|music|morceau(?:x|s)?|songs?|audio|vidéos?|videos?|sur|dans|mon|l['’]?ordinateur|ordinateur|computer|pc|local(?:e|es|s)?|on|le|la|les|de|des|du|un|une|dernier|dernière|last|downloaded|téléchargé|téléchargée|téléchargés|téléchargées)\b/gi

function cleanQuery(value: string): string {
  return value.trim().replace(/[.!?]+$/, '').trim()
}

function findExtensions(content: string): string[] {
  if (/\b(musique|music|morceau|song|audio)\b/i.test(content)) return AUDIO_EXTENSIONS
  if (/\b(vidéo|video)\b/i.test(content)) return VIDEO_EXTENSIONS
  if (/\bpdf\b|\.pdf\b/i.test(content)) return ['.pdf']
  if (/\bdocx?\b|\.docx?\b/i.test(content)) return ['.doc', '.docx']
  if (/\btxt\b|\.txt\b/i.test(content)) return ['.txt']
  if (/\b(pdf|document)\b/i.test(content)) return DOCUMENT_EXTENSIONS
  return []
}

function extractFileQuery(content: string): string {
  return cleanQuery(
    content
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\b(?:avec|with)\s+.+$/i, '')
      .replace(SEARCH_FILLER, ' ')
      .replace(/\s+/g, ' '),
  )
}

export function parseDesktopIntent(text: string): DesktopIntent | null {
  const content = text.trim()
  const url = content.match(/https?:\/\/[^\s<>"']+/i)?.[0]?.replace(/[),.!?]+$/, '')
  if (url && /\b(ouvre|ouvrir|affiche|va sur|open|show)\b/i.test(content)) {
    return { action: 'open_url', url }
  }

  const youtubeSearch = content.match(
    /(?:recherche|cherche|search)\s+(.+?)\s+(?:sur|dans)\s+youtube\b/i,
  ) ?? content.match(
    /\byoutube\b.*?(?:recherche|cherche|search)\s+(.+)$/i,
  )
  if (youtubeSearch?.[1]) {
    return {
      action: 'search_website',
      site: 'youtube',
      query: cleanQuery(youtubeSearch[1]),
    }
  }
  if (/\byoutube\b/i.test(content) && /\b(ouvre|ouvrir|lance|open)\b/i.test(content)) {
    return { action: 'open_url', url: 'https://www.youtube.com/' }
  }

  const closeApplication = content.match(
    /(?:ferme|arrête|arrete|close|quit)\s+(?:l['’]application\s+)?(.+)$/i,
  )
  if (closeApplication?.[1]) {
    const application = cleanQuery(closeApplication[1])
    if (application) {
      return {
        action: 'control_application',
        application_query: application,
        control: 'close',
      }
    }
  }

  const folder = content.match(
    /(?:ouvre|open)\s+(?:(?:mon|ma|le|la)\s+)?(?:dossier|folder)\s+(.+)$/i,
  ) ?? content.match(
    /(?:ouvre|open)\s+(.+?)\s+(?:dossier|folder)$/i,
  )
  if (folder?.[1]) {
    const folderQuery = cleanQuery(folder[1].replace(/\b(dossier|folder)\b/i, ' '))
    if (folderQuery) return { action: 'open_folder', folder_query: folderQuery }
  }

  const playRequest = /\b(joue|play)\b/i.test(content)
    && /\b(musique|music|morceau|song|audio|vidéo|video)\b/i.test(content)
    && /\b(ordinateur|computer|pc|local(?:e|es|s)?|vlc|lecteur|player)\b/i.test(content)
  if (playRequest) {
    const extensions = findExtensions(content)
    const applicationQuery = content.match(/\bavec\s+(.+)$/i)?.[1]
      ?? content.match(/\bwith\s+(.+)$/i)?.[1]
    return {
      action: 'play_media',
      query: extractFileQuery(content),
      extensions: extensions.length ? extensions : AUDIO_EXTENSIONS,
      ...(applicationQuery ? { application_query: cleanQuery(applicationQuery) } : {}),
    }
  }

  const openFile = /^(?:ouvre|open)\s+(.+)$/i.exec(content)
  if (openFile?.[1] && /\b(fichier|file|document|pdf|musique|music|audio|vidéo|video)\b|\.pdf\b|\.docx?\b|\.txt\b/i.test(content)) {
    const extensions = findExtensions(content)
    const query = extractFileQuery(content)
    if (/\b(dernier|dernière|last)\b/i.test(content)) {
      return { action: 'search_local_files', query: '', extensions }
    }
    if (query || extensions.length) {
      return { action: 'open_file', query, extensions }
    }
  }

  if (/\b(trouve|cherche|recherche|find|search)\b/i.test(content)
    && /\b(fichier|document|pdf|musique|music|morceau|song|audio|vidéo|video|ordinateur|pc)\b/i.test(content)) {
    return {
      action: 'search_local_files',
      query: extractFileQuery(content),
      extensions: findExtensions(content),
    }
  }

  const launch = content.match(
    /^(?:ouvre|ouvrir|lance|démarre|demarre|open|launch)\s+(?:l['’]application\s+)?(.+)$/i,
  )
  if (launch?.[1] && !/\b(dossier|fichier|document|projet|répertoire|repertoire)\b/i.test(launch[1])) {
    const application = cleanQuery(launch[1].split(/\s+et\s+|\s+and\s+/i)[0])
    if (application && !/\byoutube\b/i.test(application)) {
      return { action: 'launch_application', application_query: application }
    }
  }
  return null
}
