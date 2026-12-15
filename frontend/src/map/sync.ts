import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { SKY, TERRAIN_EXAGGERATION } from './baseStyle'
import { PITCH } from './camera'
import { prefersReducedMotion } from './motion'
import { BINDINGS } from './overlays'
import { syncPins } from './pins'
import { RAIN_STEPS } from './registry'
import { syncRoutes } from './routesOverlay'
import { layerVisible, mapStore, type MapState } from './store'
import type { Selection } from './types'

const src = (m: MlMap, id: string) => m.getSource(id) as GeoJSONSource | undefined
const DOC = ['==', ['get', 'record_kind'], 'documented'], OSM = ['!=', ['get', 'record_kind'], 'documented']

function applyLayers(m: MlMap, s: MapState) {
  const flat = s.mode === '2d' || s.lowPower
  for (const b of BINDINGS) {
    let on = layerVisible(s, b.owner)
    if (b.owner === 'buildings' && flat) on = false
    m.setLayoutProperty(b.id, 'visibility', on ? 'visible' : 'none')
    if (on) for (const [prop, f] of b.paint) m.setPaintProperty(b.id, prop as never, f(s.layers[b.owner].opacity) as never)
  }
  // terrain view needs stronger relief: the city's slopes are gentle
  if (s.mode === 'terrain') m.setPaintProperty('hillshade', 'hillshade-exaggeration', 0.9 * s.layers.terrain.opacity)
  else m.setPaintProperty('hillshade', 'hillshade-exaggeration', 0.55 * s.layers.terrain.opacity)
  // 2D shows footprints, 3D shows volumes
  m.setLayoutProperty('buildings', 'visibility', s.layers.buildings.on && flat ? 'visible' : 'none')
  m.setLayoutProperty('sim-tint', 'visibility', s.sim && s.time.segment === 'simulation' ? 'visible' : 'none')
}

function applyCamera(m: MlMap, s: MapState, animate: boolean) {
  if (s.mode === 'terrain' && !s.lowPower) m.setTerrain({ source: 'dem-terrain', exaggeration: TERRAIN_EXAGGERATION })
  else if (m.getTerrain()) m.setTerrain(null)
  m.setLayoutProperty('hillshade', 'visibility', (layerVisible(s, 'terrain') || s.mode === 'terrain') && !s.lowPower ? 'visible' : 'none')
  m.setSky(s.lowPower ? undefined as never : SKY)
  if (animate) m.easeTo({ pitch: PITCH[s.mode], duration: prefersReducedMotion() ? 0 : 900, easing: (t) => 1 - Math.pow(1 - t, 3) })
}

/** Rainfall: hours are flattened to h0..h23 so changing the hour is a paint update, not a data reload. */
function applyRainData(m: MlMap, s: MapState) {
  const r = s.rainfall
  src(m, 'rain')?.setData({
    type: 'FeatureCollection',
    features: (r?.cells.features ?? []).map((f) => ({
      type: 'Feature' as const, geometry: f.geometry, id: f.id,
      properties: { cell_id: f.properties.cell_id, ...Object.fromEntries(f.properties.mm.flatMap((v, i) => (v == null ? [] : [[`h${i}`, v]]))) },
    })),
  })
}
function applyRainHour(m: MlMap, s: MapState) {
  const k = `h${s.time.segment === 'forecast' ? s.time.hour : 0}`
  const steps = RAIN_STEPS.slice(1).flatMap((x) => [x.min, x.color])
  m.setFilter('rain-fill', ['has', k]); m.setFilter('rain-null', ['!', ['has', k]])
  m.setPaintProperty('rain-fill', 'fill-color', ['step', ['get', k], RAIN_STEPS[0].color, ...steps] as never)
  m.setLayoutProperty('rain-labels', 'text-field', ['case', ['has', k], ['concat', ['number-format', ['get', k], { 'max-fraction-digits': 1 }], ' mm'], 'No data'] as never)
  m.setPaintProperty('rain-labels', 'text-color', ['case', ['!', ['has', k]], '#5d717a', ['>=', ['get', k], 7.6], '#123c6b', '#1d5c97'] as never)
}

function applyFilters(m: MlMap, s: MapState) {
  const only = (ids: string[] | null) => (ids ? [['in', ['get', 'id'], ['literal', ids]]] : [])
  const y = s.time.segment === 'past' ? s.time.year : 'all'
  const inc = [...only(s.only.incidents), ...(y === 'all' ? [] : y === 'undated' ? [['==', ['get', 'source_year'], null]] : [['==', ['get', 'source_year'], y]])]
  for (const id of ['incidents', 'incidents-halo']) m.setFilter(id, inc.length ? ['all', ...inc] as never : null)
  for (const id of ['reports-hazard', 'reports-clear']) m.setFilter(id, ['all', [id === 'reports-clear' ? '==' : '!=', ['get', 'observation'], 'passable'], ...only(s.only.reports)] as never)
  for (const id of ['up-doc', 'up-doc-halo']) m.setFilter(id, ['all', DOC, ...only(s.only.underpasses)] as never)
  for (const id of ['up-osm', 'up-osm-halo', 'up-osm-dots']) m.setFilter(id, OSM as never)
}

// --- selection
const STATE: Partial<Record<Selection['kind'], { source: string; sourceLayer?: string }>> = {
  segment: { source: 'roads', sourceLayer: 'roads' }, underpass: { source: 'underpasses' }, incident: { source: 'incidents' }, report: { source: 'reports' }, routePart: { source: 'route-parts' },
}
function applySelection(m: MlMap, s: Selection | null, prev: Selection | null) {
  for (const [x, on] of [[prev, false], [s, true]] as const) {
    const t = x && STATE[x.kind]
    if (t && x) m.setFeatureState({ ...t, id: x.kind === 'routePart' ? `${x.routeId}|${x.id}` : x.id }, { selected: on })
    if (x?.kind === 'segment' && m.getSource('affected')) m.setFeatureState({ source: 'affected', id: x.id }, { selected: on })
  }
  m.setFilter('rain-selected', ['==', ['get', 'cell_id'], s?.kind === 'raincell' ? s.id : ''])
  if (s?.kind !== 'segment' && s?.kind !== 'underpass') src(m, 'selected-line')?.setData({ type: 'FeatureCollection', features: [] })
}

function applySim(m: MlMap, s: MapState) {
  const r = s.sim?.stage === 'after' ? s.sim.result : null
  const none = { type: 'FeatureCollection' as const, features: [] }
  src(m, 'affected')?.setData(r?.affected_edges ?? none)
  // closed sections can be only a few metres long, so each also gets a sign at its middle
  src(m, 'closed-points')?.setData({ type: 'FeatureCollection', features: (r?.affected_edges.features ?? []).filter((f) => f.properties.blocked).map((f) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)] }, properties: { segment_id: f.properties.segment_id, name: f.properties.name, blocked: true } })) })
  src(m, 'event-areas')?.setData(r?.event_areas ?? none)
}

/** Pushes store changes to the live style. Only property, data and filter updates: never setStyle. */
export function startSync(m: MlMap) {
  const s0 = mapStore.get()
  applyCamera(m, s0, false); applyLayers(m, s0); applyRainData(m, s0); applyRainHour(m, s0); applyFilters(m, s0); applySim(m, s0)
  applySelection(m, s0.selection, null); syncRoutes(m, s0.routes, null); syncPins(m, s0.pins)
  mapStore.subscribe((s, p) => {
    const ch = (...k: (keyof MapState)[]) => k.some((x) => s[x] !== p[x])
    if (ch('lowPower')) m.setPixelRatio(s.lowPower ? 1 : window.devicePixelRatio)
    if (ch('mode', 'lowPower')) applyCamera(m, s, true)
    if (ch('layers', 'time', 'mode', 'lowPower', 'sim')) applyLayers(m, s)
    if (ch('layers') && s.layers.terrain !== p.layers.terrain) applyCamera(m, s, false)
    if (ch('rainfall')) applyRainData(m, s)
    if (ch('rainfall', 'time')) applyRainHour(m, s)
    if (ch('only', 'time')) applyFilters(m, s)
    if (ch('selection')) applySelection(m, s.selection, p.selection)
    if (ch('sim')) applySim(m, s)
    if (ch('routes')) syncRoutes(m, s.routes, p.routes)
    if (ch('pins')) syncPins(m, s.pins)
    if (ch('pick')) {
      m.getCanvas().style.cursor = s.pick ? 'crosshair' : ''
      // a flat view makes precise placing easier; the chosen mode comes back afterwards
      if (!!s.pick !== !!p.pick && s.mode !== '2d') m.easeTo({ pitch: s.pick ? 0 : PITCH[s.mode], duration: prefersReducedMotion() ? 0 : 500 })
    }
  })
}
