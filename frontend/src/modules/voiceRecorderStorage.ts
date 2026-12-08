export type RecorderDraft = {
  id: string
  title: string
  category: string
  tags: string[]
  transcript: string
  summary: string
  participantConsent: boolean
  mimeType: string
  durationMs: number
  createdAt: string
  state: 'recording' | 'ready_to_upload'
}

type StoredChunk = {
  recordingId: string
  index: number
  data: Blob
}

const DATABASE_NAME = 'atlas-voice-recorder'
const DATABASE_VERSION = 1

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('Le stockage local IndexedDB est indisponible.'))
      return
    }
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('drafts')) {
        database.createObjectStore('drafts', { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains('chunks')) {
        const chunks = database.createObjectStore('chunks', {
          keyPath: ['recordingId', 'index'],
        })
        chunks.createIndex('recordingId', 'recordingId', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Ouverture du stockage local échouée.'))
    request.onblocked = () => reject(new Error('Le stockage vocal local est bloqué par un autre onglet.'))
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error || new Error('Écriture IndexedDB échouée.'))
    transaction.onabort = () => reject(transaction.error || new Error('Écriture IndexedDB annulée.'))
  })
}

export async function saveDraft(draft: RecorderDraft): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction('drafts', 'readwrite')
  transaction.objectStore('drafts').put(draft)
  await transactionComplete(transaction)
  database.close()
}

export async function saveChunk(recordingId: string, index: number, data: Blob): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction('chunks', 'readwrite')
  transaction.objectStore('chunks').put({ recordingId, index, data } satisfies StoredChunk)
  await transactionComplete(transaction)
  database.close()
}

export async function listDrafts(): Promise<RecorderDraft[]> {
  const database = await openDatabase()
  const request = database.transaction('drafts', 'readonly').objectStore('drafts').getAll()
  const drafts = await new Promise<RecorderDraft[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as RecorderDraft[])
    request.onerror = () => reject(request.error || new Error('Lecture des brouillons vocaux échouée.'))
  })
  database.close()
  return drafts
}

export async function loadDraftAudio(recordingId: string): Promise<Blob> {
  const database = await openDatabase()
  const request = database
    .transaction('chunks', 'readonly')
    .objectStore('chunks')
    .index('recordingId')
    .getAll(recordingId)
  const chunks = await new Promise<StoredChunk[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as StoredChunk[])
    request.onerror = () => reject(request.error || new Error('Lecture des fragments audio échouée.'))
  })
  database.close()
  chunks.sort((left, right) => left.index - right.index)
  return new Blob(chunks.map((chunk) => chunk.data), {
    type: chunks[0]?.data.type || 'audio/webm',
  })
}

export async function deleteDraft(recordingId: string): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(['drafts', 'chunks'], 'readwrite')
  transaction.objectStore('drafts').delete(recordingId)
  const cursorRequest = transaction
    .objectStore('chunks')
    .index('recordingId')
    .openCursor(recordingId)
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result
    if (cursor) {
      cursor.delete()
      cursor.continue()
    }
  }
  await transactionComplete(transaction)
  database.close()
}
