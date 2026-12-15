import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { MAPPED, UNIFORM } from '../map/baseStyle'
import { mapStore } from '../map/store'
import type { LonLat } from '../map/types'
import { map3dActions, map3dStore } from './store'

const FOOT = 'x3d-footprints', FOOT_LINE = 'x3d-footprints-line', AREA = 'x3d-area', AREA_FILL = 'x3d-area-fill', AREA_LINE = 'x3d-area-line'
const EMPTY = { type: 'FeatureCollection' as const, features: [] }
const CAMPUS = new Set(['college', 'university'])

type Ring = number[][]
const inRing = (ring: Ring, [x, y]: LonLat) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }
const inPoly = (rings: Ring[], p: LonLat) => inRing(rings[0], p) && !rings.slice(1).some((r) => inRing(r, p))
function ringAround([lng, lat]: LonLat, metres: number, n = 64) {
  const dLat = metres / 111_320, dLng = metres / (111_320 * Math.cos((lat * Math.PI) / 180))
  return Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)] })
}

/**
 * Buildings for the explorer, from the map's own OpenStreetMap data and nothing invented.
 * Extrusions are drawn only where the data carries a real height. Every other building stays a flat footprint,
 * unless the viewer switches on the estimated blocks (which the app draws as a uniform 4 m box and which are labelled as estimates).
 */
export function mountBuildingLayer(m: MlMap, target: LonLat): () => void {
  m.addSource(AREA, { type: 'geojson', data: EMPTY })
  m.addLayer({ id: AREA_FILL, type: 'fill', source: AREA, filter: ['==', ['get', 'campus'], 1], paint: { 'fill-color': '#35B887', 'fill-opacity': 0.18 } }, MAPPED)
  m.addLayer({ id: FOOT, type: 'fill', source: 'basemap', 'source-layer': 'buildings', minzoom: 14, paint: { 'fill-color': '#d8dcd9', 'fill-opacity': 0.92 } }, MAPPED)
  m.addLayer({ id: FOOT_LINE, type: 'line', source: 'basemap', 'source-layer': 'buildings', minzoom: 15, paint: { 'line-color': '#8d9a9c', 'line-width': 0.6, 'line-opacity': 0.8 } }, MAPPED)
  m.addLayer({ id: AREA_LINE, type: 'line', source: AREA, filter: ['==', ['get', 'campus'], 0], paint: { 'line-color': '#0FA77B', 'line-width': 2, 'line-dasharray': [2, 2] } })

  // the app's sync code resets visibility on any store change; re-assert ours straight after it
  const apply = () => { if (m.getLayer(UNIFORM)) m.setLayoutProperty(UNIFORM, 'visibility', map3dStore.get().blocks ? 'visible' : 'none') }
  apply()
  const un1 = mapStore.subscribe(apply), un2 = map3dStore.subscribe((s, p) => { if (s.blocks !== p.blocks) apply() })

  let tries = 0
  const measure = () => {
    if (!m.getLayer(FOOT)) return
    const f = m.queryRenderedFeatures({ layers: [FOOT] })
    // tiles cut buildings at their edges, so counts are approximate
    map3dActions.info({ buildings: f.length, mapped: f.filter((x) => Number(x.properties?.height) > 0).length })
    if (map3dStore.get().info.area === 'checking' && map3dStore.get().info.phase === 'ready') {
      const hits = m.querySourceFeatures('basemap', { sourceLayer: 'landuse' }).filter((x) => {
        if (!CAMPUS.has(String(x.properties?.kind))) return false
        const g = x.geometry
        return g.type === 'Polygon' ? inPoly(g.coordinates, target) : g.type === 'MultiPolygon' ? g.coordinates.some((p) => inPoly(p, target)) : false
      })
      if (hits.length) {
        ;(m.getSource(AREA) as GeoJSONSource).setData({ type: 'FeatureCollection', features: hits.map((h) => ({ type: 'Feature', geometry: h.geometry, properties: { campus: 1 } })) })
        map3dActions.info({ area: 'campus', areaKind: String(hits[0].properties?.kind) })
      } else if (++tries >= 3) {
        ;(m.getSource(AREA) as GeoJSONSource).setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: ringAround(target, 140) }, properties: { campus: 0 } })
        map3dActions.info({ area: 'approx' })
      }
    }
  }
  m.on('idle', measure)
  return () => {
    m.off('idle', measure); un1(); un2()
    for (const id of [AREA_LINE, FOOT_LINE, FOOT, AREA_FILL]) if (m.getLayer(id)) m.removeLayer(id)
    if (m.getSource(AREA)) m.removeSource(AREA)
    if (m.getLayer(UNIFORM)) m.setLayoutProperty(UNIFORM, 'visibility', mapStore.get().mode === '2d' || mapStore.get().lowPower || !mapStore.get().layers.buildings.on ? 'none' : 'visible')
  }
}
