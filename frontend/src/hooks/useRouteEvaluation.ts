import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import type { AssessmentChange, EvaluationResponse, LatLng, RerouteSuggestion } from '../types'
import { useRouteSocket } from './useRouteSocket'
import type { AssessmentUpdate } from './useRouteSocket'

export interface AssessmentNotice { key: number; changes: AssessmentChange[]; reroute: RerouteSuggestion | null }
export interface RouteDiff { message: string; changedIds: string[]; tone: 'worse' | 'better' | 'neutral' }

export function diffResults(prev: EvaluationResponse, next: EvaluationResponse): RouteDiff | null {
  const parts: string[] = []
  const changed: string[] = []
  let worse = false, better = false
  for (const n of next.routes) {
    const p = prev.routes.find((r) => r.id === n.id)
    if (p && p.status !== n.status) {
      parts.push(`${n.label}: ${p.status} to ${n.status}.`)
      changed.push(n.id)
      if (n.status === 'BLOCKED' || (n.status === 'UNCERTAIN' && p.status === 'CLEAR')) worse = true
      if (n.status === 'CLEAR') better = true
    }
  }
  if (prev.recommended_route_id !== next.recommended_route_id) {
    const label = (r: EvaluationResponse, id: string | null) => r.routes.find((x) => x.id === id)?.label
    const nl = label(next, next.recommended_route_id)
    parts.push(nl ? `Recommendation is now ${nl}.` : 'No route can be confidently recommended now.')
    if (next.recommended_route_id) { if (!prev.recommended_route_id) better = true } else worse = true
    if (next.recommended_route_id) changed.push(next.recommended_route_id)
  }
  if (!parts.length) return null
  return { message: parts.join(' '), changedIds: [...new Set(changed)], tone: worse ? 'worse' : better ? 'better' : 'neutral' }
}

/** Last answer per trip, so coming back to the page shows it at once while it is checked again. */
let last: { key: string; data: EvaluationResponse } | null = null

export function useRouteEvaluation(start: (LatLng & { name?: string }) | null, end: (LatLng & { name?: string }) | null) {
  const [data, setData] = useState<EvaluationResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [diff, setDiff] = useState<(RouteDiff & { key: number }) | null>(null)
  const [notice, setNotice] = useState<AssessmentNotice | null>(null)
  const dataRef = useRef<EvaluationResponse | null>(null)
  const seq = useRef(0)
  const sKey = start ? `${start.lat},${start.lng}` : ''
  const eKey = end ? `${end.lat},${end.lng}` : ''
  const names = useRef({ s: start?.name, e: end?.name })
  names.current = { s: start?.name, e: end?.name }
  const keyRef = useRef(''); keyRef.current = `${sKey}|${eKey}`

  const apply = useCallback((next: EvaluationResponse, silent: boolean) => {
    const prev = dataRef.current
    if (silent && prev) {
      const d = diffResults(prev, next)
      if (d) setDiff({ ...d, key: Date.now() })
    }
    dataRef.current = next
    last = { key: keyRef.current, data: next }
    setData(next)
  }, [])

  const run = useCallback(async (silent: boolean) => {
    if (!start || !end) return
    const my = ++seq.current
    if (!silent) { setLoading(true); setError(null) }
    try {
      const next = await api.evaluate(start, end, names.current.s, names.current.e)
      if (my !== seq.current) return
      apply(next, silent)
      setError(null)
    } catch (e) {
      if (my !== seq.current) return
      if (!silent) { setData(null); dataRef.current = null }
      setError(e instanceof Error ? e.message : 'Route evaluation failed')
    } finally {
      if (my === seq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sKey, eKey])

  useEffect(() => {
    setNotice(null)
    if (!start || !end) { seq.current++; setData(null); dataRef.current = null; setError(null); setLoading(false); return }
    if (last?.key === keyRef.current) { dataRef.current = last.data; setData(last.data); run(true); return }
    dataRef.current = null
    setData(null)
    run(false)
  }, [run]) // eslint-disable-line react-hooks/exhaustive-deps

  const socket = useRouteSocket(data?.journey_id ?? null, (u: AssessmentUpdate) => {
    if (u.journey_id !== dataRef.current?.journey_id) return
    if (u.reason === 'state.reset') { setNotice(null); apply(u.assessment, false); return }  // reset: refresh silently, no toast/card
    const real = (u.changes ?? []).filter((c) => c.previous_status !== c.status || c.previous_recommended !== c.recommended)
    if (real.length) setNotice({ key: Date.now(), changes: real, reroute: u.reroute_suggestion ?? null })
    apply(u.assessment, !real.length)  // v3 changes drive the notice card; v2 payloads fall back to the diff toast
  })

  return {
    data, loading, error, diff, socket,
    notice, clearNotice: () => setNotice(null),
    clearDiff: () => setDiff(null), refresh: () => run(true), retry: () => run(false),
  }
}
