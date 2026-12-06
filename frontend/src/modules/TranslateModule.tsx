import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { ArrowDownUp, Check, Clipboard, Download, FileText, Heart, Languages, Share2, Sparkles, Star, Trash2 } from 'lucide-react'
import type { TranslationIntent } from './translationIntent'
import './TranslateModule.css'

const API = 'http://127.0.0.1:8000'
const HISTORY_KEY = 'atlas.translate.history'
const LANGUAGE_OPTIONS = [
  ['auto', 'Détecter la langue'],
  ['Français', 'Français'],
  ['English', 'Anglais'],
  ['Español', 'Espagnol'],
  ['Português', 'Portugais'],
  ['Deutsch', 'Allemand'],
  ['Italiano', 'Italien'],
  ['العربية', 'Arabe'],
  ['中文', 'Chinois'],
  ['日本語', 'Japonais'],
  ['Русский', 'Russe'],
  ['हिन्दी', 'Hindi'],
] as const
const TARGET_LANGUAGES = LANGUAGE_OPTIONS.filter(([value]) => value !== 'auto')
const MODES = [
  ['natural', 'Naturel'],
  ['literal', 'Littéral'],
  ['professional', 'Professionnel'],
  ['formal', 'Formel'],
  ['casual', 'Familier'],
  ['technical', 'Technique'],
] as const

type TranslationMode = typeof MODES[number][0]
type TranslationEntry = {
  id: string
  source: string
  result: string
  sourceLanguage: string
  targetLanguage: string
  detectedLanguage?: string
  mode: TranslationMode
  favorite: boolean
  createdAt: number
}
export type TranslateModuleHandle = { prepareTranslation: (intent: TranslationIntent) => void }

function readHistory(): TranslationEntry[] {
  const raw = localStorage.getItem(HISTORY_KEY)
  if (!raw) return []
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error('L’historique de traduction local est invalide.')
  return parsed.filter((item): item is TranslationEntry => (
    typeof item === 'object'
    && item !== null
    && typeof (item as TranslationEntry).id === 'string'
    && typeof (item as TranslationEntry).source === 'string'
    && typeof (item as TranslationEntry).result === 'string'
  )).slice(0, 30)
}

const TranslateModule = forwardRef<TranslateModuleHandle, { active: boolean }>(function TranslateModule({ active }, ref) {
  const [initialHistory] = useState(() => {
    try {
      return { entries: readHistory(), error: '' }
    } catch (caught) {
      return {
        entries: [] as TranslationEntry[],
        error: caught instanceof Error ? caught.message : 'Impossible de lire l’historique local.',
      }
    }
  })
  const [sourceLanguage, setSourceLanguage] = useState('auto')
  const [targetLanguage, setTargetLanguage] = useState('English')
  const [mode, setMode] = useState<TranslationMode>('natural')
  const [source, setSource] = useState('')
  const [result, setResult] = useState('')
  const [detectedLanguage, setDetectedLanguage] = useState('')
  const [provider, setProvider] = useState('')
  const [consent, setConsent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialHistory.error)
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<TranslationEntry[]>(initialHistory.entries)
  const [showHistory, setShowHistory] = useState(false)
  const [historyFilter, setHistoryFilter] = useState<'all' | 'favorites'>('all')
  const fileInputRef = useRef<HTMLInputElement>(null)

  useImperativeHandle(ref, () => ({
    prepareTranslation(intent) {
      setSource(intent.text)
      setTargetLanguage(intent.targetLanguage)
      setSourceLanguage('auto')
      setResult('')
      setDetectedLanguage('')
      setConsent(false)
      setError('')
      setNotice('Texte préparé depuis la conversation. Vérifiez le contenu et confirmez l’envoi avant traduction.')
      setShowHistory(false)
    },
  }))

  function persistHistory(next: TranslationEntry[]) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next.slice(0, 30)))
      setHistory(next.slice(0, 30))
    } catch (caught) {
      setError(caught instanceof Error ? `L’historique n’a pas pu être sauvegardé : ${caught.message}` : 'L’historique local n’a pas pu être sauvegardé.')
    }
  }

  async function translate(event?: FormEvent) {
    event?.preventDefault()
    if (!source.trim() || loading) return
    if (!consent) {
      setError('Confirmez l’envoi du texte au fournisseur IA configuré avant de lancer la traduction.')
      return
    }
    setLoading(true)
    setError('')
    setNotice('')
    setDetectedLanguage('')
    try {
      const response = await fetch(`${API}/api/translate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: source,
          source_language: sourceLanguage,
          target_language: targetLanguage,
          mode,
          external_consent: consent,
        }),
      })
      const payload = await response.json().catch(() => ({ detail: 'Réponse de traduction invalide.' }))
      if (!response.ok) throw new Error(payload.detail || 'Le fournisseur de traduction est indisponible.')
      if (typeof payload.text !== 'string' || !payload.text.trim()) throw new Error('Aucune traduction exploitable n’a été renvoyée.')
      const detected = typeof payload.detected_source_language === 'string' ? payload.detected_source_language : ''
      setResult(payload.text)
      setDetectedLanguage(detected)
      setProvider(typeof payload.provider === 'string' ? payload.provider : '')
      const entry: TranslationEntry = {
        id: crypto.randomUUID(),
        source,
        result: payload.text,
        sourceLanguage,
        targetLanguage,
        detectedLanguage: detected || undefined,
        mode,
        favorite: false,
        createdAt: Date.now(),
      }
      persistHistory([entry, ...history])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'La traduction a échoué.')
    } finally {
      setLoading(false)
    }
  }

  function swapLanguages() {
    const effectiveSource = sourceLanguage === 'auto' ? detectedLanguage : sourceLanguage
    if (!effectiveSource) {
      setNotice('La langue source doit être détectée avant de pouvoir permuter les langues.')
      return
    }
    setSourceLanguage(targetLanguage)
    setTargetLanguage(effectiveSource)
    if (result) {
      setSource(result)
      setResult('')
      setDetectedLanguage('')
      setNotice('Les langues ont été permutées. Lancez une nouvelle traduction.')
    } else {
      setNotice('Langues permutées.')
    }
  }

  async function copyResult() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result)
      setNotice('Traduction copiée.')
    } catch (caught) {
      setError(caught instanceof Error ? `Copie impossible : ${caught.message}` : 'La copie dans le presse-papiers a échoué.')
    }
  }

  async function shareResult() {
    if (!result) return
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Traduction A.T.L.A.S.', text: result })
        setNotice('Traduction partagée.')
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        setError(caught instanceof Error ? `Partage impossible : ${caught.message}` : 'Le partage a échoué.')
      }
      return
    }
    await copyResult()
  }

  function downloadResult() {
    if (!result) return
    const blob = new Blob([result], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'traduction-atlas.txt'
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('Fichier texte traduit téléchargé.')
  }

  async function importTextFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.txt')) {
      setError('Seuls les fichiers TXT peuvent être importés actuellement. PDF et DOCX nécessitent des analyseurs qui ne sont pas installés.')
      return
    }
    try {
      setSource(await file.text())
      setResult('')
      setError('')
      setNotice(`« ${file.name} » chargé localement. Le contenu ne sera envoyé qu’après votre confirmation et le lancement de la traduction.`)
    } catch (caught) {
      setError(caught instanceof Error ? `Lecture du document impossible : ${caught.message}` : 'Lecture du document impossible.')
    }
  }

  function restoreEntry(entry: TranslationEntry) {
    setSource(entry.source)
    setResult(entry.result)
    setSourceLanguage(entry.sourceLanguage)
    setTargetLanguage(entry.targetLanguage)
    setDetectedLanguage(entry.detectedLanguage ?? '')
    setMode(entry.mode)
    setShowHistory(false)
    setNotice('Traduction restaurée depuis l’historique local.')
  }

  function toggleFavorite(entryId: string) {
    persistHistory(history.map((entry) => entry.id === entryId ? { ...entry, favorite: !entry.favorite } : entry))
  }

  function deleteEntry(entryId: string) {
    persistHistory(history.filter((entry) => entry.id !== entryId))
  }

  const shownHistory = history.filter((entry) => historyFilter === 'all' || entry.favorite)

  if (!active) return null

  return (
    <section className="page-view translate-page">
      <header className="module-heading">
        <div><span className="module-kicker"><Languages size={16} aria-hidden="true" /> A.T.L.A.S. · MODULE LINGUISTIQUE</span><h1>TRANSLATE</h1><p>Traduction par le fournisseur IA configuré · historique conservé sur cet appareil.</p></div>
        <button type="button" className="translate-history-toggle" onClick={() => setShowHistory((visible) => !visible)}><Star size={16} /> {showHistory ? 'Masquer l’historique' : `Historique (${history.length})`}</button>
      </header>
      <div className="translate-notice"><strong>Confidentialité :</strong> le texte est envoyé au fournisseur IA configuré uniquement après votre confirmation. Selon cette configuration, le traitement peut être local ou externe; des limites ou frais du fournisseur peuvent s’appliquer. Aucun moteur hors ligne ni traduction vocale n’est intégré.</div>
      {error && <p className="translate-message error" role="alert">{error}</p>}
      {notice && <p className="translate-message" role="status">{notice}</p>}

      {showHistory ? (
        <section className="translate-history-panel">
          <div className="translate-history-heading"><h2>Historique local</h2><label><input type="radio" name="history-filter" checked={historyFilter === 'all'} onChange={() => setHistoryFilter('all')} /> Tout</label><label><input type="radio" name="history-filter" checked={historyFilter === 'favorites'} onChange={() => setHistoryFilter('favorites')} /> Favoris</label></div>
          {shownHistory.length ? shownHistory.map((entry) => (
            <article className="translate-history-row" key={entry.id}>
              <button type="button" className="translate-history-content" onClick={() => restoreEntry(entry)}>
                <span>{entry.detectedLanguage || entry.sourceLanguage} → {entry.targetLanguage} · {MODES.find(([id]) => id === entry.mode)?.[1]}</span>
                <strong>{entry.source.slice(0, 130)}</strong>
                <p>{entry.result.slice(0, 180)}</p>
              </button>
              <button type="button" aria-label={entry.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'} title={entry.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={() => toggleFavorite(entry.id)}><Heart size={17} fill={entry.favorite ? 'currentColor' : 'none'} /></button>
              <button type="button" aria-label="Supprimer cette traduction de l’historique" title="Supprimer de l’historique" onClick={() => deleteEntry(entry.id)}><Trash2 size={17} /></button>
            </article>
          )) : <p className="translate-empty">Aucune traduction enregistrée pour ce filtre.</p>}
        </section>
      ) : (
        <form className="translate-workspace" onSubmit={(event) => void translate(event)}>
          <div className="translate-language-bar">
            <label>Langue source<select value={sourceLanguage} onChange={(event) => setSourceLanguage(event.target.value)}>{LANGUAGE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <button type="button" className="translate-swap" aria-label="Permuter les langues" title="Permuter les langues" onClick={swapLanguages}><ArrowDownUp size={18} /></button>
            <label>Langue cible<select value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)}>{TARGET_LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label>Style<select value={mode} onChange={(event) => setMode(event.target.value as TranslationMode)}>{MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <div className="translate-columns">
            <label className="translate-text-panel"><span>Texte à traduire <small>{source.length}/12 000</small></span><textarea value={source} maxLength={12000} onChange={(event) => setSource(event.target.value)} placeholder="Saisissez ou collez le texte à traduire…" /></label>
            <label className="translate-text-panel translated"><span>Traduction{detectedLanguage ? <small>Langue détectée : {detectedLanguage}</small> : null}</span><textarea value={result} readOnly placeholder="La traduction apparaîtra ici…" /></label>
          </div>
          <div className="translate-actions">
            <div className="translate-file-actions">
              <button type="button" onClick={() => fileInputRef.current?.click()}><FileText size={17} /> Importer un TXT</button>
              <input ref={fileInputRef} className="translate-hidden-input" type="file" accept=".txt,text/plain" aria-label="Importer un document texte" onChange={(event) => void importTextFile(event)} />
              <span>PDF/DOCX indisponibles : aucun parseur installé.</span>
            </div>
            <label className="translate-consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> J’autorise l’envoi de ce texte au fournisseur configuré pour le traduire.</label>
            <button className="translate-submit" type="submit" disabled={loading || !source.trim() || !consent}>{loading ? <><Sparkles size={17} className="translate-spinner" /> Traduction…</> : <><Languages size={17} /> Traduire</>}</button>
          </div>
          {result && (
            <div className="translate-result-actions">
              <span>{provider ? `Fournisseur : ${provider}` : 'Traduction prête'}</span>
              <div><button type="button" onClick={() => void copyResult()}><Clipboard size={16} /> Copier</button><button type="button" onClick={() => void shareResult()}><Share2 size={16} /> Partager</button><button type="button" onClick={downloadResult}><Download size={16} /> Télécharger TXT</button><button type="button" aria-label="Effacer le texte et la traduction" title="Effacer" onClick={() => { setSource(''); setResult(''); setDetectedLanguage(''); setNotice('Texte effacé.') }}><Trash2 size={16} /> Effacer</button></div>
            </div>
          )}
          {provider && result && <p className="translate-provider-note"><Check size={15} /> Traitement confirmé par le routeur IA. Fournisseur : {provider}.</p>}
        </form>
      )}
      <p className="translate-capability-note">Les modes modifient les consignes de style, pas la garantie d’exactitude. Vérifiez les traductions importantes. L’import/export préserve le texte brut uniquement; PDF, DOCX, reconnaissance vocale, conversation bilingue et synthèse vocale ne sont pas intégrés.</p>
    </section>
  )
})

export default TranslateModule
