import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Plus, RefreshCw, Trash2 } from 'lucide-react'
import IconButton from './IconButton'

const API = 'http://127.0.0.1:8000'
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

type Task = {
  id: string
  title: string
  description: string
  priority: string
  due_at: string | null
  reminder_at: string | null
  recurrence: string | null
  completed: boolean
}
type WeatherAlert = {
  id: string
  city: string
  min_probability: number
  min_precipitation_mm: number
}
type CalendarProvider = 'google' | 'microsoft'
type CalendarProviderStatus = {
  provider: CalendarProvider
  configured: boolean
  connected: boolean
  scopes: string[]
}
type CalendarEvent = Record<string, unknown>
type PendingAction = {
  id: string
  provider: CalendarProvider
  operation: 'create' | 'update' | 'delete'
  event_id: string | null
  event: Record<string, unknown> | null
  expires_at: string
}
type WeatherForecast = {
  location: { name: string; country?: string | null }
  forecast: {
    current?: {
      temperature_2m?: number
      apparent_temperature?: number
      precipitation?: number
      wind_speed_10m?: number
    }
    daily?: {
      time?: string[]
      temperature_2m_max?: number[]
      temperature_2m_min?: number[]
      precipitation_probability_max?: number[]
    }
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: 'Erreur réseau.' }))
    throw new Error(body.detail || 'Erreur réseau.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

function localDateTimeValue(offsetMinutes: number): string {
  const date = new Date(Date.now() + offsetMinutes * 60_000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function eventName(event: CalendarEvent): string {
  return String(event.summary ?? event.subject ?? 'Événement sans titre')
}

function eventId(event: CalendarEvent): string | null {
  return typeof event.id === 'string' ? event.id : null
}

function eventDate(event: CalendarEvent): string {
  const start = event.start
  if (typeof start === 'object' && start !== null) {
    const value = (start as Record<string, unknown>).dateTime
      ?? (start as Record<string, unknown>).date
    if (typeof value === 'string') return value
  }
  return ''
}

export default function PlannerPanel() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [notifications, setNotifications] = useState<Array<{ id: number; title: string; body: string; created_at: string }>>([])
  const [weatherAlerts, setWeatherAlerts] = useState<WeatherAlert[]>([])
  const [calendarProviders, setCalendarProviders] = useState<CalendarProviderStatus[]>([])
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([])
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [calendarProvider, setCalendarProvider] = useState<CalendarProvider>('google')
  const [calendarConnectedMessage] = useState(
    () => new URLSearchParams(window.location.search).get('calendar') === 'connected',
  )
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [taskReminder, setTaskReminder] = useState('')
  const [taskRecurrence, setTaskRecurrence] = useState('')
  const [weatherCity, setWeatherCity] = useState('')
  const [forecast, setForecast] = useState<WeatherForecast | null>(null)
  const [alertCity, setAlertCity] = useState('')
  const [alertProbability, setAlertProbability] = useState(70)
  const [alertRainMm, setAlertRainMm] = useState(5)
  const [eventTitle, setEventTitle] = useState('')
  const [eventStart, setEventStart] = useState(() => localDateTimeValue(60))
  const [eventEnd, setEventEnd] = useState(() => localDateTimeValue(120))
  const [eventAttendees, setEventAttendees] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const selectedProvider = useMemo(
    () => calendarProviders.find((item) => item.provider === calendarProvider),
    [calendarProvider, calendarProviders],
  )

  const loadCalendarEvents = useCallback(async (provider: CalendarProvider) => {
    const start = new Date()
    const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000)
    const query = new URLSearchParams({
      provider,
      start_at: start.toISOString(),
      end_at: end.toISOString(),
    })
    const result = await api<{ events: CalendarEvent[] }>(`/api/calendar/events?${query}`)
    return result.events
  }, [])

  const refresh = useCallback(async () => {
    const [taskResult, notificationResult, alertResult, calendarResult, actionResult] = await Promise.all([
      api<{ tasks: Task[] }>('/api/tasks'),
      api<{ notifications: Array<{ id: number; title: string; body: string; created_at: string }> }>('/api/notifications?unread_only=true'),
      api<{ alerts: WeatherAlert[] }>('/api/weather/alerts'),
      api<{ providers: CalendarProviderStatus[] }>('/api/calendar/status'),
      api<{ actions: PendingAction[] }>('/api/calendar/actions'),
    ])
    setTasks(taskResult.tasks)
    setNotifications(notificationResult.notifications)
    setWeatherAlerts(alertResult.alerts)
    setCalendarProviders(calendarResult.providers)
    setPendingAction(actionResult.actions[0] ?? null)
  }, [])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        await refresh()
      } catch (reason) {
        if (active) setError((reason as Error).message)
      }
    }
    void load()
    const interval = window.setInterval(() => void load(), 30_000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [refresh])

  useEffect(() => {
    if (!selectedProvider?.connected) return
    let active = true
    async function loadEventsForSelectedCalendar() {
      try {
        const events = await loadCalendarEvents(calendarProvider)
        if (active) setCalendarEvents(events)
      } catch (reason) {
        if (active) setError((reason as Error).message)
      }
    }
    void loadEventsForSelectedCalendar()
    return () => {
      active = false
    }
  }, [calendarProvider, loadCalendarEvents, selectedProvider?.connected])

  async function submitTask(event: FormEvent) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle,
          timezone,
          due_at: taskDue ? new Date(taskDue).toISOString() : null,
          reminder_at: taskReminder ? new Date(taskReminder).toISOString() : null,
          recurrence: taskRecurrence || null,
        }),
      })
      setTaskTitle('')
      setTaskDue('')
      setTaskReminder('')
      setTaskRecurrence('')
      await refresh()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function updateTask(task: Task, changes: Partial<Task>) {
    try {
      await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify(changes) })
      await refresh()
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function removeTask(task: Task) {
    try {
      await api(`/api/tasks/${task.id}`, { method: 'DELETE' })
      await refresh()
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function lookupWeather(event: FormEvent) {
    event.preventDefault()
    setError('')
    try {
      const query = new URLSearchParams({ city: weatherCity })
      setForecast(await api<WeatherForecast>(`/api/weather/forecast?${query}`))
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function createWeatherAlert(event: FormEvent) {
    event.preventDefault()
    setError('')
    try {
      await api('/api/weather/alerts', {
        method: 'POST',
        body: JSON.stringify({
          city: alertCity,
          min_probability: alertProbability,
          min_precipitation_mm: alertRainMm,
        }),
      })
      setAlertCity('')
      await refresh()
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function connectCalendar() {
    setError('')
    try {
      const result = await api<{ authorization_url: string }>(
        `/api/calendar/${calendarProvider}/connect`,
        { method: 'POST', body: '{}' },
      )
      const destination = new URL(result.authorization_url)
      const allowedHosts = calendarProvider === 'google'
        ? ['accounts.google.com']
        : ['login.microsoftonline.com']
      if (destination.protocol !== 'https:' || !allowedHosts.includes(destination.hostname)) {
        throw new Error('URL de connexion calendrier non autorisée.')
      }
      window.location.assign(destination.href)
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function disconnectCalendar() {
    if (!window.confirm('Supprimer localement les jetons et actions en attente de ce calendrier ?')) return
    try {
      await api(`/api/calendar/${calendarProvider}/connection`, { method: 'DELETE' })
      setCalendarEvents([])
      setPendingAction(null)
      await refresh()
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function loadEvents() {
    try {
      setCalendarEvents(await loadCalendarEvents(calendarProvider))
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function prepareCalendarAction(
    operation: PendingAction['operation'],
    targetEventId: string | null,
    eventPayload: Record<string, unknown> | null,
  ) {
    setError('')
    try {
      const action = await api<PendingAction>('/api/calendar/actions', {
        method: 'POST',
        body: JSON.stringify({
          provider: calendarProvider,
          operation,
          event_id: targetEventId,
          event: eventPayload,
        }),
      })
      setPendingAction(action)
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function submitCalendarEvent(event: FormEvent) {
    event.preventDefault()
    if (!eventStart || !eventEnd) return
    const attendees = eventAttendees.split(',').map((email) => email.trim()).filter(Boolean)
    await prepareCalendarAction('create', null, {
      summary: eventTitle,
      start_at: new Date(eventStart).toISOString(),
      end_at: new Date(eventEnd).toISOString(),
      timezone,
      attendees,
    })
  }

  async function confirmCalendarAction() {
    if (!pendingAction) return
    setError('')
    try {
      await api(`/api/calendar/actions/${pendingAction.id}/confirm`, {
        method: 'POST',
        body: '{}',
      })
      setPendingAction(null)
      await refresh()
      setCalendarEvents(await loadCalendarEvents(calendarProvider))
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function markRead(id: number) {
    try {
      await api(`/api/notifications/${id}/read`, { method: 'PATCH', body: '{}' })
      setNotifications((current) => current.filter((item) => item.id !== id))
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  async function removeWeatherAlert(id: string) {
    try {
      await api(`/api/weather/alerts/${id}`, { method: 'DELETE' })
      setWeatherAlerts((current) => current.filter((item) => item.id !== id))
    } catch (reason) {
      setError((reason as Error).message)
    }
  }

  const daily = forecast?.forecast.daily
  const current = forecast?.forecast.current

  return (
    <div className="page-view planner-view">
      <div className="page-heading">
        <span>OUTILS CONNECTÉS · CONTRÔLÉS PAR SENTINEL</span>
        <h1>Organisation</h1>
      </div>
      {calendarConnectedMessage && <p className="planner-success" role="status">Calendrier connecté. La connexion est prête à être vérifiée.</p>}
      {error && <p className="planner-error" role="alert">{error}</p>}
      <div className="planner-grid">
        <section className="planner-card">
          <h2>Tâches et rappels</h2>
          <form className="planner-form" onSubmit={submitTask}>
            <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Nouvelle tâche ou rappel" maxLength={200} required />
            <label>Échéance<input type="datetime-local" value={taskDue} onChange={(event) => setTaskDue(event.target.value)} /></label>
            <label>Me rappeler le<input type="datetime-local" value={taskReminder} onChange={(event) => setTaskReminder(event.target.value)} /></label>
            <label>Répétition<select value={taskRecurrence} onChange={(event) => setTaskRecurrence(event.target.value)}><option value="">Aucune</option><option value="daily">Chaque jour</option><option value="weekly">Chaque semaine</option></select></label>
            <IconButton type="submit" label="Ajouter la tâche" icon={<Plus />} disabled={loading} />
          </form>
          <div className="planner-list">
            {tasks.map((task) => (
              <article className={`planner-item ${task.completed ? 'completed' : ''}`} key={task.id}>
                <label><input type="checkbox" checked={task.completed} onChange={(event) => void updateTask(task, { completed: event.target.checked })} /><span>{task.title}</span></label>
                <small>{task.reminder_at ? `Rappel ${new Date(task.reminder_at).toLocaleString()}` : task.due_at ? `Échéance ${new Date(task.due_at).toLocaleString()}` : 'Sans échéance'}</small>
                <IconButton type="button" label={`Supprimer la tâche ${task.title}`} icon={<Trash2 />} className="destructive-icon-button" onClick={() => {
                  if (window.confirm(`Supprimer définitivement la tâche « ${task.title} » ?`)) {
                    void removeTask(task)
                  }
                }} />
              </article>
            ))}
            {!tasks.length && <p className="planner-muted">Aucune tâche enregistrée.</p>}
          </div>
        </section>

        <section className="planner-card">
          <h2>Météo et alertes</h2>
          <form className="planner-form planner-inline" onSubmit={lookupWeather}>
            <input value={weatherCity} onChange={(event) => setWeatherCity(event.target.value)} placeholder="Ville à consulter" maxLength={120} required />
            <button type="submit">Prévisions</button>
          </form>
          {forecast && (
            <div className="forecast-summary">
              <strong>{forecast.location.name}{forecast.location.country ? ` · ${forecast.location.country}` : ''}</strong>
              {current && <p>{current.temperature_2m ?? '—'}° · ressenti {current.apparent_temperature ?? '—'}° · pluie {current.precipitation ?? '—'} mm · vent {current.wind_speed_10m ?? '—'} km/h</p>}
              <div>{daily?.time?.slice(0, 5).map((day, index) => (
                <span key={day}>{new Date(day).toLocaleDateString(undefined, { weekday: 'short' })}: {daily.temperature_2m_min?.[index] ?? '—'}°–{daily.temperature_2m_max?.[index] ?? '—'}°, pluie {daily.precipitation_probability_max?.[index] ?? '—'}%</span>
              ))}</div>
            </div>
          )}
          <form className="planner-form" onSubmit={createWeatherAlert}>
            <label>Ville pour l'alerte<input value={alertCity} onChange={(event) => setAlertCity(event.target.value)} placeholder="Ville" maxLength={120} required /></label>
            <div className="planner-thresholds">
              <label>Probabilité min. (%)<input type="number" min={50} max={100} value={alertProbability} onChange={(event) => setAlertProbability(Number(event.target.value))} /></label>
              <label>Pluie min. (mm/h)<input type="number" min={1} max={100} step={0.5} value={alertRainMm} onChange={(event) => setAlertRainMm(Number(event.target.value))} /></label>
            </div>
            <button type="submit">Créer une alerte pluie</button>
          </form>
          <div className="planner-list">
            {weatherAlerts.map((alert) => (
              <article className="planner-item" key={alert.id}>
                <span>{alert.city} · {alert.min_probability}% / {alert.min_precipitation_mm} mm/h</span>
                <IconButton type="button" label={`Supprimer l’alerte météo pour ${alert.city}`} icon={<Trash2 />} className="destructive-icon-button" onClick={() => {
                  if (window.confirm(`Supprimer l’alerte météo pour « ${alert.city} » ?`)) {
                    void removeWeatherAlert(alert.id)
                  }
                }} />
              </article>
            ))}
          </div>
        </section>

        <section className="planner-card">
          <h2>Calendriers</h2>
          <div className="planner-calendar-controls">
            <select value={calendarProvider} onChange={(event) => {
              setCalendarEvents([])
              setCalendarProvider(event.target.value as CalendarProvider)
            }}>
              <option value="google">Google Calendar</option>
              <option value="microsoft">Microsoft Calendar</option>
            </select>
            <button type="button" disabled={!selectedProvider?.configured} onClick={() => void connectCalendar()}>
              {selectedProvider?.connected ? 'Reconnecter' : 'Connecter'}
            </button>
            {selectedProvider?.connected && <button type="button" onClick={() => void disconnectCalendar()}>Déconnecter localement</button>}
            <IconButton type="button" label="Actualiser le calendrier" icon={<RefreshCw />} disabled={!selectedProvider?.connected} onClick={() => void loadEvents()} />
          </div>
          <p className="planner-muted">
            {selectedProvider?.configured
              ? selectedProvider.connected ? 'Connexion autorisée.' : 'Connexion OAuth disponible.'
              : 'OAuth non configuré côté serveur; aucun calendrier n’est simulé.'}
          </p>
          {selectedProvider?.connected && <p className="planner-muted">La déconnexion efface les jetons stockés localement. Pour retirer le consentement du compte, révoquez aussi l'accès dans les paramètres du fournisseur.</p>}
          {selectedProvider?.connected && (
            <>
              <form className="planner-form" onSubmit={submitCalendarEvent}>
                <input value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="Titre de l'événement" maxLength={200} required />
                <label>Début<input type="datetime-local" value={eventStart} onChange={(event) => setEventStart(event.target.value)} required /></label>
                <label>Fin<input type="datetime-local" value={eventEnd} onChange={(event) => setEventEnd(event.target.value)} required /></label>
                <input value={eventAttendees} onChange={(event) => setEventAttendees(event.target.value)} placeholder="Invités (adresses séparées par des virgules)" />
                <button type="submit">Préparer la création</button>
              </form>
              <div className="planner-list">
                {calendarEvents.map((event) => {
                  const id = eventId(event)
                  return (
                    <article className="planner-item" key={id ?? eventName(event)}>
                      <span>{eventName(event)}{eventDate(event) ? ` · ${new Date(eventDate(event)).toLocaleString()}` : ''}</span>
                      {id && <button type="button" onClick={() => void prepareCalendarAction('delete', id, null)}>Préparer l'annulation</button>}
                    </article>
                  )
                })}
                {!calendarEvents.length && <p className="planner-muted">Aucun événement sur les sept prochains jours.</p>}
              </div>
            </>
          )}
          {pendingAction && (
            <div className="calendar-confirmation">
              <strong>Confirmation requise · {pendingAction.operation}</strong>
              <p>{typeof pendingAction.event?.summary === 'string' ? pendingAction.event.summary : pendingAction.event_id ?? 'Action calendrier'}</p>
              <button type="button" onClick={() => void confirmCalendarAction()}>Confirmer l'action externe</button>
              <button type="button" onClick={() => setPendingAction(null)}>Ignorer</button>
            </div>
          )}
        </section>

        <section className="planner-card">
          <h2>Notifications non lues</h2>
          <div className="planner-list">
            {notifications.map((item) => (
              <article className="planner-item" key={item.id}>
                <div><strong>{item.title}</strong><p>{item.body}</p><small>{new Date(item.created_at).toLocaleString()}</small></div>
                <IconButton type="button" label={`Marquer comme lu : ${item.title}`} icon={<Check />} onClick={() => void markRead(item.id)} />
              </article>
            ))}
            {!notifications.length && <p className="planner-muted">Aucune notification en attente.</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
