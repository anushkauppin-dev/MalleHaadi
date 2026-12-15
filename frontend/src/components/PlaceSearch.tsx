import { useEffect, useId, useRef, useState } from 'react'
import { Crosshair, Loader2, LocateFixed, MapPin, Search, TriangleAlert, X } from 'lucide-react'
import { useGeocode } from '../hooks/useGeocode'
import type { Endpoint, GeocodeResult } from '../types'

interface Props {
  label: string
  value: Endpoint | null
  placeholder: string
  tone: 'start' | 'end'
  onSelect: (e: Endpoint) => void
  onClear?: () => void
  /** map-click pick mode */
  picking: boolean
  onTogglePick: () => void
  onLocate?: () => void
  locating?: boolean
}

export default function PlaceSearch({ label, value, placeholder, tone, onSelect, onClear, picking, onTogglePick, onLocate, locating }: Props) {
  const id = useId()
  const [text, setText] = useState(value?.name ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [typing, setTyping] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { results, loading, error, settled, providerNote } = useGeocode(typing ? text : '')

  useEffect(() => { if (!typing) setText(value?.name ?? '') }, [value, typing])
  useEffect(() => { setActive(0) }, [results])
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setTyping(false) } }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const choose = (r: GeocodeResult) => {
    onSelect({ lat: r.latitude, lng: r.longitude, name: r.name, approximate: r.is_approximate })
    setText(r.name); setOpen(false); setTyping(false)
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(results.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); choose(results[active]) }
    else if (e.key === 'Escape') { setOpen(false); setTyping(false) }
  }
  const showList = open && typing && text.trim().length >= 2
  const dot = tone === 'start' ? 'bg-brand-700 rounded-full' : 'bg-blocked rounded-[3px]'

  return (
    <div ref={ref} className="relative">
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className={`flex items-center gap-2 rounded-xl border bg-field px-3 transition-colors focus-within:border-brand-700 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(31,111,132,.18)] ${picking ? 'border-brand-700 bg-white' : 'border-transparent'}`}>
        <span className={`h-2.5 w-2.5 shrink-0 ${dot}`} aria-hidden />
        <input
          id={id} role="combobox" aria-expanded={showList} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${id}-o${active}` : undefined}
          value={text} placeholder={placeholder} autoComplete="off"
          onChange={(e) => { setText(e.target.value); setTyping(true); setOpen(true) }}
          onFocus={(e) => { e.target.select() }}
          onKeyDown={key}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-sm font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-mute"
        />
        {loading ? <Loader2 size={15} className="animate-spin text-ink-mute" aria-label="Searching" />
          : value && !typing && onClear ? <button onClick={onClear} aria-label={`Clear ${label}`} className="text-ink-mute hover:text-ink"><X size={15} /></button>
          : <Search size={15} className="text-ink-mute" aria-hidden />}
        {onLocate && (
          <button onClick={onLocate} aria-label="Use my location" title="Use my location" className="text-ink-mute hover:text-brand-600">
            {locating ? <Loader2 size={15} className="animate-spin" /> : <LocateFixed size={15} />}
          </button>
        )}
        <button onClick={onTogglePick} aria-pressed={picking} aria-label={`Pick ${label.toLowerCase()} on map`} title="Pick on map" className={picking ? 'text-brand-700' : 'text-ink-mute hover:text-brand-600'}>
          <Crosshair size={15} />
        </button>
      </div>
      {value?.approximate && !typing && (
        <p className="mt-1 flex items-center gap-1 pl-1 text-[11px] text-uncertain-strong"><TriangleAlert size={11} aria-hidden />Approximate area centre, not an exact address</p>
      )}
      {showList && (
        <ul id={`${id}-list`} role="listbox" style={{ backgroundColor: "#ffffff", zIndex: 1200 }} aria-label={`${label} suggestions`} className="animate-slide-up absolute inset-x-0 top-full z-[1000] mt-1.5 max-h-72 overflow-auto rounded-xl border border-line bg-white py-1 shadow-float">
          {loading && !results.length && <li className="flex items-center gap-2 px-3 py-3 text-sm text-ink-mute"><Loader2 size={14} className="animate-spin" />Searching Bengaluru…</li>}
          {error && <li className="px-3 py-3 text-sm text-blocked-strong">Search failed: {error}</li>}
          {settled && !error && !results.length && <li className="px-3 py-3 text-sm text-ink-mute">No places found in Bengaluru for “{text.trim()}”.</li>}
          {providerNote && <li className="px-3 py-1.5 text-[11px] text-uncertain-strong">{providerNote}</li>}
          {results.map((r, i) => (
            <li key={r.id} id={`${id}-o${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(r) }}
              className={`flex cursor-pointer items-start gap-2.5 px-3 py-2 ${i === active ? 'bg-brand-50' : ''}`}>
              <MapPin size={15} className="mt-0.5 shrink-0 text-ink-mute" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{r.name}</span>
                <span className="block truncate text-xs text-ink-mute">{r.display_name}</span>
              </span>
              {r.is_approximate && <span className="mt-0.5 shrink-0 pill pill-uncertain !text-[10px] !py-0.5">approximate</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
