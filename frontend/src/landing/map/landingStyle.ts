import type { Map as MlMap, StyleSpecification } from 'maplibre-gl'
import type { Flavor } from '@protomaps/basemaps'
import { buildBaseStyle, MAPPED, UNIFORM } from '../../map/baseStyle'
import { RAINROUTE_FLAVOR } from '../../map/flavor'

/** The landing page uses the same OpenStreetMap data and Protomaps layers as the product map, in a warmer, greener palette:
 *  cream ground, muted parks, soft blue water, sand arterials. */
export const LANDING_FLAVOR: Flavor = {
  ...RAINROUTE_FLAVOR,
  background: '#F4F1E7', earth: '#F4F1E7',
  park_a: '#CFE3CC', park_b: '#CFE3CC', wood_a: '#C3DCC1', wood_b: '#C3DCC1', scrub_a: '#D6E6D0', scrub_b: '#D6E6D0', zoo: '#CFE3CC',
  hospital: '#F1E4DE', industrial: '#ECE8DC', school: '#EDEADF', military: '#E9E6DB', pedestrian: '#F7F5EE', aerodrome: '#E6E8E0', runway: '#F7F5EE',
  sand: '#EFE7D0', beach: '#EFE7D0', water: '#A8D3E6', buildings: '#E7E1D2',
  minor_service: '#FFFFFF', minor_a: '#FFFFFF', minor_b: '#FFFFFF', other: '#FBFAF5', minor_service_casing: '#E1DCCB', minor_casing: '#E1DCCB',
  link: '#FFF1CC', major: '#FFEDBA', highway: '#FBD98A', link_casing: '#E5CD8F', major_casing_early: '#E5CD8F', major_casing_late: '#E5CD8F', highway_casing_early: '#D7B060', highway_casing_late: '#D7B060',
  railway: '#A9AFA9', subplace_label: '#5C6B66', city_label: '#0F2A36', roads_label_minor: '#6E7C78', roads_label_major: '#7A6636',
}

// Points of interest are what makes a product map look busy. Keep only parks, stations and hospitals.
const KEEP = ['park', 'station', 'bus_station', 'hospital', 'zoo', 'forest', 'garden']
export function landingStyle(): StyleSpecification {
  const st = buildBaseStyle(LANDING_FLAVOR)
  st.layers = st.layers.map((l) => (l.id === 'pois' ? ({ ...l, minzoom: 15.2, filter: ['in', ['get', 'kind'], ['literal', KEEP]] } as typeof l) : l))
  return st
}

/** Warm the building extrusions to match, and keep them at mapped heights only (see the 3D explorer for why). */
export function tintBuildings(m: MlMap) {
  if (m.getLayer(UNIFORM)) m.setPaintProperty(UNIFORM, 'fill-extrusion-color', '#EDE7D8')
  if (m.getLayer(MAPPED)) m.setPaintProperty(MAPPED, 'fill-extrusion-color', ['interpolate', ['linear'], ['get', 'height'], 0, '#E2D9C6', 40, '#CFC6B2', 120, '#B9B09B'])
}
