import { useEffect, useRef, useState } from 'react'
import { Crosshair, Loader2, MapPin, Search, AlertTriangle } from 'lucide-react'
import type { GeoResponse, GeoResult, Picked } from './types'
import { inBengaluru } from './types'
import { getJson } from '../shared/api'
import { flyTo } from '../../map/camera'
import { mapActions, mapStore } from '../../map/store'
import { btnCls, inputCls } from '../shared/ui'

const SRC_LABEL = { gps: 'Your GPS', map: 'Tapped on map', search: 'Search result' } as const

export default function LocationStep({ value, onChange }: { value: Picked | null; onChange: (p: Picked) => void }) {
  const [gpsBusy, setGpsBusy] = useState(false)
  const [gpsErr, setGpsErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<GeoResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const s = q.trim()
    if (s.length < 2) { setResults([]); setSearched(false); setSearchErr(null); return }
    const id = ++seq.current
    const t = setTimeout(async () => {
      setSearching(true); setSearchErr(null)
      try {
        const r = await getJson<GeoResponse>('/geocode', { q: s, limit: 6 })
        if (id !== seq.current) return
        setResults(r.results); setSearched(true)
        if (!r.provider_status.ok && r.provider_status.error) setSearchErr(r.provider_status.error)
      } catch (e) { if (id === seq.current) { setSearchErr((e as Error).message); setResults([]) } }
      finally { if (id === seq.current) setSearching(false) }
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  // the shared map is the picker: any tap places the pin while this step is open
  const change = useRef(onChange); change.current = onChange
  useEffect(() => {
    const t = setTimeout(() => mapActions.pick({ label: 'Tap the map to place the pin.', keepPanel: true, onPick: (p) => change.current({ lat: p.lat, lng: p.lng, source: 'map' }) }), 0)
    return () => { clearTimeout(t); mapActions.pick(null) }
  }, [])
  const lat = value?.lat, lng = value?.lng, moved = value?.source !== 'map'
  useEffect(() => {
    if (lat == null || lng == null) { mapStore.set({ pins: [] }); return }
    mapStore.set({ pins: [{ id: 'report', at: { lat, lng }, kind: 'pick', label: 'Report location' }] })
    if (moved) void flyTo([lng, lat], 16)
  }, [lat, lng, moved])

  const gps = () => {
    setGpsErr(null)
    if (!navigator.geolocation) { setGpsErr('This browser does not support GPS location. Tap the map or search instead.'); return }
    setGpsBusy(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setGpsBusy(false); onChange({ lat: p.coords.latitude, lng: p.coords.longitude, source: 'gps', accuracy: p.coords.accuracy }) },
      (e) => {
        setGpsBusy(false)
        setGpsErr(e.code === e.PERMISSION_DENIED ? 'Location permission was denied. Allow it in your browser settings, or tap the map or search instead.'
          : e.code === e.TIMEOUT ? 'Getting your location timed out. Try again, or tap the map or search.'
          : 'Your position is unavailable right now. Tap the map or search instead.')
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    )
  }

  const outside = value && !inBengaluru(value.lat, value.lng)
  return (
    <div className="space-y-4">
      <div className="grid gap-2.5">
        <div>
          <button type="button" className={btnCls + ' w-full !justify-start'} onClick={gps} disabled={gpsBusy}>
            {gpsBusy ? <Loader2 size={16} className="animate-spin" /> : <Crosshair size={16} />}Use my GPS
          </button>
          {gpsErr && <p role="alert" className="mt-1.5 text-xs text-uncertain-strong">{gpsErr}</p>}
        </div>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" />
          <input aria-label="Search for a place in Bengaluru" role="combobox" aria-expanded={results.length > 0} aria-controls="geo-results" className={inputCls + ' !pl-9'} placeholder="Search a place, e.g. Yeshwanthpur" value={q} onChange={(e) => setQ(e.target.value)} />
          {searching && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-ink-mute" />}
        </div>
      </div>

      {(results.length > 0 || (searched && !searching) || searchErr) && (
        <ul id="geo-results" className="rr-scroll max-h-52 overflow-y-auto rounded-xl border border-line bg-white text-sm">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
                onClick={() => { onChange({ lat: r.latitude, lng: r.longitude, source: 'search', label: r.name + (r.area && r.area !== r.name ? `, ${r.area}` : '') }); setResults([]); setQ('') ; setSearched(false) }}>
                <MapPin size={14} className="mt-0.5 shrink-0 text-brand-600" />
                <span className="min-w-0"><span className="block truncate text-ink">{r.name}</span><span className="block truncate text-xs text-ink-soft">{r.display_name}{r.is_approximate ? ' · approximate' : ''}</span></span>
              </button>
            </li>
          ))}
          {results.length === 0 && searched && !searching && <li className="px-3 py-2 text-xs text-ink-soft">No Bengaluru places match &quot;{q}&quot;. Try another spelling or tap the map.</li>}
          {searchErr && <li className="px-3 py-2 text-xs text-uncertain-strong">{searchErr}</li>}
        </ul>
      )}

      <p className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2.5 text-[13px] font-medium text-brand-700"><MapPin size={15} className="shrink-0" aria-hidden />Or tap the map to place the pin. Tap again to move it.</p>

      <div aria-live="polite" className={`rounded-xl border p-3 text-sm ${value ? 'border-brand-200 bg-brand-50' : 'border-line bg-white text-ink-soft'}`}>
        {value ? (
          <>
            <div className="flex items-center gap-2 font-medium text-ink"><MapPin size={15} className="text-blocked-strong" />{value.label ?? 'Selected location'}</div>
            <dl className="mt-1.5 grid grid-cols-2 gap-3 text-xs">
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Latitude</dt><dd className="font-mono text-ink">{value.lat.toFixed(5)}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Longitude</dt><dd className="font-mono text-ink">{value.lng.toFixed(5)}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Source</dt><dd className="text-ink">{SRC_LABEL[value.source]} ({value.source}){value.accuracy ? `, ±${Math.round(value.accuracy)} m` : ''}</dd></div>
            </dl>
            {outside && <p className="mt-2 flex items-center gap-1.5 text-xs text-uncertain-strong"><AlertTriangle size={13} />This is outside Bengaluru. Reports are only accepted inside the city.</p>}
          </>
        ) : 'No location selected yet. Use GPS, search, or tap the map.'}
      </div>
    </div>
  )
}
