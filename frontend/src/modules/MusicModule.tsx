import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Disc3, FolderOpen, Heart, ListMusic, Music2, Pause, Play, Plus, Radio, RefreshCw, SkipBack, SkipForward, Trash2, Volume2, X } from 'lucide-react'
import {
  clearMusicLibrary,
  deleteDirectory,
  getPreference,
  getSavedDirectories,
  isAudioFile,
  readAudioTags,
  saveDirectory,
  savePreference,
  scanDirectory,
  type SavedDirectory,
} from './musicLibrary'
import type { MusicIntent } from './musicIntent'
import './MusicModule.css'

type MusicTrack = {
  id: string
  rootId?: string
  title: string
  artist: string
  album: string
  genre: string
  path: string
  size: number
  file?: File
  handle?: FileSystemFileHandle
  duration: number
}

type Playlist = { id: string; name: string; trackIds: string[] }
type RepeatMode = 'off' | 'all' | 'one'
type SortMode = 'title' | 'artist' | 'album'

export type MusicModuleHandle = {
  handleIntent: (intent: MusicIntent) => Promise<string>
}

type MusicModuleProps = { active: boolean }

const MUSIC_EXTENSIONS = 'audio/mpeg,audio/wav,audio/flac,audio/aac,audio/mp4,audio/ogg,audio/opus'

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--'
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

function makeTrack(file: File, path: string, rootId?: string, handle?: FileSystemFileHandle): Promise<MusicTrack> {
  return readAudioTags(file).then((tags) => ({
    id: rootId ? `${rootId}:${path}` : `${path}:${file.size}:${file.lastModified}`,
    rootId,
    title: tags.title,
    artist: tags.artist,
    album: tags.album,
    genre: tags.genre,
    path,
    size: file.size,
    file: handle ? undefined : file,
    handle,
    duration: 0,
  }))
}

const MusicModule = forwardRef<MusicModuleHandle, MusicModuleProps>(function MusicModule({ active }, ref) {
  const [tracks, setTracks] = useState<MusicTrack[]>([])
  const [directories, setDirectories] = useState<SavedDirectory[]>([])
  const [blockedDirectories, setBlockedDirectories] = useState<string[]>([])
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentUrl, setCurrentUrl] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(0.75)
  const [repeat, setRepeat] = useState<RepeatMode>('off')
  const [shuffle, setShuffle] = useState(false)
  const [queue, setQueue] = useState<string[]>([])
  const [favorites, setFavorites] = useState<string[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [search, setSearch] = useState('')
  const [genreFilter, setGenreFilter] = useState('')
  const [sort, setSort] = useState<SortMode>('title')
  const [selectedPlaylist, setSelectedPlaylist] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [libraryBusy, setLibraryBusy] = useState(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const activeTrackIdRef = useRef<string | null>(null)
  const filesInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const rootsRef = useRef<SavedDirectory[]>([])
  const positionSaveRef = useRef(0)

  const currentTrack = tracks.find((track) => track.id === playingId) ?? null
  const genres = useMemo(
    () => [...new Set(tracks.map((track) => track.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [tracks],
  )
  const visibleTracks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const playlistIds = selectedPlaylist
      ? new Set(playlists.find((playlist) => playlist.id === selectedPlaylist)?.trackIds ?? [])
      : null
    return tracks
      .filter((track) => !query || `${track.title} ${track.artist} ${track.album} ${track.genre} ${track.path}`.toLocaleLowerCase().includes(query))
      .filter((track) => !genreFilter || track.genre === genreFilter)
      .filter((track) => !playlistIds || playlistIds.has(track.id))
      .sort((a, b) => a[sort].localeCompare(b[sort], undefined, { sensitivity: 'base' }))
  }, [genreFilter, playlists, search, selectedPlaylist, sort, tracks])

  useEffect(() => {
    rootsRef.current = directories
  }, [directories])

  useEffect(() => {
    const input = folderInputRef.current
    input?.setAttribute('webkitdirectory', '')
    input?.setAttribute('directory', '')
  }, [])

  useEffect(() => {
    let cancelled = false
    async function restore() {
      try {
        const [savedRoots, savedVolume, savedRepeat, savedShuffle, savedFavorites, savedPlaylists, lastTrack] = await Promise.all([
          getSavedDirectories(),
          getPreference('volume'),
          getPreference('repeat'),
          getPreference('shuffle'),
          getPreference('favorites'),
          getPreference('playlists'),
          getPreference('lastTrack'),
        ])
        if (cancelled) return
        const currentRoots = savedRoots ?? []
        setDirectories(currentRoots)
        if (typeof savedVolume?.value === 'number') setVolume(Math.min(1, Math.max(0, savedVolume.value)))
        if (savedRepeat?.value === 'off' || savedRepeat?.value === 'all' || savedRepeat?.value === 'one') setRepeat(savedRepeat.value)
        if (typeof savedShuffle?.value === 'boolean') setShuffle(savedShuffle.value)
        if (Array.isArray(savedFavorites?.value)) setFavorites(savedFavorites.value.filter((id): id is string => typeof id === 'string'))
        if (Array.isArray(savedPlaylists?.value)) setPlaylists(savedPlaylists.value as Playlist[])
        const denied: string[] = []
        const restoredTracks: MusicTrack[] = []
        for (const root of currentRoots) {
          if (cancelled) return
          const permission = await root.handle.queryPermission({ mode: 'read' })
          if (permission !== 'granted') {
            denied.push(root.id)
            continue
          }
          await scanDirectory(root, async (file, path, handle) => {
            restoredTracks.push(await makeTrack(file, path, root.id, handle))
          })
        }
        if (!cancelled) {
          setBlockedDirectories(denied)
          setTracks(restoredTracks)
          if (typeof lastTrack?.value === 'string' && restoredTracks.some((track) => track.id === lastTrack.value)) {
            activeTrackIdRef.current = lastTrack.value
            setPlayingId(lastTrack.value)
          }
        }
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'La bibliothèque enregistrée n’a pas pu être restaurée.')
      }
    }
    void restore()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) audio.volume = volume
  }, [volume])

  useEffect(() => {
    if (currentTrack) document.documentElement.dataset.musicPlayerActive = 'true'
    else delete document.documentElement.dataset.musicPlayerActive
    return () => { delete document.documentElement.dataset.musicPlayerActive }
  }, [currentTrack])

  useEffect(() => () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl)
  }, [currentUrl])

  async function scanRoot(root: SavedDirectory) {
    setLibraryBusy(true)
    setError('')
    try {
      const found: MusicTrack[] = []
      const total = await scanDirectory(root, async (file, path, handle) => {
        found.push(await makeTrack(file, path, root.id, handle))
      })
      setTracks((existing) => [...existing.filter((track) => track.rootId !== root.id), ...found])
      setBlockedDirectories((items) => items.filter((id) => id !== root.id))
      setNotice(`${total} morceau${total === 1 ? '' : 'x'} indexé${total === 1 ? '' : 's'} dans « ${root.name} ».`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `Impossible d’actualiser « ${root.name} ».`)
    } finally {
      setLibraryBusy(false)
    }
  }

  async function addDirectory() {
    setError('')
    if (!window.showDirectoryPicker) {
      folderInputRef.current?.click()
      return
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'read' })
      const permission = await handle.requestPermission({ mode: 'read' })
      if (permission !== 'granted') {
        setError('L’accès au dossier n’a pas été accordé.')
        return
      }
      const root: SavedDirectory = { id: crypto.randomUUID(), name: handle.name, handle }
      await saveDirectory(root)
      setDirectories((items) => [...items, root])
      await scanRoot(root)
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return
      setError(caught instanceof Error ? caught.message : 'Impossible d’ouvrir le dossier sélectionné.')
    }
  }

  async function grantDirectoryAccess(root: SavedDirectory) {
    try {
      const permission = await root.handle.requestPermission({ mode: 'read' })
      if (permission !== 'granted') {
        setError(`L’accès à « ${root.name} » reste refusé.`)
        return
      }
      await scanRoot(root)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Impossible de restaurer cet accès.')
    }
  }

  async function importSelectedFiles(event: ChangeEvent<HTMLInputElement>, fromFolder: boolean) {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    const audioFiles = selected.filter((file) => isAudioFile(file.name))
    if (!audioFiles.length) {
      setError('Aucun fichier audio pris en charge dans la sélection.')
      return
    }
    setError('')
    setLibraryBusy(true)
    try {
      const imported = await Promise.all(audioFiles.map((file) => makeTrack(
        file,
        fromFolder ? (file.webkitRelativePath || file.name) : file.name,
      )))
      setTracks((existing) => [...existing.filter((track) => !imported.some((item) => item.id === track.id)), ...imported])
      setNotice(`${imported.length} fichier${imported.length === 1 ? '' : 's'} ajouté${imported.length === 1 ? '' : 's'} pour cette session.`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Impossible d’indexer les fichiers choisis.')
    } finally {
      setLibraryBusy(false)
    }
  }

  async function playTrack(track: MusicTrack, resume = false): Promise<boolean> {
    try {
      const audio = audioRef.current
      if (!audio) throw new Error('Le lecteur audio n’est pas disponible.')
      const file = track.handle ? await track.handle.getFile() : track.file
      if (!file) throw new Error('Ce fichier a quitté la session. Réimportez-le ou actualisez le dossier.')
      const savedPosition = resume ? await getPreference('lastPosition') : undefined
      const resumePosition = typeof savedPosition?.value === 'number' && savedPosition.value > 0
        ? savedPosition.value
        : null
      const nextUrl = URL.createObjectURL(file)
      if (currentUrl) URL.revokeObjectURL(currentUrl)
      setCurrentUrl(nextUrl)
      activeTrackIdRef.current = track.id
      setDuration(0)
      const metadataReady = resumePosition !== null
        ? new Promise<void>((resolve, reject) => {
          audio.addEventListener('loadedmetadata', () => resolve(), { once: true })
          audio.addEventListener('error', () => reject(new Error('Les métadonnées audio n’ont pas pu être lues.')), { once: true })
        })
        : Promise.resolve()
      audio.src = nextUrl
      audio.load()
      if (metadataReady && resumePosition !== null) {
        await metadataReady
        audio.currentTime = resumePosition
      }
      await audio.play()
      setPlayingId(track.id)
      setIsPlaying(true)
      setCurrentTime(audio.currentTime)
      setTracks((items) => items.map((item) => item.id === track.id
        ? { ...item, duration: Number.isFinite(audio.duration) ? audio.duration : item.duration }
        : item))
      setError('')
      setNotice('')
      await savePreference({ key: 'lastTrack', value: track.id })
      return true
    } catch (caught) {
      setError(caught instanceof Error ? `Lecture impossible : ${caught.message}` : 'Lecture impossible pour ce format ou ce fichier.')
      return false
    }
  }

  function nextTrackId(): string | null {
    if (queue.length) return queue[0]
    if (!tracks.length) return null
    if (shuffle) {
      const candidates = tracks.filter((track) => track.id !== playingId)
      return candidates[Math.floor(Math.random() * candidates.length)]?.id ?? playingId
    }
    const index = tracks.findIndex((track) => track.id === playingId)
    if (index >= 0 && index < tracks.length - 1) return tracks[index + 1].id
    if (repeat === 'all') return tracks[0].id
    return null
  }

  async function skipNext() {
    const id = nextTrackId()
    if (!id) {
      setIsPlaying(false)
      return
    }
    const track = tracks.find((item) => item.id === id)
    if (track && await playTrack(track)) {
      setQueue((items) => items[0] === id ? items.slice(1) : items)
    }
  }

  async function skipPrevious() {
    if (currentTime > 3 && audioRef.current) {
      audioRef.current.currentTime = 0
      return
    }
    const index = tracks.findIndex((track) => track.id === playingId)
    if (index > 0) await playTrack(tracks[index - 1])
  }

  function togglePlayback() {
    const audio = audioRef.current
    if (!audio) return
    if (!isPlaying && currentTrack) {
      if (!audio.currentSrc) {
        void playTrack(currentTrack, true)
        return
      }
      void audio.play().then(() => {
        setIsPlaying(true)
        setError('')
      }).catch((caught: unknown) => {
        setError(caught instanceof Error ? `Reprise impossible : ${caught.message}` : 'Reprise impossible.')
      })
    } else {
      audio.pause()
      setIsPlaying(false)
    }
  }

  function toggleFavorite(trackId: string) {
    const next = favorites.includes(trackId) ? favorites.filter((id) => id !== trackId) : [...favorites, trackId]
    setFavorites(next)
    void savePreference({ key: 'favorites', value: next }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'Impossible de sauvegarder les favoris.')
    })
  }

  function createPlaylist() {
    const name = window.prompt('Nom de la playlist')
    if (!name?.trim()) return
    const playlist: Playlist = { id: crypto.randomUUID(), name: name.trim(), trackIds: visibleTracks.map((track) => track.id) }
    const next = [...playlists, playlist]
    setPlaylists(next)
    setSelectedPlaylist(playlist.id)
    void savePreference({ key: 'playlists', value: next }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'Impossible d’enregistrer la playlist.')
    })
  }

  async function removeDirectory(root: SavedDirectory) {
    setDirectories((items) => items.filter((item) => item.id !== root.id))
    setTracks((items) => items.filter((track) => track.rootId !== root.id))
    setBlockedDirectories((items) => items.filter((id) => id !== root.id))
    try {
      await deleteDirectory(root.id)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Impossible de retirer ce dossier de la bibliothèque.')
    }
  }

  async function forgetLibrary() {
    if (!window.confirm('Retirer les dossiers et préférences enregistrés par A.T.L.A.S. ? Les permissions accordées au navigateur restent gérées par celui-ci.')) return
    try {
      await clearMusicLibrary()
      setDirectories([])
      setBlockedDirectories([])
      setTracks([])
      setFavorites([])
      setPlaylists([])
      setQueue([])
      setPlayingId(null)
      setIsPlaying(false)
      activeTrackIdRef.current = null
      setCurrentTime(0)
      setCurrentUrl('')
      setNotice('Références locales et préférences supprimées. Les permissions du navigateur peuvent être gérées dans ses paramètres.')
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
        audioRef.current.load()
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Impossible d’effacer les données locales.')
    }
  }

  useImperativeHandle(ref, () => ({
    async handleIntent(intent: MusicIntent): Promise<string> {
      if (intent.action === 'pause') {
        if (!audioRef.current || audioRef.current.paused) return 'Le lecteur ne joue aucun morceau à mettre en pause.'
        audioRef.current.pause()
        return 'Lecture mise en pause.'
      }
      if (intent.action === 'resume') {
        if (!currentTrack || !audioRef.current) return 'Aucun morceau n’est prêt à reprendre.'
        if (!audioRef.current.currentSrc) {
          return await playTrack(currentTrack, true)
            ? `Lecture reprise : ${currentTrack.title}.`
            : 'La reprise de la lecture a échoué.'
        }
        try {
          if (audioRef.current.ended) audioRef.current.currentTime = 0
          await audioRef.current.play()
          return `Lecture reprise : ${currentTrack.title}.`
        } catch {
          return 'Le navigateur n’a pas pu reprendre la lecture. Utilisez la commande Lecture du mini-lecteur.'
        }
      }
      if (intent.action === 'next') {
        const id = nextTrackId()
        if (!id) return 'Aucun morceau suivant n’est disponible dans la bibliothèque ou la file.'
        const target = tracks.find((track) => track.id === id)
        if (!target || !await playTrack(target)) return 'Le morceau suivant n’a pas pu être lu.'
        setQueue((items) => items[0] === id ? items.slice(1) : items)
        return `Lecture du morceau suivant : ${target.title}.`
      }
      if (intent.action === 'previous') {
        if (!playingId || tracks.findIndex((track) => track.id === playingId) <= 0) return 'Aucun morceau précédent n’est disponible.'
        const target = tracks[tracks.findIndex((track) => track.id === playingId) - 1]
        if (currentTime > 3 && audioRef.current) {
          audioRef.current.currentTime = 0
          return `Le morceau actuel « ${currentTrack?.title ?? 'morceau'} » a été relancé.`
        }
        if (!await playTrack(target)) return 'Le morceau précédent n’a pas pu être lu.'
        return `Lecture du morceau précédent : ${target.title}.`
      }
      if (intent.action === 'stop') {
        if (!audioRef.current || !currentTrack) return 'Aucun morceau n’est en cours de lecture.'
        audioRef.current.pause()
        audioRef.current.currentTime = 0
        setIsPlaying(false)
        return 'Lecture arrêtée.'
      }
      if (intent.action === 'create_playlist') {
        const selectedTracks = intent.source === 'favorites'
          ? tracks.filter((track) => favorites.includes(track.id))
          : tracks
        if (!selectedTracks.length) {
          return intent.source === 'favorites'
            ? 'Aucun morceau favori n’est enregistré pour créer cette playlist.'
            : 'La bibliothèque locale est vide. Importez des morceaux avant de créer une playlist.'
        }
        const name = intent.source === 'favorites' ? 'Morceaux favoris' : 'Ma playlist'
        const playlist: Playlist = { id: crypto.randomUUID(), name, trackIds: selectedTracks.map((track) => track.id) }
        const next = [...playlists, playlist]
        setPlaylists(next)
        setSelectedPlaylist(playlist.id)
        try {
          await savePreference({ key: 'playlists', value: next })
          return `Playlist « ${name} » créée avec ${selectedTracks.length} morceau${selectedTracks.length === 1 ? '' : 'x'}.`
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : 'La playlist n’a pas pu être sauvegardée.')
          return 'La playlist a été préparée, mais sa sauvegarde locale a échoué.'
        }
      }
      if (intent.action !== 'play') return 'Cette commande MUSIC n’est pas prise en charge.'
      const match = intent.query
        ? tracks.find((track) => `${track.title} ${track.artist} ${track.album} ${track.genre}`.toLocaleLowerCase().includes(intent.query?.toLocaleLowerCase() ?? ''))
        : currentTrack ?? tracks[0]
      if (!match) return tracks.length
        ? `Aucun morceau correspondant à « ${intent.query ?? 'la demande'} » n’a été trouvé.`
        : 'La bibliothèque locale est vide. Sélectionnez d’abord un dossier ou des fichiers dans A.T.L.A.S. MUSIC.'
      return await playTrack(match)
        ? `Lecture lancée : ${match.title}${match.artist ? ` — ${match.artist}` : ''}.`
        : `La lecture de « ${match.title} » a échoué. Vérifiez le format et les permissions du fichier.`
    },
  }))

  function renderMiniPlayer() {
    if (!currentTrack) return null
    return (
      <section className="music-mini-player" aria-label="Mini-lecteur A.T.L.A.S. MUSIC">
        <div className="music-mini-track">
          <Disc3 size={20} aria-hidden="true" />
          <div><strong>{currentTrack.title}</strong><span>{currentTrack.artist || currentTrack.album || currentTrack.path}</span></div>
        </div>
        <div className="music-mini-controls">
          <button type="button" aria-label="Morceau précédent" title="Morceau précédent" onClick={() => void skipPrevious()}><SkipBack /></button>
          <button type="button" className="music-play-button" aria-label={isPlaying ? 'Mettre en pause' : 'Lire'} title={isPlaying ? 'Mettre en pause' : 'Lire'} onClick={togglePlayback}>
            {isPlaying ? <Pause /> : <Play />}
          </button>
          <button type="button" aria-label="Morceau suivant" title="Morceau suivant" onClick={() => void skipNext()}><SkipForward /></button>
        </div>
        <div className="music-mini-progress">
          <span>{formatDuration(currentTime)}</span>
          <input type="range" min="0" max={duration || 0} step="1" value={Math.min(currentTime, duration || 0)} aria-label="Progression du morceau" onChange={(event) => {
            const value = Number(event.target.value)
            if (audioRef.current) audioRef.current.currentTime = value
            setCurrentTime(value)
          }} />
          <span>{formatDuration(duration)}</span>
        </div>
        <label className="music-volume-control"><Volume2 size={16} aria-hidden="true" /><input type="range" min="0" max="1" step="0.01" value={volume} aria-label="Volume" onChange={(event) => {
          const next = Number(event.target.value)
          setVolume(next)
          void savePreference({ key: 'volume', value: next }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Impossible de sauvegarder le volume.'))
        }} /></label>
      </section>
    )
  }

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(event) => {
          const audio = event.currentTarget
          setCurrentTime(audio.currentTime)
          if (audio.currentTime - positionSaveRef.current >= 5 && playingId) {
            positionSaveRef.current = audio.currentTime
            void savePreference({ key: 'lastPosition', value: audio.currentTime }).catch((caught: unknown) => {
              setError(caught instanceof Error ? caught.message : 'Impossible de sauvegarder la progression.')
            })
          }
        }}
        onLoadedMetadata={(event) => {
          const actualDuration = event.currentTarget.duration
          const nextDuration = Number.isFinite(actualDuration) ? actualDuration : 0
          const trackId = activeTrackIdRef.current
          setDuration(nextDuration)
          if (trackId) setTracks((items) => items.map((track) => track.id === trackId ? { ...track, duration: nextDuration } : track))
        }}
        onPlay={() => { setIsPlaying(true); setNotice('') }}
        onPause={() => { setIsPlaying(false); setCurrentTime(audioRef.current?.currentTime ?? 0) }}
        onEnded={() => {
          if (repeat === 'one' && currentTrack) {
            audioRef.current?.play().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'La répétition a échoué.'))
          } else {
            void skipNext()
          }
        }}
        onError={() => {
          const mediaError = audioRef.current?.error
          if (mediaError) setError(`Format ou fichier audio non pris en charge (code ${mediaError.code}).`)
        }}
      />
      {active ? (
        <section className="page-view music-page">
          <header className="module-heading">
            <div><span className="module-kicker"><Music2 size={16} aria-hidden="true" /> A.T.L.A.S. · MODULE LOCAL</span><h1>MUSIC</h1><p>Votre bibliothèque reste dans ce navigateur et n’est pas envoyée à un service externe.</p></div>
            <div className="music-import-actions">
              <button type="button" onClick={() => void addDirectory()} disabled={libraryBusy}><FolderOpen size={17} /> Ajouter un dossier</button>
              <button type="button" onClick={() => filesInputRef.current?.click()} disabled={libraryBusy}><Plus size={17} /> Ajouter des fichiers</button>
              {directories.length > 0 && <button type="button" onClick={() => directories.forEach((root) => void scanRoot(root))} disabled={libraryBusy}><RefreshCw size={17} /> Actualiser</button>}
              <input ref={filesInputRef} className="music-hidden-input" type="file" accept={MUSIC_EXTENSIONS} multiple aria-label="Choisir des fichiers audio" onChange={(event) => void importSelectedFiles(event, false)} />
              <input ref={folderInputRef} className="music-hidden-input" type="file" accept={MUSIC_EXTENSIONS} multiple aria-label="Choisir un dossier audio" onChange={(event) => void importSelectedFiles(event, true)} />
            </div>
          </header>
          <p className="music-notice"><strong>Accès explicite :</strong> seuls les fichiers ou dossiers sélectionnés sont indexés. Le navigateur peut mémoriser les accès aux dossiers; les fichiers ajoutés par sélection classique restent disponibles jusqu’à fermeture ou actualisation de la session.</p>
          {error && <p className="music-message error" role="alert">{error}</p>}
          {notice && <p className="music-message" role="status">{notice}</p>}
          {blockedDirectories.map((id) => {
            const root = directories.find((directory) => directory.id === id)
            if (!root) return null
            return <p className="music-permission" key={id}>Autorisation requise pour « {root.name} » <button type="button" onClick={() => void grantDirectoryAccess(root)}>Autoriser à nouveau</button></p>
          })}
          <div className="music-library-layout">
            <section className="music-library-panel">
              <div className="music-library-toolbar">
                <label className="music-search"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un morceau, artiste, album…" aria-label="Rechercher dans la bibliothèque" /></label>
                <select value={genreFilter} onChange={(event) => setGenreFilter(event.target.value)} aria-label="Filtrer par genre">
                  <option value="">Tous les genres</option>
                  {genres.map((genre) => <option key={genre} value={genre}>{genre}</option>)}
                </select>
                <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)} aria-label="Trier la bibliothèque">
                  <option value="title">Titre</option><option value="artist">Artiste</option><option value="album">Album</option>
                </select>
                <select value={selectedPlaylist} onChange={(event) => setSelectedPlaylist(event.target.value)} aria-label="Choisir une playlist">
                  <option value="">Toute la bibliothèque</option>
                  <option value="favorites">Favoris</option>
                  {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
                </select>
                <button type="button" onClick={createPlaylist} disabled={!visibleTracks.length}><ListMusic size={17} /> Créer une playlist</button>
              </div>
              {selectedPlaylist === 'favorites' ? (
                <div className="music-track-list">
                  {tracks.filter((track) => favorites.includes(track.id)).map((track) => (
                    <TrackRow key={track.id} track={track} isPlaying={playingId === track.id} isFavorite onPlay={() => void playTrack(track)} onFavorite={() => toggleFavorite(track.id)} onQueue={() => setQueue((items) => [...items, track.id])} />
                  ))}
                  {!tracks.some((track) => favorites.includes(track.id)) && <p className="music-empty">Ajoutez des favoris avec l’icône en forme de cœur.</p>}
                </div>
              ) : visibleTracks.length ? (
                <div className="music-track-list">
                  {visibleTracks.map((track) => (
                    <TrackRow key={track.id} track={track} isPlaying={playingId === track.id} isFavorite={favorites.includes(track.id)} onPlay={() => void playTrack(track)} onFavorite={() => toggleFavorite(track.id)} onQueue={() => setQueue((items) => [...items, track.id])} />
                  ))}
                </div>
              ) : <div className="music-empty"><Disc3 size={28} /><p>{tracks.length ? 'Aucun morceau ne correspond aux filtres.' : 'Sélectionnez un dossier ou des fichiers audio pour commencer.'}</p></div>}
            </section>
            <aside className="music-side-panel">
              <h2>File d’attente <span>{queue.length}</span></h2>
              {queue.length ? queue.map((id, index) => {
                const track = tracks.find((item) => item.id === id)
                return track ? <div className="music-queue-row" key={`${id}-${index}`}><span>{track.title}</span><button type="button" aria-label={`Retirer ${track.title} de la file`} onClick={() => setQueue((items) => items.filter((_, itemIndex) => itemIndex !== index))}><X size={15} /></button></div> : null
              }) : <p>Aucun morceau en attente.</p>}
              <div className="music-settings-row">
                <button type="button" aria-pressed={shuffle} className={shuffle ? 'selected' : ''} onClick={() => {
                  const next = !shuffle
                  setShuffle(next)
                  void savePreference({ key: 'shuffle', value: next }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Impossible de sauvegarder le mode aléatoire.'))
                }}><RefreshCw size={16} /> Aléatoire</button>
                <button type="button" aria-pressed={repeat !== 'off'} className={repeat !== 'off' ? 'selected' : ''} onClick={() => {
                  const next: RepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'
                  setRepeat(next)
                  void savePreference({ key: 'repeat', value: next }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Impossible de sauvegarder le mode répétition.'))
                }}>Répétition : {repeat === 'off' ? 'désactivée' : repeat === 'all' ? 'tout' : 'morceau'}</button>
              </div>
              <div className="music-root-list">
                <h3>Dossiers autorisés</h3>
                {directories.length ? directories.map((root) => (
                  <div key={root.id}><span>{root.name}</span><button type="button" aria-label={`Retirer le dossier ${root.name}`} title="Retirer ce dossier de la bibliothèque" onClick={() => void removeDirectory(root)}><Trash2 size={15} /></button></div>
                )) : <p>Aucun dossier mémorisé.</p>}
              </div>
              <p className="music-format-note">MP3, WAV, FLAC, AAC, M4A et OGG sont indexés par extension; la lecture dépend des codecs du navigateur. Les balises ID3 (MP3) sont lues, les pochettes et autres métadonnées peuvent ne pas être disponibles.</p>
              <button className="music-forget-button" type="button" onClick={() => void forgetLibrary()}>Effacer l’index et les préférences</button>
            </aside>
          </div>
        </section>
      ) : renderMiniPlayer()}
      {active && renderMiniPlayer()}
    </>
  )
})

function TrackRow({
  track,
  isPlaying,
  isFavorite,
  onPlay,
  onFavorite,
  onQueue,
}: {
  track: MusicTrack
  isPlaying: boolean
  isFavorite: boolean
  onPlay: () => void
  onFavorite: () => void
  onQueue: () => void
}) {
  return (
    <article className={`music-track-row ${isPlaying ? 'active' : ''}`}>
      <button className="music-track-main" type="button" onClick={onPlay}>
        <span className="music-track-play">{isPlaying ? <Radio size={17} /> : <Play size={17} />}</span>
        <span className="music-track-copy"><strong>{track.title}</strong><small>{track.artist || 'Artiste inconnu'}{track.album ? ` · ${track.album}` : ''}</small><small className="music-track-path">{track.path}</small></span>
        <span className="music-track-duration">{formatDuration(track.duration)}</span>
      </button>
      <button type="button" className={`music-icon-button ${isFavorite ? 'favorited' : ''}`} aria-label={isFavorite ? `Retirer ${track.title} des favoris` : `Ajouter ${track.title} aux favoris`} aria-pressed={isFavorite} title={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={onFavorite}><Heart size={17} /></button>
      <button type="button" className="music-icon-button" aria-label={`Ajouter ${track.title} à la file`} title="Ajouter à la file" onClick={onQueue}><Plus size={17} /></button>
    </article>
  )
}

export default MusicModule
