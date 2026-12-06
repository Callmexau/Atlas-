export type SavedDirectory = {
  id: string
  name: string
  handle: FileSystemDirectoryHandle
}

export type MusicPreference = {
  key: 'volume' | 'repeat' | 'shuffle' | 'favorites' | 'playlists' | 'lastTrack' | 'lastPosition'
  value: unknown
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
  }
  interface FileSystemDirectoryHandle {
    queryPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
    requestPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  }
}

const DATABASE_NAME = 'atlas-music'
const DATABASE_VERSION = 1

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      database.createObjectStore('directories', { keyPath: 'id' })
      database.createObjectStore('preferences', { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Impossible d’ouvrir la bibliothèque locale.'))
  })
}

async function transact<T>(
  storeName: 'directories' | 'preferences',
  action: (store: IDBObjectStore) => IDBRequest<T>,
  mode: IDBTransactionMode = 'readonly',
): Promise<T> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode)
    const request = action(transaction.objectStore(storeName))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Erreur de persistance de la bibliothèque.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => reject(transaction.error ?? new Error('Erreur de transaction IndexedDB.'))
  })
}

export function getSavedDirectories(): Promise<SavedDirectory[]> {
  return transact('directories', (store) => store.getAll())
}

export function saveDirectory(directory: SavedDirectory): Promise<IDBValidKey> {
  return transact('directories', (store) => store.put(directory), 'readwrite')
}

export function deleteDirectory(id: string): Promise<undefined> {
  return transact('directories', (store) => store.delete(id), 'readwrite')
}

export function getPreference(key: MusicPreference['key']): Promise<MusicPreference | undefined> {
  return transact('preferences', (store) => store.get(key))
}

export function savePreference(preference: MusicPreference): Promise<IDBValidKey> {
  return transact('preferences', (store) => store.put(preference), 'readwrite')
}

export function clearMusicLibrary(): Promise<void> {
  return openDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(['directories', 'preferences'], 'readwrite')
    transaction.objectStore('directories').clear()
    transaction.objectStore('preferences').clear()
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => reject(transaction.error ?? new Error('Impossible d’effacer les données locales.'))
  }))
}

export function isAudioFile(fileName: string): boolean {
  return /\.(mp3|wav|flac|aac|m4a|ogg|oga|opus)$/i.test(fileName)
}

export async function scanDirectory(
  root: SavedDirectory,
  onTrack: (file: File, path: string, handle: FileSystemFileHandle) => Promise<void>,
): Promise<number> {
  let count = 0
  async function visit(directory: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    for await (const [name, handle] of directory.entries()) {
      const path = prefix ? `${prefix}/${name}` : name
      if (handle.kind === 'directory') {
        await visit(handle, path)
      } else if (isAudioFile(name)) {
        const file = await handle.getFile()
        await onTrack(file, `${root.name}/${path}`, handle)
        count += 1
      }
    }
  }
  await visit(root.handle, '')
  return count
}

export async function readAudioTags(file: File): Promise<{
  title: string
  artist: string
  album: string
  genre: string
}> {
  const fallbackTitle = file.name.replace(/\.[^.]+$/, '')
  if (!file.name.toLowerCase().endsWith('.mp3') || file.size < 10) {
    return { title: fallbackTitle, artist: '', album: '', genre: '' }
  }
  const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 2_000_000)).arrayBuffer())
  if (String.fromCharCode(...bytes.slice(0, 3)) !== 'ID3') {
    return { title: fallbackTitle, artist: '', album: '', genre: '' }
  }
  const version = bytes[3]
  if (version < 3 || version > 4) {
    return { title: fallbackTitle, artist: '', album: '', genre: '' }
  }
  const tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f)
  const end = Math.min(bytes.length, 10 + tagSize)
  const tags = { title: fallbackTitle, artist: '', album: '', genre: '' }
  const fields: Record<string, keyof typeof tags> = {
    TIT2: 'title',
    TPE1: 'artist',
    TALB: 'album',
    TCON: 'genre',
  }
  let offset = 10
  while (offset + 10 <= end) {
    const frame = String.fromCharCode(...bytes.slice(offset, offset + 4))
    const size = version === 4
      ? ((bytes[offset + 4] & 0x7f) << 21) | ((bytes[offset + 5] & 0x7f) << 14) | ((bytes[offset + 6] & 0x7f) << 7) | (bytes[offset + 7] & 0x7f)
      : (bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]
    if (!frame.trim() || size <= 0 || offset + 10 + size > end) break
    const field = fields[frame]
    if (field && size > 1) {
      const encoding = bytes[offset + 10]
      const payload = bytes.slice(offset + 11, offset + 10 + size)
      let value = ''
      if (encoding === 1 || encoding === 2) {
        const aligned = encoding === 1 && payload.length % 2 ? payload.slice(0, -1) : payload
        value = new TextDecoder(encoding === 1 ? 'utf-16' : 'utf-16be').decode(aligned)
      } else {
        value = new TextDecoder(encoding === 3 ? 'utf-8' : 'windows-1252').decode(payload)
      }
      if (value.trim()) tags[field] = value.replace(/\0/g, '').trim()
    }
    offset += 10 + size
  }
  return tags
}
