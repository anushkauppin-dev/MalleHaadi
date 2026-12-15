import { layers, type Flavor } from '@protomaps/basemaps'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { TILES_URL } from '../services/api'
import { RAINROUTE_FLAVOR, RR } from './flavor'

export const TERRAIN_EXAGGERATION = 2
export const MAPPED = 'buildings-3d-mapped'
export const UNIFORM = 'buildings-3d-uniform'
export const SUN = { anchor: 'map' as const, position: [1.2, 220, 38] as [number, number, number], color: '#ffffff', intensity: 0.28 }
export const SKY = { 'sky-color': '#bfdcea', 'horizon-color': '#f2f7f8', 'fog-color': '#edf3f4', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.82 }

const OSM = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>'
const POIS = ['station', 'bus_station', 'aerodrome', 'hospital', 'university', 'college', 'park', 'stadium', 'museum', 'zoo', 'library', 'forest', 'attraction', 'garden', 'peak', 'lake']

// The sprite sheet names some kinds differently and has no hospital or lake icon: those show their label only.
const POI_ICON = ['match', ['get', 'kind'], 'station', 'train_station', 'bus_station', 'bus_stop', 'college', 'university', ['hospital', 'lake'], '', ['get', 'kind']]

/** Protomaps layers recoloured by the MalleHaadi flavour, thinned for navigation, plus buildings, hillshade and terrain sources. */
export function buildBaseStyle(flavor: Flavor = RAINROUTE_FLAVOR): StyleSpecification {
  const base = location.origin + '/basemap'
  const out: LayerSpecification[] = []
  for (const raw of layers('basemap', flavor, { lang: 'en' })) {
    const l = raw as LayerSpecification
    if (l.id === 'address_label' || l.id === 'roads_oneway') continue
    if (l.id === 'pois' && l.type === 'symbol') {
      out.push({ ...l, minzoom: 14.5, filter: ['in', ['get', 'kind'], ['literal', POIS]], layout: { ...l.layout, 'icon-image': POI_ICON as never }, paint: { ...l.paint, 'text-halo-color': '#f7fafb', 'text-color': ['match', ['get', 'kind'], ['park', 'forest', 'garden', 'zoo', 'peak'], '#3d7a58', ['station', 'bus_station', 'aerodrome'], '#3b62b5', RR.inkSoft] } })
      continue
    }
    if (l.id === 'buildings' && l.type === 'fill') {
      out.push({ ...l, minzoom: 14, paint: { 'fill-color': ['case', ['has', 'height'], '#c9d9de', RR.building], 'fill-outline-color': '#cbd8dc', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, 0.9] } })
      continue
    }
    if (l.id === 'roads_labels_minor' && l.type === 'symbol') { out.push({ ...l, minzoom: 15 }); continue }
    out.push(l)
  }
  // hillshade sits on the ground, under water and roads
  const at = out.findIndex((l) => l.id === 'water')
  out.splice(at, 0, {
    id: 'hillshade', type: 'hillshade', source: 'dem-shade', layout: { visibility: 'none' },
    paint: { 'hillshade-shadow-color': '#4f7683', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#86a7b1', 'hillshade-exaggeration': 0.55, 'hillshade-illumination-anchor': 'map' },
  })
  // extrusions go above roads and below every label
  const firstLabel = out.findIndex((l) => l.type === 'symbol')
  const bld = ['in', ['get', 'kind'], ['literal', ['building', 'building_part']]]
  const grow = (h: unknown) => ['interpolate', ['linear'], ['zoom'], 14, 0, 15, h]
  out.splice(firstLabel, 0,
    {
      id: UNIFORM, type: 'fill-extrusion', source: 'basemap', 'source-layer': 'buildings', minzoom: 14,
      filter: ['all', bld, ['!', ['has', 'height']]] as never,
      paint: { 'fill-extrusion-color': '#eaf0f2', 'fill-extrusion-height': grow(4) as never, 'fill-extrusion-opacity': 0.75, 'fill-extrusion-vertical-gradient': true },
    },
    {
      id: MAPPED, type: 'fill-extrusion', source: 'basemap', 'source-layer': 'buildings', minzoom: 14,
      filter: ['all', bld, ['has', 'height']] as never,
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'height'], 0, '#a9c4cd', 40, '#7fa6b3', 120, '#5d8b9b'],
        'fill-extrusion-height': grow(['get', 'height']) as never, 'fill-extrusion-base': grow(['coalesce', ['get', 'min_height'], 0]) as never,
        'fill-extrusion-opacity': 0.9, 'fill-extrusion-vertical-gradient': true,
      },
    })
  const dem = (): StyleSpecification['sources'][string] => ({ type: 'raster-dem', tiles: [`${TILES_URL}/terrain/{z}/{x}/{y}`], tileSize: 512, encoding: 'terrarium', maxzoom: 12, bounds: [77.3, 12.7, 77.9, 13.3], attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">© Mapterhorn</a>' })
  return {
    version: 8, name: 'MalleHaadi', glyphs: `${base}/fonts/{fontstack}/{range}.pbf`, sprite: `${base}/sprites/light`,
    sources: {
      basemap: { type: 'vector', tiles: [`${TILES_URL}/basemap/{z}/{x}/{y}`], maxzoom: 15, attribution: `${OSM} · <a href="https://protomaps.com" target="_blank" rel="noreferrer">Protomaps</a>` },
      'dem-shade': dem(), 'dem-terrain': dem(),
    },
    light: SUN, sky: SKY, layers: out, transition: { duration: 250, delay: 0 },
  }
}
