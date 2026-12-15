import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BatteryLow, Eye, EyeOff, Layers, X } from 'lucide-react'
import { useIsDesktop } from '../hooks/useMedia'
import { TERRAIN_EXAGGERATION } from '../map/baseStyle'
import { LAYERS, PRESETS, type LayerDef } from '../map/registry'
import { layerVisible, mapActions, mapStore, useMap, type MapState } from '../map/store'
import type { PresetId, TimeSegment } from '../map/types'
import { ago, dateOnly } from '../services/time'
import KindBadge from './KindBadge'
import Swatch from './Swatch'
import { uiStore, useUi } from './ui'

const TIME_NAME: Record<TimeSegment, string> = { past: 'Past', now: 'Now', forecast: 'Forecast', simulation: 'Simulation' }

function sourceLine(d: LayerDef, s: Pick<MapState, 'geoStatus' | 'rainfall' | 'rainError' | 'geoError'>): string {
  if (d.id === 'rain') return s.rainfall?.fetched_at ? `Open-Meteo (CC BY 4.0), fetched ${ago(s.rainfall.fetched_at)}` : `Open-Meteo. ${s.rainError ?? 'No forecast available'}`
  if (d.id === 'reports') return 'MalleHaadi community, updated live'
  if (d.id === 'buildings') return 'OpenStreetMap via Protomaps, ODbL'
  const src = d.sourceId ? s.geoStatus?.sources.find((x) => x.source_id === d.sourceId) : null
  if (!src) return d.sourceId && s.geoError ? `${d.fallbackSource}. Freshness unknown: ${s.geoError}` : d.fallbackSource
  const lic = src.source_id === 'osm' ? 'ODbL' : src.source_id === 'mapterhorn' ? 'free with attribution' : 'sources cited per record'
  const name = src.source_id === 'osm' ? 'OpenStreetMap' : src.source_id === 'mapterhorn' ? 'Mapterhorn, Copernicus GLO-30' : 'News and official records'
  return `${name} (${lic})${src.snapshot_at ? `, data from ${dateOnly(src.snapshot_at)}` : ''}`
}

function Row({ d }: { d: LayerDef }) {
  const [set, zoom, time, status, rainfall, rainError, geoError, hasSim, mode] = useMap((s) => [s.layers[d.id], s.zoom, s.time.segment, s.geoStatus, s.rainfall, s.rainError, s.geoError, !!s.sim, s.mode] as const)
  const low = useMap((s) => s.lowPower)
  const hidden = set.on && !layerVisible(mapStore.get(), d.id)
  const tooFar = d.minZoom != null && zoom < d.minZoom
  const note = !set.on ? null
    : d.id === 'simulation' && !hasSim ? 'Appears after you run a simulation.'
    : d.id === 'terrain' && low ? 'Off in low power mode.'
    : hidden ? `Not shown in the ${TIME_NAME[time]} view. Switch to ${d.times.map((t) => TIME_NAME[t]).join(' or ')}.`
    : d.id === 'buildings' && (low || mode === '2d') ? 'Flat footprints in 2D. Switch to 3D for volumes.'
    : tooFar ? 'Zoom in to see this layer.' : null
  return (
    <li className="py-2.5">
      <div className="flex items-start gap-2.5">
        <button type="button" role="switch" aria-checked={set.on} aria-label={`${d.label} layer`} onClick={() => mapActions.setLayer(d.id, { on: !set.on })}
          className={`mt-px grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors ${set.on ? 'bg-brand-700 text-white' : 'bg-field text-ink-mute hover:text-ink'}`}>
          {set.on ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2"><span className={`text-[13.5px] font-semibold ${set.on ? 'text-ink' : 'text-ink-soft'}`}>{d.label}</span><KindBadge kind={d.kind} label={d.kindLabel} /></div>
          {note && <p className="mt-0.5 text-[11.5px] font-medium text-uncertain-strong">{note}</p>}
          {set.on && (
            <>
              <p className="mt-0.5 text-[12px] leading-snug text-ink-soft">{d.note}</p>
              {d.legend.length > 0 && <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">{d.legend.map((l) => <li key={l.label} className="flex items-center gap-1.5 text-[11.5px] text-ink"><Swatch {...l} />{l.label}</li>)}</ul>}
              <div className="mt-1.5 flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2 text-[11.5px] text-ink-soft">Opacity
                  <input type="range" min={0.1} max={1} step={0.05} value={set.opacity} onChange={(e) => mapActions.setLayer(d.id, { opacity: Number(e.target.value) })} className="rr-range flex-1" aria-label={`${d.label} opacity`} />
                </label>
                <span className="tnum w-8 text-right text-[11.5px] text-ink-mute">{Math.round(set.opacity * 100)}%</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-ink-mute">{sourceLine(d, { geoStatus: status, rainfall, rainError, geoError })}</p>
            </>
          )}
        </div>
      </div>
    </li>
  )
}

export default function LayerManager() {
  const open = useUi((s) => s.layersOpen)
  const [preset, lowPower, mode] = useMap((s) => [s.preset, s.lowPower, s.mode] as const)
  const root = useRef<HTMLDivElement>(null)
  const setOpen = (layersOpen: boolean) => uiStore.set({ layersOpen })
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus() } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])
  // on a phone the list is a sheet above the section panel, so it leaves the map's stacking context
  const desktop = useIsDesktop()
  const place = (el: ReactNode) => (desktop ? el : createPortal(el, document.body))
  const groups = [...new Set(LAYERS.map((l) => l.group))]
  return (
    <div ref={root}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="map-layers" aria-label="Map layers" className={`map-btn gap-2 px-3 ${open ? '!bg-brand-700 !text-white' : ''}`}><Layers size={18} aria-hidden /><span className="hidden text-[13px] font-semibold xl:inline">Layers</span></button>
      {open && place(
        <div id="map-layers" role="dialog" aria-label="Map layers" className="animate-fade-in fixed inset-x-0 bottom-0 z-50 flex max-h-[78%] flex-col overflow-hidden rounded-t-[26px] border border-line bg-white shadow-float lg:absolute lg:inset-x-auto lg:bottom-auto lg:right-0 lg:top-[52px] lg:max-h-[min(70vh,680px)] lg:w-[348px] lg:rounded-[20px]">
          <header className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3.5"><h2 className="font-display text-base font-bold">Map layers</h2><button type="button" onClick={() => setOpen(false)} aria-label="Close layers" className="btn btn-ghost !p-1.5"><X size={17} /></button></header>
          <div className="flex shrink-0 gap-1.5 flex-wrap border-b border-line px-4 pb-3" role="group" aria-label="Layer presets">
            {(Object.keys(PRESETS) as PresetId[]).map((p) => <button key={p} type="button" aria-pressed={preset === p} onClick={() => mapActions.applyPreset(p)} className={`chip !px-3 !py-1.5 !text-[12.5px] ${preset === p ? 'chip-on' : ''}`}>{PRESETS[p].label}</button>)}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
            {groups.map((g) => (
              <section key={g} className="pt-3"><h3 className="eyebrow">{g}</h3><ul className="divide-y divide-line/70">{LAYERS.filter((l) => l.group === g).map((d) => <Row key={d.id} d={d} />)}</ul></section>
            ))}
            {mode === 'terrain' && <p className="mt-1 rounded-xl bg-field px-3 py-2 text-[12px] text-ink-soft">Terrain view stretches height {TERRAIN_EXAGGERATION}x so gentle slopes are visible. It shows land shape, not flood depth.</p>}
            <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl bg-field px-3 py-2.5">
              <BatteryLow size={18} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />
              <span className="flex-1 text-[13px]"><span className="block font-semibold">Low power map</span><span className="block text-[12px] leading-snug text-ink-soft">No 3D buildings, terrain or haze, and standard sharpness. Remembered on this device.</span></span>
              <input type="checkbox" checked={lowPower} onChange={(e) => mapActions.setLowPower(e.target.checked)} className="mt-1 h-4 w-4 accent-[#0a4456]" />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
