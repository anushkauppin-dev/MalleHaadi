import type { LayerSpecification, Map as MlMap } from 'maplibre-gl'
import { TILES_URL } from '../services/api'
import { MAPPED, UNIFORM } from './baseStyle'
import { SUSC_STOPS } from './registry'
import type { LayerId } from './types'

const EMPTY = { type: 'FeatureCollection' as const, features: [] }
/** style layers owned by each user-facing layer: [id, [paint property, value at full opacity | function]] */
type Op = (o: number) => unknown
interface Binding { id: string; owner: LayerId; paint: [string, Op][] }
export const BINDINGS: Binding[] = []

const sel = (on: unknown, hover: unknown, off: unknown) => ['case', ['boolean', ['feature-state', 'selected'], false], on, ['boolean', ['feature-state', 'hover'], false], hover, off]
const roadW = (k: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 11, 1 * k, 13, 1.8 * k, 15, 4 * k, 18, 13 * k]
const round = { 'line-cap': 'round', 'line-join': 'round' } as const

export function addOverlays(map: MlMap) {
  const below = (pred: (l: LayerSpecification) => boolean) => map.getStyle().layers.find(pred)?.id
  const firstLabel = below((l) => l.type === 'symbol')
  const firstRoad = below((l) => l.id.startsWith('roads_tunnels'))
  const geo = (id: string, extra: object = {}) => map.addSource(id, { type: 'geojson', data: EMPTY, ...extra })
  const add = (owner: LayerId | null, l: object, before: string | undefined, paint: [string, Op][] = []) => {
    const spec = { ...(l as LayerSpecification & { paint?: Record<string, unknown> }) }
    if (owner) BINDINGS.push({ id: spec.id, owner, paint })
    map.addLayer({ ...spec, paint: { ...spec.paint, ...Object.fromEntries(paint.map(([k, f]) => [k, f(1)])) } } as LayerSpecification, before)
  }

  map.addSource('roads', { type: 'vector', tiles: [`${TILES_URL}/mvt_roads/{z}/{x}/{y}`], minzoom: 11, maxzoom: 15, promoteId: { roads: 'segment_id' } })
  map.addSource('hydro', { type: 'vector', tiles: [`${TILES_URL}/mvt_water/{z}/{x}/{y}`], minzoom: 9, maxzoom: 15 })
  for (const id of ['rain', 'event-areas', 'nav-done', 'accuracy', 'closed-points']) geo(id)
  for (const id of ['incidents', 'underpasses', 'reports']) geo(id, { promoteId: 'id' })
  geo('affected', { promoteId: 'segment_id' })
  geo('routes', { promoteId: 'id' }); geo('route-parts', { promoteId: 'key' }); geo('reveal', { lineMetrics: true }); geo('selected-line')

  // whole-map tint while a simulation is on screen
  map.addLayer({ id: 'sim-tint', type: 'background', layout: { visibility: 'none' }, paint: { 'background-color': '#f3dcae', 'background-opacity': 0.3 } }, firstRoad)

  // --- ground
  add('water', { id: 'hydro-water', type: 'fill', source: 'hydro', 'source-layer': 'water', paint: { 'fill-color': '#a5d0e0', 'fill-outline-color': '#6fb0c8' } }, firstRoad, [['fill-opacity', (o) => 0.9 * o]])
  const drainW = ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 1.3, 16, 3.5]
  add('water', { id: 'hydro-drains', type: 'line', source: 'hydro', 'source-layer': 'drains', minzoom: 10, filter: ['!', ['to-boolean', ['get', 'is_tunnel']]], layout: round, paint: { 'line-color': '#3d93b3', 'line-width': drainW } }, firstRoad, [['line-opacity', (o) => 0.8 * o]])
  add('water', { id: 'hydro-drains-covered', type: 'line', source: 'hydro', 'source-layer': 'drains', minzoom: 12, filter: ['to-boolean', ['get', 'is_tunnel']], paint: { 'line-color': '#3d93b3', 'line-width': drainW, 'line-dasharray': [2, 1.6] } }, firstRoad, [['line-opacity', (o) => 0.7 * o]])
  add('water', { id: 'hydro-labels', type: 'symbol', source: 'hydro', 'source-layer': 'water', minzoom: 13.5, filter: ['has', 'name'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'], 'text-size': 11.5, 'text-max-width': 7 }, paint: { 'text-color': '#2f7894', 'text-halo-color': '#e8f4f8', 'text-halo-width': 1.2 } }, undefined, [['text-opacity', (o) => o]])

  // --- rainfall: null cells are hatched, never tinted as 0
  add('rain', { id: 'rain-fill', type: 'fill', source: 'rain', paint: { 'fill-color': '#f7fbfc' } }, firstRoad, [['fill-opacity', (o) => 0.72 * o]])
  add('rain', { id: 'rain-null', type: 'fill', source: 'rain', paint: { 'fill-pattern': 'rr-hatch' } }, firstRoad, [['fill-opacity', (o) => o]])
  add('rain', { id: 'rain-grid', type: 'line', source: 'rain', paint: { 'line-color': '#ffffff', 'line-width': 1.4 } }, firstRoad, [['line-opacity', (o) => 0.9 * o]])
  add('rain', { id: 'rain-selected', type: 'line', source: 'rain', filter: ['==', ['get', 'cell_id'], ''], paint: { 'line-color': '#0a4456', 'line-width': 3 } }, firstLabel, [['line-opacity', (o) => o]])
  add('rain', { id: 'rain-labels', type: 'symbol', source: 'rain', minzoom: 8.5, layout: { 'text-field': '', 'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 12, 15], 'text-allow-overlap': true }, paint: { 'text-color': '#1d5c97', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } }, undefined, [['text-opacity', (o) => o]])

  // --- roads. A nearly invisible hit layer keeps every road clickable when the index is off.
  const susc = ['case', ['has', 'susceptibility'], ['interpolate', ['linear'], ['get', 'susceptibility'], ...SUSC_STOPS.flat()], '#b3c3c9']
  add('roads', { id: 'roads-susc-none', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 13, filter: ['!', ['has', 'susceptibility']], layout: round, paint: { 'line-color': '#b3c3c9', 'line-width': roadW(0.5) } }, firstLabel, [['line-opacity', (o) => 0.8 * o]])
  add('roads', { id: 'roads-susc', type: 'line', source: 'roads', 'source-layer': 'roads', filter: ['has', 'susceptibility'], layout: { ...round, 'line-sort-key': ['coalesce', ['get', 'susceptibility'], 0] }, paint: { 'line-color': susc, 'line-width': roadW(0.85) } }, firstLabel, [['line-opacity', (o) => ['interpolate', ['linear'], ['zoom'], 11, ['interpolate', ['linear'], ['get', 'susceptibility'], 0.08, 0.15 * o, 0.3, 0.95 * o], 14, 0.9 * o]]])
  map.addLayer({ id: 'roads-state', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 12.5, layout: round, paint: { 'line-color': sel('#0a4456', '#1f6f84', '#1f6f84') as never, 'line-width': roadW(1.7) as never, 'line-opacity': sel(0.95, 0.4, 0) as never } }, firstLabel)
  map.addLayer({ id: 'roads-hit', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 12.5, paint: { 'line-color': '#000', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 5, 16, 12], 'line-opacity': 0.001 } }, firstLabel)
  map.addLayer({ id: 'selected-line-casing', type: 'line', source: 'selected-line', layout: round, paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.9 } }, firstLabel)
  map.addLayer({ id: 'selected-line', type: 'line', source: 'selected-line', layout: round, paint: { 'line-color': '#0a4456', 'line-width': 6 } }, firstLabel)

  // --- simulation
  add('simulation', { id: 'event-fill', type: 'fill', source: 'event-areas', paint: { 'fill-pattern': 'rr-sim-hatch' } }, firstLabel, [['fill-opacity', (o) => 0.55 * o]])
  add('simulation', { id: 'event-line', type: 'line', source: 'event-areas', paint: { 'line-color': '#b06c0c', 'line-width': 2, 'line-dasharray': [3, 2] } }, firstLabel, [['line-opacity', (o) => o]])
  add('simulation', { id: 'affected-glow', type: 'line', source: 'affected', layout: round, paint: { 'line-color': '#f3b24a', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 13, 6, 16, 16], 'line-blur': 2 } }, firstLabel, [['line-opacity', (o) => 0.45 * o]])
  add('simulation', { id: 'affected-line', type: 'line', source: 'affected', filter: ['!', ['get', 'blocked']], layout: round, paint: { 'line-color': ['case', ['==', ['get', 'scenario_hazard'], null], '#7c8f97', ['step', ['get', 'scenario_hazard'], '#e6b65c', 0.15, '#d98a1b', 0.4, '#dd6f31', 0.7, '#c2331f']], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 13, 2.6, 16, 7] } }, firstLabel, [['line-opacity', (o) => 0.95 * o]])

  // --- routes: ghost under, casing, parts by pattern, reveal on top
  const w = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 10, a, 16, b]
  const R = 'routes' as const
  const isSel = ['boolean', ['get', 'selected'], false]
  add(R, { id: 'route-alt-casing', type: 'line', source: 'routes', filter: ['all', ['!', isSel], ['!', ['get', 'ghost']]], layout: round, paint: { 'line-color': '#ffffff', 'line-width': w(6, 12) } }, firstLabel, [['line-opacity', (o) => 0.95 * o]])
  add(R, { id: 'route-alt', type: 'line', source: 'routes', filter: ['all', ['!', isSel], ['!', ['get', 'ghost']]], layout: round, paint: { 'line-color': '#86a2ac', 'line-width': w(3.5, 8) } }, firstLabel, [['line-opacity', (o) => o]])
  add(R, { id: 'route-glow', type: 'line', source: 'routes', filter: ['all', isSel, ['!', ['get', 'ghost']]], layout: round, paint: { 'line-color': '#0a4456', 'line-width': w(14, 26), 'line-blur': 8 } }, firstLabel, [['line-opacity', (o) => 0.28 * o]])
  add(R, { id: 'route-casing', type: 'line', source: 'routes', filter: ['all', isSel, ['!', ['get', 'ghost']]], layout: round, paint: { 'line-color': '#ffffff', 'line-width': w(8.5, 16) } }, firstLabel, [['line-opacity', (o) => o]])
  const parts = (id: string, pattern: string, extra: object, cap = 'round') =>
    add(R, { id, type: 'line', source: 'route-parts', filter: ['==', ['get', 'pattern'], pattern], layout: { 'line-cap': cap, 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': w(5.5, 11), ...extra } }, firstLabel, [['line-opacity', (o) => o]])
  parts('route-solid', 'solid', {}); parts('route-block', 'block', { 'line-dasharray': [2.2, 0.9] }, 'butt'); parts('route-dash', 'dash', { 'line-dasharray': [1.1, 0.8] }, 'butt')
  parts('route-dots', 'dots', { 'line-dasharray': [0.01, 1.5] })
  map.addLayer({ id: 'route-part-state', type: 'line', source: 'route-parts', layout: round, paint: { 'line-color': '#062a36', 'line-width': w(10, 19) as never, 'line-opacity': sel(0.5, 0.22, ['case', ['boolean', ['get', 'highlight'], false], 0.4, 0]) as never } }, 'route-solid')
  map.addLayer({ id: 'nav-done', type: 'line', source: 'nav-done', layout: round, paint: { 'line-color': '#a9bac0', 'line-width': w(6, 11.5) as never } }, firstLabel)
  add(R, { id: 'route-ghost', type: 'line', source: 'routes', filter: ['get', 'ghost'], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#42616b', 'line-width': w(3.5, 6), 'line-dasharray': [2.2, 1.6] } }, firstLabel, [['line-opacity', (o) => 0.9 * o]])
  map.addLayer({ id: 'route-reveal', type: 'line', source: 'reveal', layout: { ...round, visibility: 'none' }, paint: { 'line-width': w(6, 12) as never, 'line-color': '#0a4456' } }, firstLabel)
  add('simulation', { id: 'closed-casing', type: 'line', source: 'affected', filter: ['get', 'blocked'], layout: round, paint: { 'line-color': '#ffffff', 'line-width': w(8, 16) } }, firstLabel, [['line-opacity', (o) => o]])
  add('simulation', { id: 'closed-line', type: 'line', source: 'affected', filter: ['get', 'blocked'], paint: { 'line-color': '#c2331f', 'line-width': w(5, 11), 'line-dasharray': [1, 0.7] } }, firstLabel, [['line-opacity', (o) => o]])
  map.addLayer({ id: 'affected-state', type: 'line', source: 'affected', layout: round, paint: { 'line-color': '#0a4456', 'line-width': w(7, 14) as never, 'line-opacity': sel(0.6, 0.3, 0) as never } }, firstLabel)

  map.addLayer({ id: 'accuracy', type: 'fill', source: 'accuracy', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.14, 'fill-outline-color': ['get', 'color'] } }, firstLabel)

  // --- points. A circle under each symbol carries hover and selection.
  const halo = (owner: LayerId, id: string, source: string, color: string, filter: unknown, dy = 0) =>
    add(owner, { id, type: 'circle', source, ...(filter ? { filter } : {}), paint: { 'circle-color': color, 'circle-radius': sel(22, 17, 0), 'circle-opacity': sel(0.28, 0.2, 0), 'circle-stroke-color': color, 'circle-stroke-width': sel(2.5, 0, 0), 'circle-translate': [0, dy], 'circle-pitch-alignment': 'viewport' } }, undefined)
  const text = (size = 11.5) => ({ 'text-font': ['Noto Sans Medium'], 'text-size': size, 'text-anchor': 'top', 'text-offset': [0, 1.25], 'text-max-width': 9, 'text-optional': true })
  const doc = ['==', ['get', 'record_kind'], 'documented'], osm = ['!=', ['get', 'record_kind'], 'documented']
  const osmO: Op = (o) => ['interpolate', ['linear'], ['zoom'], 11, 0.35 * o, 13, 0.7 * o]
  add('osmUnderpasses', { id: 'up-osm-dots', type: 'circle', source: 'underpasses', minzoom: 11, maxzoom: 13.6, filter: osm, paint: { 'circle-color': '#ffffff', 'circle-stroke-color': '#5d7d88', 'circle-stroke-width': 1.2, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.4, 13.6, 3.4] } }, undefined, [['circle-opacity', osmO], ['circle-stroke-opacity', osmO]])
  halo('osmUnderpasses', 'up-osm-halo', 'underpasses', '#5d7d88', osm)
  add('osmUnderpasses', { id: 'up-osm', type: 'symbol', source: 'underpasses', minzoom: 13.6, filter: osm, layout: { 'icon-image': 'rr-up-osm', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13.6, 0.7, 16, 1], 'icon-allow-overlap': true } }, undefined, [['icon-opacity', (o) => o]])
  halo('incidents', 'incidents-halo', 'incidents', '#7a5bd1', null)
  add('incidents', { id: 'incidents', type: 'symbol', source: 'incidents', layout: { 'icon-image': 'rr-incident', 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.55, 13, 0.9, 15, 1.05], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 13, ['get', 'name']], ...text(11) }, paint: { 'text-color': '#563ba3', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } }, undefined, [['icon-opacity', (o) => o], ['text-opacity', (o) => o]])
  halo('underpasses', 'up-doc-halo', 'underpasses', '#0a4456', doc)
  add('underpasses', { id: 'up-doc', type: 'symbol', source: 'underpasses', filter: doc, layout: { 'icon-image': ['concat', 'rr-up-', ['get', 'current_status']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 13, 0.92, 15, 1.1], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 12.5, ['get', 'name']], ...text() }, paint: { 'text-color': '#0a4456', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 } }, undefined, [['icon-opacity', (o) => o], ['text-opacity', (o) => o]])
  halo('reports', 'reports-halo', 'reports', '#d6452d', ['!=', ['get', 'observation'], 'passable'], -10)
  halo('reports', 'reports-clear-halo', 'reports', '#0f9d74', ['==', ['get', 'observation'], 'passable'])
  const fade: Op = (o) => ['case', ['in', ['get', 'status'], ['literal', ['DISPUTED', 'EXPIRED']]], 0.5 * o, ['==', ['get', 'freshness'], 'stale'], 0.55 * o, o]
  add('reports', { id: 'reports-clear', type: 'symbol', source: 'reports', filter: ['==', ['get', 'observation'], 'passable'], layout: { 'icon-image': 'rr-passable', 'icon-allow-overlap': true } }, undefined, [['icon-opacity', fade]])
  add('reports', { id: 'reports-hazard', type: 'symbol', source: 'reports', filter: ['!=', ['get', 'observation'], 'passable'], layout: { 'icon-image': ['concat', 'rr-report-', ['get', 'severity']], 'icon-anchor': 'bottom', 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 1], 'icon-allow-overlap': true } }, undefined, [['icon-opacity', fade]])

  add('simulation', { id: 'closed-icon', type: 'symbol', source: 'closed-points', layout: { 'icon-image': 'rr-closed', 'icon-padding': 4, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 15, 1.15] } }, undefined, [['icon-opacity', (o) => o]])

  BINDINGS.push({ id: UNIFORM, owner: 'buildings', paint: [['fill-extrusion-opacity', (o) => 0.75 * o]] }, { id: MAPPED, owner: 'buildings', paint: [['fill-extrusion-opacity', (o) => 0.9 * o]] },
    { id: 'hillshade', owner: 'terrain', paint: [['hillshade-exaggeration', (o) => 0.55 * o]] })
}
