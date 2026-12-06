import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react'
import { Activity, ExternalLink, FolderOpen, Play, RefreshCw, Search, ShieldCheck, ShieldOff } from 'lucide-react'
import './DesktopModule.css'

const API = 'http://127.0.0.1:8000'
const EXTENSION_GROUPS = [
  { label: 'Audio', values: ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg'] },
  { label: 'Vidéo', values: ['.mp4', '.mkv', '.avi', '.mov', '.webm'] },
  { label: 'Documents', values: ['.pdf', '.doc', '.docx', '.txt'] },
] as const

type DesktopApplication = {
  id: string
  name: string
  kind: 'shortcut' | 'executable'
  allowed: boolean
  permission_id: number | null
}
type DesktopFolder = { id: number; path: string }
type DesktopProcess = { process_id: number; application: string }
type DesktopHistoryEntry = {
  id: string
  action: string
  target: string
  status: string
  detail: string
  created_at: string
}
type DesktopStatus = {
  supported: boolean
  platform: string
  message: string
  applications: DesktopApplication[]
  folders: DesktopFolder[]
  processes: DesktopProcess[]
  emergency_stop: boolean
}
type DesktopFile = {
  id: string
  name: string
  relative_path: string
  extension: string
  size: number
}
type DesktopActionResult = {
  status: 'completed' | 'confirmation_required' | 'cancelled'
  request_id?: string
  detail: string
  files?: DesktopFile[]
}
export type DesktopModuleHandle = { activate: () => Promise<void> }

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: 'include',
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof body === 'object' && body !== null && 'detail' in body
      ? String(body.detail)
      : 'Erreur réseau DESKTOP.'
    throw new Error(detail)
  }
  return body as T
}

function jsonOptions(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }
}

const DesktopModule = forwardRef<DesktopModuleHandle, { active: boolean }>(
  function DesktopModule({ active }, ref) {
  const [status, setStatus] = useState<DesktopStatus | null>(null)
  const [history, setHistory] = useState<DesktopHistoryEntry[]>([])
  const [appSearch, setAppSearch] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [selectedFolder, setSelectedFolder] = useState('')
  const [fileQuery, setFileQuery] = useState('')
  const [extensions, setExtensions] = useState<string[]>([])
  const [files, setFiles] = useState<DesktopFile[]>([])
  const [fileApplication, setFileApplication] = useState('')
  const [selectedBrowser, setSelectedBrowser] = useState('')
  const [url, setUrl] = useState('')
  const [youtubeQuery, setYoutubeQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const [nextStatus, nextHistory] = await Promise.all([
      api<DesktopStatus>('/api/desktop/status'),
      api<DesktopHistoryEntry[]>('/api/desktop/history'),
    ])
    setStatus(nextStatus)
    setHistory(nextHistory)
  }, [])
  useImperativeHandle(ref, () => ({
    activate: async () => {
      setBusy(true)
      setError('')
      try {
        await refresh()
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'DESKTOP est inaccessible.')
      } finally {
        setBusy(false)
      }
    },
  }), [refresh])

  const filteredApplications = useMemo(() => {
    const query = appSearch.trim().toLocaleLowerCase()
    return (status?.applications ?? []).filter((application) => (
      !query || application.name.toLocaleLowerCase().includes(query)
    ))
  }, [appSearch, status?.applications])
  const allowedApplications = status?.applications.filter((application) => application.allowed) ?? []
  const activeFolder = status?.folders.some((folder) => String(folder.id) === selectedFolder)
    ? selectedFolder
    : String(status?.folders[0]?.id ?? '')
  const allowedBrowsers = allowedApplications.filter((application) => (
    /chrome|firefox|edge|brave|opera|vivaldi/i.test(application.name)
  ))

  async function runAction(payload: Record<string, unknown>, confirmLabel?: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let result = await api<DesktopActionResult>(
        '/api/desktop/actions',
        jsonOptions('POST', payload),
      )
      if (result.status === 'confirmation_required' && result.request_id) {
        if (!window.confirm(confirmLabel ?? result.detail)) {
          await api(
            `/api/desktop/actions/${encodeURIComponent(result.request_id)}/cancel`,
            jsonOptions('POST'),
          )
          setNotice('Action annulée avant exécution.')
          await refresh()
          return
        }
        result = await api<DesktopActionResult>(
          `/api/desktop/actions/${encodeURIComponent(result.request_id)}/confirm`,
          jsonOptions('POST'),
        )
      }
      setNotice(result.detail)
      if (result.files) setFiles(result.files)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Action DESKTOP échouée.')
    } finally {
      setBusy(false)
    }
  }

  async function changePermission(path: string, options: RequestInit) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api(path, options)
      await refresh()
      setNotice('Permission mise à jour.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Permission non modifiée.')
    } finally {
      setBusy(false)
    }
  }

  function toggleExtension(extension: string) {
    setExtensions((current) => current.includes(extension)
      ? current.filter((value) => value !== extension)
      : [...current, extension])
  }

  return (
    <main className="desktop-page" hidden={!active}>
      <header className="module-heading desktop-heading">
        <div>
          <span className="module-kicker"><Activity size={15} /> A.T.L.A.S. · CONTRÔLE LOCAL</span>
          <h1>DESKTOP CONTROL</h1>
          <p>Les actions système sont exécutées uniquement sur ce PC, après authentification et contrôle SENTINEL.</p>
        </div>
        <button type="button" onClick={() => { void refresh().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Actualisation échouée.')) }} disabled={busy}>
          <RefreshCw size={15} /> Actualiser
        </button>
      </header>

      {error && <p className="desktop-message error" role="alert">{error}</p>}
      {notice && <p className="desktop-message" role="status">{notice}</p>}
      {!status ? (
        <p className="desktop-message">Chargement des capacités du PC…</p>
      ) : (
        <>
          <p className={`desktop-system-state ${status.supported ? '' : 'unsupported'}`}>
            <ShieldCheck size={17} /> {status.message}
            {status.emergency_stop && <strong> · Arrêt d’urgence SENTINEL actif : les actions sont bloquées.</strong>}
          </p>

          <div className="desktop-grid">
            <section className="desktop-panel">
              <h2>Applications installées</h2>
              <p>Autorisez uniquement les applications que CORE pourra lancer. Les arguments arbitraires ne sont jamais acceptés.</p>
              <label className="desktop-search">
                <Search size={16} aria-hidden="true" />
                <input value={appSearch} onChange={(event) => setAppSearch(event.target.value)} placeholder="Filtrer les applications détectées…" />
              </label>
              <div className="desktop-app-list">
                {filteredApplications.map((application) => (
                  <article key={application.id} className="desktop-app-row">
                    <div><strong>{application.name}</strong><small>{application.kind === 'shortcut' ? 'Raccourci du menu Démarrer' : 'Exécutable enregistré'}</small></div>
                    <div className="desktop-app-actions">
                      {application.allowed ? (
                        <>
                          <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void runAction({ action: 'launch_application', application_id: application.id }) }}>Ouvrir</button>
                          <button type="button" className="desktop-revoke" disabled={busy || status.emergency_stop || !application.permission_id} aria-label={`Révoquer ${application.name}`} onClick={() => { void changePermission(`/api/desktop/permissions/${application.permission_id}`, { method: 'DELETE' }) }}><ShieldOff size={15} /></button>
                        </>
                      ) : (
                        <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void changePermission('/api/desktop/permissions/applications', jsonOptions('POST', { application_id: application.id })) }}>Autoriser</button>
                      )}
                    </div>
                  </article>
                ))}
                {filteredApplications.length === 0 && <p className="desktop-empty">Aucune application détectée pour ce filtre.</p>}
              </div>
            </section>

            <section className="desktop-panel">
              <h2>Dossiers accessibles</h2>
              <p>Ajoutez un chemin précis. Les racines de disque, les liens et les dossiers parents du profil sont refusés.</p>
              <form className="desktop-folder-form" onSubmit={(event) => {
                event.preventDefault()
                void changePermission('/api/desktop/permissions/folders', jsonOptions('POST', { path: folderPath }))
                setFolderPath('')
              }}>
                <input value={folderPath} onChange={(event) => setFolderPath(event.target.value)} placeholder={'C:\\Users\\vous\\Music'} aria-label="Chemin du dossier à autoriser" />
                <button type="submit" disabled={busy || status.emergency_stop || !folderPath.trim()}><FolderOpen size={15} /> Autoriser</button>
              </form>
              <div className="desktop-root-list">
                {status.folders.map((folder) => (
                  <article key={folder.id}>
                    <code>{folder.path}</code>
                    <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void runAction({ action: 'open_folder', folder_id: folder.id }) }}>Ouvrir</button>
                    <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void changePermission(`/api/desktop/permissions/${folder.id}`, { method: 'DELETE' }) }}>Révoquer</button>
                  </article>
                ))}
                {status.folders.length === 0 && <p className="desktop-empty">Aucun dossier n’est autorisé. Aucun parcours du disque n’est effectué.</p>}
              </div>
              <div className="desktop-search-files">
                <h3>Rechercher des fichiers</h3>
                <div className="desktop-file-search-row">
                  <input value={fileQuery} onChange={(event) => setFileQuery(event.target.value)} placeholder="Nom de fichier (facultatif avec un type)" aria-label="Nom de fichier à rechercher" />
                  <select value={activeFolder} onChange={(event) => setSelectedFolder(event.target.value)} aria-label="Dossier de recherche">
                    <option value="">Tous les dossiers autorisés</option>
                    {status.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.path}</option>)}
                  </select>
                </div>
                <div className="desktop-extension-groups">
                  {EXTENSION_GROUPS.map((group) => (
                    <fieldset key={group.label}>
                      <legend>{group.label}</legend>
                      {group.values.map((extension) => (
                        <label key={extension}><input type="checkbox" checked={extensions.includes(extension)} onChange={() => toggleExtension(extension)} />{extension}</label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                <button type="button" disabled={busy || status.emergency_stop || !status.folders.length || (!fileQuery.trim() && !extensions.length)} onClick={() => { void runAction({ action: 'search_local_files', query: fileQuery, extensions, folder_id: activeFolder ? Number(activeFolder) : null }) }}>
                  <Search size={15} /> Rechercher dans les dossiers autorisés
                </button>
                <label className="desktop-app-choice">Ouvrir avec
                  <select value={fileApplication} onChange={(event) => setFileApplication(event.target.value)}>
                    <option value="">Application associée</option>
                    {allowedApplications.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
                  </select>
                </label>
                <div className="desktop-file-list">
                  {files.map((file) => (
                    <article key={file.id}>
                      <div><strong>{file.name}</strong><small>{file.relative_path} · {Math.ceil(file.size / 1024)} Ko</small></div>
                      <div>
                        <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void runAction({ action: 'open_file', file_id: file.id, ...(fileApplication ? { application_id: fileApplication } : {}) }) }}><ExternalLink size={14} /> Ouvrir</button>
                        {['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.mp4', '.mkv', '.avi', '.mov', '.webm'].includes(file.extension) && (
                          <button type="button" disabled={busy || status.emergency_stop} onClick={() => { void runAction({ action: 'play_media', file_id: file.id, ...(fileApplication ? { application_id: fileApplication } : {}) }) }}><Play size={14} /> Lire</button>
                        )}
                      </div>
                    </article>
                  ))}
                  {files.length === 0 && <p className="desktop-empty">Les résultats apparaîtront ici. La lecture audio/vidéo n’est pas déclarée confirmée par Windows.</p>}
                </div>
              </div>
            </section>

            <section className="desktop-panel">
              <h2>Navigateur</h2>
              <p>Ouvre une URL HTTP(S) publique ou prépare une recherche YouTube. Le chargement de la page ou de la vidéo n’est pas suivi.</p>
              <label className="desktop-app-choice">Navigateur
                <select value={selectedBrowser} onChange={(event) => setSelectedBrowser(event.target.value)}>
                  <option value="">Navigateur par défaut</option>
                  {allowedBrowsers.map((application) => <option key={application.id} value={application.id}>{application.name}</option>)}
                </select>
              </label>
              <form className="desktop-browser-form" onSubmit={(event) => {
                event.preventDefault()
                void runAction({ action: 'open_url', url, ...(selectedBrowser ? { browser_id: selectedBrowser } : {}) })
              }}>
                <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com" aria-label="URL à ouvrir" />
                <button type="submit" disabled={busy || status.emergency_stop || !url.trim()}><ExternalLink size={15} /> Ouvrir</button>
              </form>
              <form className="desktop-browser-form" onSubmit={(event) => {
                event.preventDefault()
                void runAction({
                  action: 'search_website',
                  site: 'youtube',
                  query: youtubeQuery,
                  ...(selectedBrowser ? { browser_id: selectedBrowser } : {}),
                })
              }}>
                <input value={youtubeQuery} onChange={(event) => setYoutubeQuery(event.target.value)} placeholder="Recherche sur YouTube…" aria-label="Recherche YouTube" />
                <button type="submit" disabled={busy || status.emergency_stop || !youtubeQuery.trim()}><Search size={15} /> Rechercher</button>
              </form>
            </section>

            <section className="desktop-panel">
              <h2>Fenêtres lancées par A.T.L.A.S.</h2>
              <p>Seuls les processus démarrés directement et encore suivis par cette session sont contrôlables. Une fermeture envoie WM_CLOSE et ne force pas l’arrêt.</p>
              <div className="desktop-process-list">
                {status.processes.map((process) => (
                  <article key={process.process_id}>
                    <span>{process.application} · PID {process.process_id}</span>
                    <div>
                      {(['minimize', 'restore', 'close'] as const).map((control) => (
                        <button type="button" key={control} disabled={busy || status.emergency_stop} onClick={() => { void runAction(
                          { action: 'control_application', process_id: process.process_id, control },
                          `Envoyer une demande de fermeture à ${process.application} ? Windows peut conserver une boîte de dialogue si des changements ne sont pas enregistrés.`,
                        ) }}>{control === 'minimize' ? 'Réduire' : control === 'restore' ? 'Restaurer' : 'Fermer'}</button>
                      ))}
                    </div>
                  </article>
                ))}
                {status.processes.length === 0 && <p className="desktop-empty">Aucun processus contrôlable suivi dans cette session.</p>}
              </div>
            </section>

            <section className="desktop-panel desktop-history-panel">
              <h2>Historique DESKTOP</h2>
              <div className="desktop-history-list">
                {history.map((entry) => (
                  <article key={entry.id}>
                    <time>{new Date(entry.created_at).toLocaleString()}</time>
                    <strong className={`desktop-history-${entry.status}`}>{entry.status}</strong>
                    <p>{entry.action} · {entry.target}</p>
                    <small>{entry.detail}</small>
                  </article>
                ))}
                {history.length === 0 && <p className="desktop-empty">Aucune action enregistrée.</p>}
              </div>
            </section>
          </div>
        </>
      )}
    </main>
  )
  },
)

export default DesktopModule
