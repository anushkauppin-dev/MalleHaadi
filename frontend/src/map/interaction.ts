import type { Map as MlMap, MapGeoJSONFeature, MapMouseEvent, PointLike } from 'maplibre-gl'
import { mapStore } from './store'
import type { LonLat, Selection } from './types'

const POINTS = ['reports-hazard', 'reports-clear', 'up-doc', 'incidents', 'up-osm', 'up-osm-dots']
const ROUTES = ['route-solid', 'route-block', 'route-dash', 'route-dots', 'route-alt']
const AFFECTED = ['closed-icon', 'closed-line', 'affected-line']
const SOURCE_KIND: Record<string, Selection['kind']> = { reports: 'report', underpasses: 'underpass', incidents: 'incident', roads: 'segment', affected: 'segment', 'route-parts': 'routePart', 'closed-points': 'segment' }

/** Nearest thing to the pointer, in the order people expect: points, then routes, then roads, then rain cells. */
function pick(m: MlMap, e: MapMouseEvent, touch: boolean): MapGeoJSONFeature | null {
  const at = (r: number): [PointLike, PointLike] => [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]]
  const q = (layers: string[], r: number) => { const l = layers.filter((x) => m.getLayer(x)); return m.queryRenderedFeatures(at(r), { layers: l })[0] ?? null }
  const s = mapStore.get()
  const t = touch ? 2 : 1
  return q(['closed-icon'], 2) ?? q(POINTS, 5 * t) ?? q(ROUTES, 5 * t) ?? q(AFFECTED, 4 * t) ?? (s.section === 'weather' ? q(['rain-fill', 'rain-null'], 0) : q(['roads-hit'], 3 * t))
}

const nameOf = (f: MapGeoJSONFeature) => {
  const p = f.properties
  switch (f.source) {
    case 'reports': return p.observation === 'passable' ? 'Community report: passable' : `Community report: ${String(p.category).replace(/_/g, ' ')}`
    case 'underpasses': return `${p.name ?? 'Unnamed underpass'}${p.record_kind === 'documented' ? ' · flooding on record' : ' · flood history unknown'}`
    case 'incidents': return `${p.name} · past flooding`
    case 'affected': case 'closed-points': return `${p.name ?? 'Unnamed road'} · ${p.blocked ? 'closed' : 'affected'} in this simulation`
    case 'routes': return `${p.label} · tap to select`
    case 'route-parts': return String(p.label)
    case 'roads': return p.name ?? p.ref ?? `Unnamed ${String(p.road_class ?? 'road').replace(/_/g, ' ')}`
    default: return ''
  }
}

export function bindInteraction(m: MlMap) {
  const tip = document.createElement('div')
  tip.className = 'rr-tip'; tip.setAttribute('aria-hidden', 'true')
  m.getContainer().appendChild(tip)
  let hovered: { source: string; sourceLayer?: string; id: string | number } | null = null
  const clearHover = () => { if (hovered) m.setFeatureState(hovered, { hover: false }); hovered = null; tip.style.opacity = '0' }
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches

  if (fine) {
    let queued: MapMouseEvent | null = null
    m.on('mousemove', (e) => {
      if (queued) { queued = e; return }
      queued = e
      requestAnimationFrame(() => {
        const ev = queued!; queued = null
        if (mapStore.get().pick || m.isMoving()) { clearHover(); return }
        const f = pick(m, ev, false)
        m.getCanvas().style.cursor = f ? 'pointer' : ''
        const id = f?.id
        if (!f || id == null || f.source === 'rain') { clearHover(); return }
        if (!hovered || hovered.id !== id || hovered.source !== f.source) {
          clearHover()
          hovered = { source: f.source, ...(f.sourceLayer ? { sourceLayer: f.sourceLayer } : {}), id }
          m.setFeatureState(hovered, { hover: true })
          tip.textContent = nameOf(f)
        }
        tip.style.opacity = '1'
        tip.style.transform = `translate(${ev.point.x + 14}px, ${ev.point.y + 14}px)`
      })
    })
    m.on('mouseout', clearHover)
    m.on('movestart', clearHover)
  }

  m.on('click', (e) => {
    const s = mapStore.get()
    const at: LonLat = [e.lngLat.lng, e.lngLat.lat]
    if (s.pick) { s.pick.onPick({ lat: at[1], lng: at[0] }); return }
    const f = pick(m, e, !fine)
    if (!f) {
      if (s.section === 'weather') { mapStore.set({ selection: null }); return }
      mapStore.set({ selection: { kind: 'location', id: at.join(), at } }); return
    }
    const p = f.properties
    if (f.source === 'routes') { s.routes?.onRoute?.(String(p.id)); return }
    if (f.source === 'route-parts') { s.routes?.onPart?.(String(p.routeId), String(p.id)); return }
    if (f.source === 'rain') { mapStore.set({ selection: { kind: 'raincell', id: String(p.cell_id), at } }); return }
    const kind = SOURCE_KIND[f.source]
    const pos: LonLat = f.geometry.type === 'Point' ? (f.geometry.coordinates as LonLat) : at
    if (kind === 'segment') mapStore.set({ selection: { kind, id: String(p.segment_id), at: pos, name: p.name ?? null } })
    else if (kind === 'underpass' || kind === 'incident' || kind === 'report') mapStore.set({ selection: { kind, id: String(p.id), at: pos } })
  })
  const sync = () => mapStore.set({ zoom: Math.round(m.getZoom() * 10) / 10, bearing: Math.round(m.getBearing()) })
  m.on('moveend', sync); m.on('rotate', sync)
}
