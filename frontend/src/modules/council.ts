export interface CouncilRun {
  synthesis: string
}

export interface CouncilAgentStatus {
  id: string
  label: string
  provider: string | null
  model: string | null
  configured: boolean
}

export interface CouncilStatus {
  enabled: boolean
  core: {
    provider: string | null
    model: string | null
    configured: boolean
  }
  agents: CouncilAgentStatus[]
}

type CouncilStreamEvent =
  | { type: 'progress' }
  | { type: 'complete'; run: CouncilRun }
  | { type: 'error'; detail: string }

export async function streamCouncilRequest(
  url: string,
  init: RequestInit,
): Promise<CouncilRun> {
  const response = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'text/event-stream',
      ...init.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: 'A.T.L.A.S. n’a pas pu traiter la demande.' }))
    throw new Error(body.detail || 'A.T.L.A.S. n’a pas pu traiter la demande.')
  }
  if (!response.body) throw new Error('Le navigateur ne permet pas de recevoir la réponse A.T.L.A.S.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completedRun: CouncilRun | null = null

  const handleFrame = (frame: string) => {
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) return
    const event = JSON.parse(data) as CouncilStreamEvent
    if (event.type === 'error') throw new Error(event.detail)
    if (event.type === 'complete') completedRun = event.run
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        handleFrame(frame)
        boundary = buffer.indexOf('\n\n')
      }
      if (done) break
    }
    if (buffer.trim()) handleFrame(buffer)
  } finally {
    reader.releaseLock()
  }
  if (!completedRun) throw new Error('A.T.L.A.S. a terminé sans réponse finale.')
  return completedRun
}
