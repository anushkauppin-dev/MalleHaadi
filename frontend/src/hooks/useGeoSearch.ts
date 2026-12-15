import { useEffect, useState } from 'react'
import { isAbort } from '../services/api'
import { geoApi } from '../services/geoApi'
import { getMap } from '../map/instance'
import type { SearchResult } from '../types/geo'

/** Short names people actually type, mapped to the name OpenStreetMap uses. */
const ALIAS: [RegExp, string][] = [[/^bmsit\b/i, 'BMS Institute of Technology and Management']]
const canonical = (q: string) => ALIAS.reduce((s, [re, to]) => (re.test(s) ? s.replace(re, to) : s), q)

/** Debounced /geo/search. A newer query aborts the older one, so late answers never overwrite fresh ones. */
export function useGeoSearch(query: string) {
  const [state, setState] = useState<{ results: SearchResult[]; loading: boolean; error: string | null; settled: boolean }>({ results: [], loading: false, error: null, settled: false })
  const q = query.trim()
  useEffect(() => {
    if (q.length < 2) { setState({ results: [], loading: false, error: null, settled: false }); return }
    const ctl = new AbortController()
    setState((s) => ({ ...s, loading: true, settled: false }))
    const t = setTimeout(() => {
      const c = getMap()?.getCenter()
      geoApi.search(canonical(q), c ? { lat: c.lat, lng: c.lng } : null, ctl.signal)
        .then((r) => setState({ results: r.results, loading: false, error: null, settled: true }))
        .catch((e: unknown) => { if (!isAbort(e)) setState({ results: [], loading: false, error: e instanceof Error ? e.message : 'Search failed', settled: true }) })
    }, 220)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])
  return state
}
