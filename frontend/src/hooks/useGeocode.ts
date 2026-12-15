import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { GeocodeResult } from '../types'

/** Debounced (250 ms) geocode with abort of stale requests. */
export function useGeocode(query: string) {
  const [results, setResults] = useState<GeocodeResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [settled, setSettled] = useState(false)
  const [providerNote, setProviderNote] = useState<string | null>(null)
  const q = query.trim()

  useEffect(() => {
    setSettled(false)
    if (q.length < 2) { setResults([]); setLoading(false); setError(null); setProviderNote(null); return }
    setLoading(true)
    const ctl = new AbortController()
    const t = setTimeout(() => {
      api.geocode(q, ctl.signal)
        .then((r) => {
          setResults(r.results); setError(null); setSettled(true)
          setProviderNote(!r.provider_status.ok ? (r.provider_status.error ?? 'Geocoder unavailable; showing built-in places') : null)
        })
        .catch((e: unknown) => {
          if (ctl.signal.aborted) return
          setError(e instanceof Error ? e.message : 'Search failed'); setResults([]); setSettled(true)
        })
        .finally(() => { if (!ctl.signal.aborted) setLoading(false) })
    }, 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])

  return { results, loading, error, settled, providerNote }
}
