import { useCallback, useEffect, useRef, useState } from 'react'
import { API_URL } from '../../services/api'
import { bearing, haversine, offsetLeft, pointAt, project, segIndexAt, type LL, type Poly } from './geo'
import type { AssessmentUpdate } from './types'

export const GOOD_ACCURACY_M = 50
export const OFF_ROUTE_M = 40
export const OFF_ROUTE_FIXES = 3

export interface Fix { lat: number; lng: number; accuracy: number; heading: number | null; speed: number | null; ts: number; simulated: boolean }
export type Permission = 'idle' | 'acquiring' | 'granted' | 'denied' | 'unavailable' | 'error'
export type Mode = 'idle' | 'gps' | 'sim'

export interface TrackState {
  fix: Fix | null
  good: boolean
  /** metres along the route polyline (monotonic) */
  along: number
  offRouteM: number | null
  deviated: boolean
  snapped: LL | null
  heading: number | null
  permission: Permission
  message: string | null
}
const INITIAL: TrackState = { fix: null, good: false, along: 0, offRouteM: null, deviated: false, snapped: null, heading: null, permission: 'idle', message: null }

export interface SimControls {
  playing: boolean
  mult: number
  offset: number
  setPlaying: (b: boolean) => void
  setMult: (n: number) => void
  setOffset: (m: number) => void
  jumpTo: (d: number) => void
}

/**
 * Position tracking against a route polyline. Real GPS (watchPosition) or an explicitly simulated walk.
 * Progress = snapped projection within a forward window, monotonic; deviation = >40 m from the route for 3 consecutive good fixes.
 */
export function useTracker(poly: Poly | null, routeId: string | null, mode: Mode) {
  const [state, setState] = useState<TrackState>(INITIAL)
  const polyRef = useRef(poly); polyRef.current = poly
  const lastAlong = useRef<number | null>(null)
  const bad = useRef(0)
  const lastGood = useRef<LL | null>(null)
  const heading = useRef<number | null>(null)
  const lastRaw = useRef<LL | null>(null)

  // sim
  const [playing, setPlaying] = useState(true)
  const [mult, setMult] = useState(10)
  const [offset, setOffset] = useState(0)
  const simD = useRef(0)
  const simOff = useRef(0); simOff.current = offset
  const playRef = useRef(true); playRef.current = playing
  const multRef = useRef(10); multRef.current = mult

  const process = useCallback((fix: Fix) => {
    const p = polyRef.current
    const pt: LL = [fix.lat, fix.lng]
    lastRaw.current = pt
    const good = fix.accuracy <= GOOD_ACCURACY_M
    if (!p || p.pts.length < 2) { setState((s) => ({ ...s, fix, good, permission: 'granted', message: null })); return }
    if (!good) {
      setState((s) => ({ ...s, fix, good: false, permission: 'granted', message: null }))
      return
    }
    // heading
    if (fix.heading != null && (fix.speed ?? 0) > 0.8) heading.current = fix.heading
    else if (lastGood.current && haversine(lastGood.current, pt) > 6) heading.current = bearing(lastGood.current, pt)
    lastGood.current = pt

    const la = lastAlong.current
    const global = project(p, pt)!
    let chosen = global
    if (la != null) {
      const win = project(p, pt, segIndexAt(p, la - 40), segIndexAt(p, la + 1000))
      if (win && win.dist <= OFF_ROUTE_M) chosen = win
      else if (global.dist <= OFF_ROUTE_M && global.along >= la) chosen = global
      else chosen = win && win.dist < global.dist + 1 ? win : global
    }
    const onRoute = chosen.dist <= OFF_ROUTE_M
    let along = la ?? chosen.along
    if (onRoute) along = Math.max(la ?? 0, chosen.along)
    else if (la == null) along = 0
    lastAlong.current = along
    bad.current = onRoute ? 0 : bad.current + 1
    setState({
      fix, good: true, along, offRouteM: chosen.dist, deviated: bad.current >= OFF_ROUTE_FIXES,
      snapped: onRoute ? chosen.point : null, heading: heading.current, permission: 'granted', message: null,
    })
  }, [])

  // reset progress when the route changes
  useEffect(() => {
    lastAlong.current = null; bad.current = 0; lastGood.current = null
    const p = polyRef.current
    if (mode === 'sim' && p && lastRaw.current) {
      const pr = project(p, lastRaw.current)
      simD.current = pr ? pr.along : 0
    } else simD.current = 0
    setOffset(0)
    setState((s) => ({ ...s, along: 0, offRouteM: null, deviated: false, snapped: null }))
  }, [routeId]) // eslint-disable-line react-hooks/exhaustive-deps

  // real GPS
  useEffect(() => {
    if (mode !== 'gps') return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState({ ...INITIAL, permission: 'unavailable', message: 'This browser or device has no location support.' })
      return
    }
    setState({ ...INITIAL, permission: 'acquiring', message: 'Waiting for a GPS fix…' })
    lastAlong.current = null; bad.current = 0
    const id = navigator.geolocation.watchPosition(
      (pos) => process({
        lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? 9999,
        heading: pos.coords.heading ?? null, speed: pos.coords.speed ?? null, ts: pos.timestamp, simulated: false,
      }),
      (err) => {
        if (err.code === 1) setState((s) => ({ ...s, permission: 'denied', message: 'Location permission was denied.' }))
        else if (err.code === 2) setState((s) => ({ ...s, permission: 'unavailable', message: 'Your device could not determine its position.' }))
        else setState((s) => ({ ...s, permission: s.fix ? 'granted' : 'acquiring', message: 'GPS is taking a while. Move to open sky if you can.' }))
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [mode, process])

  // simulated walk
  useEffect(() => {
    if (mode !== 'sim') return
    const tick = () => {
      const p = polyRef.current
      if (!p || p.pts.length < 2) return
      if (playRef.current) simD.current = Math.min(p.total, simD.current + 1.4 * multRef.current * 0.5)
      const { point, bearing: b } = pointAt(p, simD.current)
      const pos = simOff.current ? offsetLeft(point, b, simOff.current) : point
      process({ lat: pos[0], lng: pos[1], accuracy: 8, heading: b, speed: playRef.current ? 1.4 : 0, ts: Date.now(), simulated: true })
    }
    setState((s) => ({ ...s, permission: 'granted', message: null }))
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [mode, process])

  useEffect(() => { if (mode === 'idle') { setState(INITIAL); lastAlong.current = null; simD.current = 0 } }, [mode])

  const sim: SimControls = {
    playing, mult, offset, setPlaying, setMult, setOffset,
    jumpTo: (d: number) => { simD.current = Math.max(0, d); lastAlong.current = Math.max(0, d - 1) },
  }
  return { state, sim }
}

// ---------------------------------------------------------------- voice
const VOICE_KEY = 'rainroute.voice'
export function useVoice() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
  const [enabled, setEnabled] = useState(() => { try { return localStorage.getItem(VOICE_KEY) === 'on' } catch { return false } })
  const enabledRef = useRef(enabled); enabledRef.current = enabled
  const speak = useCallback((text: string, urgent = false) => {
    if (!supported || !enabledRef.current) return
    try {
      if (urgent) window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'en-IN'; u.rate = 1
      window.speechSynthesis.speak(u)
    } catch { /* unsupported at runtime */ }
  }, [supported])
  const toggle = useCallback(() => {
    const next = !enabledRef.current
    enabledRef.current = next
    setEnabled(next)
    try { localStorage.setItem(VOICE_KEY, next ? 'on' : 'off') } catch { /* ignore */ }
    if (supported) {
      try {
        window.speechSynthesis.cancel()
        if (next) window.speechSynthesis.speak(new SpeechSynthesisUtterance('Voice guidance on.'))
      } catch { /* ignore */ }
    }
  }, [supported])
  return { supported, enabled, toggle, speak }
}

// ---------------------------------------------------------------- websocket
export type SocketStatus = 'idle' | 'connecting' | 'live' | 'reconnecting'
/** /ws/routes/{journey_id} with 1s->10s backoff. onReconnect fires when a connection is re-established after a drop. */
export function useJourneySocket(journeyId: string | null, onUpdate: (u: AssessmentUpdate) => void, onReconnect: () => void) {
  const [status, setStatus] = useState<SocketStatus>('idle')
  const cb = useRef(onUpdate); cb.current = onUpdate
  const rc = useRef(onReconnect); rc.current = onReconnect
  useEffect(() => {
    if (!journeyId) { setStatus('idle'); return }
    let ws: WebSocket | null = null
    let closed = false, attempt = 0, hadOpen = false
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
        const re = hadOpen
        hadOpen = true; attempt = 0
        setStatus('live')
        if (re) rc.current()
        clearInterval(ping)
        ping = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping') }, 25000)
      }
      ws.onmessage = (m) => {
        if (m.data === 'pong') return
        try {
          const env = JSON.parse(m.data as string) as { event: string; data: AssessmentUpdate }
          if (env.event === 'assessment.updated') cb.current(env.data)
        } catch { /* ignore */ }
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
