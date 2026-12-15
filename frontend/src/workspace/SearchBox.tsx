import { useEffect, useId, useRef, useState } from 'react'
import { Building2, History, Loader2, MapPin, Route as RouteIcon, Search, TrainFront, Waves, X } from 'lucide-react'
import { useGeoSearch } from '../hooks/useGeoSearch'
import { fitTo, flyTo } from '../map/camera'
import { mapActions } from '../map/store'
import { words } from '../services/time'
import type { SearchCategory, SearchResult } from '../types/geo'

const ICON: Record<SearchCategory, typeof MapPin> = { locality: MapPin, landmark: Building2, station: TrainFront, road: RouteIcon, water: Waves, underpass: RouteIcon, incident: History }
const CAT: Record<SearchCategory, string> = { locality: 'Area', landmark: 'Landmark', station: 'Station', road: 'Road', water: 'Water', underpass: 'Underpass', incident: 'Past flooding' }
export const placeNote = (r: SearchResult) => `${CAT[r.category]}${r.category === 'incident' ? '' : `, ${words(r.kind)}`}`

/** Go to a result: move the camera, highlight it and open its details. */
export function openResult(r: SearchResult) {
  const at: [number, number] = [r.lon, r.lat]
  if (r.bbox && r.category === 'road') void fitTo([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]], { maxZoom: 16.5 })
  else void flyTo(at, r.category === 'locality' ? 14.4 : 16)
  if (r.category === 'underpass') mapActions.select({ kind: 'underpass', id: r.id, at })
  else if (r.category === 'incident') mapActions.select({ kind: 'incident', id: r.id, at })
  else if (r.category === 'road') mapActions.select({ kind: 'segment', id: r.id.replace(/^road:/, ''), at, name: r.name })
  else mapActions.select({ kind: 'place', id: r.id, at, name: r.name, note: placeNote(r) })
}

export default function SearchBox() {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const { results, loading, error, settled } = useGeoSearch(open ? text : '')
  useEffect(() => { setActive(0) }, [results])
  useEffect(() => {
    const h = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', h)
    return () => document.removeEventListener('pointerdown', h)
  }, [])
  const choose = (r: SearchResult) => { setText(r.name); setOpen(false); openResult(r) }
  const show = open && text.trim().length >= 2
  return (
    <div ref={root} className="relative w-full" role="search">
      <div className="flex h-11 items-center gap-2.5 rounded-[14px] border border-white/70 bg-white px-3.5 shadow-float focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-200">
        <Search size={17} className="shrink-0 text-brand-600" aria-hidden />
        <input value={text} placeholder="Search places, roads, underpasses" aria-label="Search the map" autoComplete="off" spellCheck={false}
          role="combobox" aria-expanded={show} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={show && results[active] ? `${id}-${active}` : undefined}
          onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(results.length - 1, a + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
            else if (e.key === 'Enter' && results[active]) { e.preventDefault(); choose(results[active]); e.currentTarget.blur() }
            else if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur() }
          }}
          className="min-w-0 flex-1 bg-transparent text-[14px] font-medium outline-none placeholder:font-normal placeholder:text-ink-mute" />
        {loading ? <Loader2 size={16} className="animate-spin text-ink-mute" aria-label="Searching" /> : text && <button type="button" aria-label="Clear search" onClick={() => { setText(''); setOpen(false) }} className="text-ink-mute hover:text-ink"><X size={16} /></button>}
      </div>
      {show && (
        <ul id={`${id}-l`} role="listbox" aria-label="Search results" className="animate-fade-in absolute inset-x-0 top-full z-50 mt-1.5 max-h-[min(420px,50vh)] overflow-y-auto rounded-[16px] border border-line bg-white p-1.5 shadow-float">
          {error && <li className="px-3 py-3 text-[13px] text-blocked-strong">Search is not available: {error}</li>}
          {!error && settled && !results.length && <li className="px-3 py-3 text-[13px] text-ink-soft">Nothing called “{text.trim()}” in the mapped area. Try a shorter or different spelling.</li>}
          {loading && !results.length && <li className="px-3 py-3 text-[13px] text-ink-mute">Searching…</li>}
          {results.map((r, i) => {
            const I = ICON[r.category] ?? MapPin
            return (
              <li key={`${r.category}${r.id}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(r) }}
                className={`flex cursor-pointer items-center gap-3 rounded-[11px] px-2.5 py-2 ${i === active ? 'bg-brand-50' : ''}`}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${r.category === 'incident' ? 'bg-hist-soft text-hist-strong' : 'bg-field text-brand-600'}`}><I size={15} aria-hidden /></span>
                <span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold">{r.name}</span><span className="block truncate text-[12px] text-ink-mute">{placeNote(r)}</span></span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
