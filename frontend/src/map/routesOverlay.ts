import type { Feature, LineString } from 'geojson'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { prefersReducedMotion } from './motion'
import type { LonLat, RouteOverlay } from './types'

const PART_LAYERS = ['route-solid', 'route-block', 'route-dash', 'route-dots']
const line = (coordinates: LonLat[], properties: Record<string, unknown>): Feature<LineString> => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties })
const set = (m: MlMap, id: string, features: Feature[]) => (m.getSource(id) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
let raf = 0

/** Draws routes. Geometry changes go through setData; a new overlay key plays a one-off draw-in of the selected route. */
export function syncRoutes(m: MlMap, o: RouteOverlay | null, prev: RouteOverlay | null) {
  const routes = (o?.routes ?? []).filter((r) => r.line.length > 1)
  set(m, 'routes', routes.map((r) => line(r.line, { id: r.id, label: r.label, selected: r.id === o?.selectedId, ghost: !!r.ghost })))
  const sel = routes.find((r) => r.id === o?.selectedId)
  set(m, 'route-parts', sel ? sel.parts.filter((p) => p.line.length > 1).map((p) => line(p.line, { key: `${sel.id}|${p.id}`, id: p.id, routeId: sel.id, color: p.color, pattern: p.pattern, label: p.label, highlight: o?.highlightPartIds?.includes(p.id) ?? false })) : [])
  if (prev?.activePartId) m.setFeatureState({ source: 'route-parts', id: prev.activePartId }, { selected: false })
  if (o?.activePartId) m.setFeatureState({ source: 'route-parts', id: `${o.selectedId}|${o.activePartId}` }, { selected: true })
  const redraw = !!sel && (!prev || prev.key !== o!.key || prev.selectedId !== o!.selectedId)
  if (!sel) { stop(m); return }
  if (redraw && !prefersReducedMotion()) reveal(m, sel.line)
}

function stop(m: MlMap) {
  cancelAnimationFrame(raf); raf = 0
  if (!m.getLayer('route-reveal')) return
  m.setLayoutProperty('route-reveal', 'visibility', 'none')
  for (const id of [...PART_LAYERS, 'route-casing', 'route-glow']) m.setFilter(id, BASE[id] as never)
}

const isSel = ['boolean', ['get', 'selected'], false]
const BASE: Record<string, unknown> = {
  'route-casing': ['all', isSel, ['!', ['get', 'ghost']]], 'route-glow': ['all', isSel, ['!', ['get', 'ghost']]],
  'route-solid': ['==', ['get', 'pattern'], 'solid'], 'route-block': ['==', ['get', 'pattern'], 'block'], 'route-dash': ['==', ['get', 'pattern'], 'dash'], 'route-dots': ['==', ['get', 'pattern'], 'dots'],
}

/** One line with a moving gradient stop: cheap, and the status colours appear when the line reaches the end. */
function reveal(m: MlMap, coords: LonLat[]) {
  stop(m)
  set(m, 'reveal', [line(coords, {})])
  for (const id of [...PART_LAYERS, 'route-casing', 'route-glow']) m.setFilter(id, ['==', ['get', 'id'], '\u0000'])
  const paint = (t: number) => m.setPaintProperty('route-reveal', 'line-gradient', ['step', ['line-progress'], '#0a4456', Math.max(0.0001, Math.min(0.9999, t)), 'rgba(10,68,86,0)'] as never)
  paint(0)
  m.setLayoutProperty('route-reveal', 'visibility', 'visible')
  const t0 = performance.now(), D = 1050
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / D)
    paint(1 - Math.pow(1 - t, 2.4))
    if (t < 1) raf = requestAnimationFrame(step); else stop(m)
  }
  raf = requestAnimationFrame(step)
}
