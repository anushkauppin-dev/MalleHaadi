import { useCallback, useEffect, useRef, useState } from 'react'
import { getJson } from './api'

export interface Async<T> { data: T | null; error: string | null; loading: boolean; reload: () => void }

/** Fetch JSON with abort + reload. Keeps previous data while reloading. */
export function useGet<T>(path: string | null, params?: Record<string, string | number | boolean | null | undefined>): Async<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(path !== null)
  const [nonce, setNonce] = useState(0)
  const key = path === null ? null : path + '?' + JSON.stringify(params ?? {})
  const paramsRef = useRef(params)
  paramsRef.current = params
  useEffect(() => {
    if (key === null || path === null) { setLoading(false); return }
    const ac = new AbortController()
    setLoading(true)
    getJson<T>(path, paramsRef.current, ac.signal)
      .then((d) => { setData(d); setError(null); setLoading(false) })
      .catch((e: Error) => { if (e.name === 'AbortError') return; setError(e.message); setLoading(false) })
    return () => ac.abort()
  }, [key, path, nonce])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { data, error, loading, reload }
}

export function useNow(ms = 30000) {
  const [t, setT] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i) }, [ms])
  return t
}

export function relTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'No data'
  const t = Date.parse(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z')
  if (Number.isNaN(t)) return 'No data'
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return 'No data'
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z')
  if (Number.isNaN(d.getTime())) return 'No data'
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export const num = (v: number | null | undefined, digits = 1, unit = ''): string =>
  v === null || v === undefined || Number.isNaN(v) ? 'No data' : `${Number(v.toFixed(digits))}${unit}`
