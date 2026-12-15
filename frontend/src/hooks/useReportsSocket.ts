import { useEffect, useRef, useState } from 'react'
import { WS_URL } from '../services/api'
import type { WsEnvelope } from '../types'

export type SocketStatus = 'connecting' | 'live' | 'reconnecting'

/** WebSocket with exponential backoff (1s -> 10s), ping keepalive, and onReconnect for refetching. */
export function useReportsSocket(onEvent: (e: WsEnvelope) => void, onReconnect: () => void) {
  const [status, setStatus] = useState<SocketStatus>('connecting')
  const evRef = useRef(onEvent)
  const rcRef = useRef(onReconnect)
  evRef.current = onEvent
  rcRef.current = onReconnect

  useEffect(() => {
    let ws: WebSocket | null = null
    let closed = false
    let attempt = 0
    let hadConnection = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined

    const connect = () => {
      if (closed) return
      try { ws = new WebSocket(WS_URL) } catch { schedule(); return }
      ws.onopen = () => {
        attempt = 0
        setStatus('live')
        if (hadConnection) rcRef.current()
        hadConnection = true
        clearInterval(ping)
        ping = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping') }, 25000)
      }
      ws.onmessage = (m) => {
        if (m.data === 'pong') return
        try { evRef.current(JSON.parse(m.data as string) as WsEnvelope) } catch { /* ignore malformed */ }
      }
      ws.onclose = () => { clearInterval(ping); if (!closed) schedule() }
      ws.onerror = () => { ws?.close() }
    }
    const schedule = () => {
      setStatus('reconnecting')
      const delay = Math.min(10000, 1000 * 2 ** attempt)
      attempt++
      retry = setTimeout(connect, delay)
    }
    connect()
    return () => { closed = true; clearTimeout(retry); clearInterval(ping); ws?.close() }
  }, [])

  return status
}
