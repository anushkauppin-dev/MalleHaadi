import { useEffect, useRef, useState } from 'react'
import { API_URL } from '../services/api'
import type { AssessmentUpdateData } from '../types'

export type AssessmentUpdate = AssessmentUpdateData
export type RouteSocketStatus = 'idle' | 'connecting' | 'live' | 'reconnecting'

/** Subscribes to /ws/routes/{journey_id} with exponential backoff. Does not retry on close code 4404 (unknown journey). */
export function useRouteSocket(journeyId: string | null, onUpdate: (u: AssessmentUpdate) => void) {
  const [status, setStatus] = useState<RouteSocketStatus>('idle')
  const cb = useRef(onUpdate)
  cb.current = onUpdate

  useEffect(() => {
    if (!journeyId) { setStatus('idle'); return }
    let ws: WebSocket | null = null
    let closed = false
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined
    const url = `${API_URL.replace(/^http/, 'ws')}/ws/routes/${journeyId}`
    setStatus('connecting')

    const schedule = () => {
      if (closed) return
      setStatus('reconnecting')
      const delay = Math.min(10000, 1000 * 2 ** attempt)
      attempt++
      retry = setTimeout(connect, delay)
    }
    const connect = () => {
      if (closed) return
      try { ws = new WebSocket(url) } catch { schedule(); return }
      ws.onopen = () => {
        attempt = 0
        setStatus('live')
        clearInterval(ping)
        ping = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping') }, 25000)
      }
      ws.onmessage = (m) => {
        if (m.data === 'pong') return
        try {
          const env = JSON.parse(m.data as string) as { event: string; data: AssessmentUpdate }
          if (env.event === 'assessment.updated') cb.current(env.data)
        } catch { /* ignore malformed */ }
      }
      ws.onclose = (e) => {
        clearInterval(ping)
        if (closed) return
        if (e.code === 4404) { setStatus('idle'); return }
        schedule()
      }
      ws.onerror = () => { ws?.close() }
    }
    connect()
    return () => { closed = true; clearTimeout(retry); clearInterval(ping); ws?.close() }
  }, [journeyId])

  return status
}
