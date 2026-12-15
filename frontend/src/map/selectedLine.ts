import type { LineString } from 'geojson'
import type { GeoJSONSource } from 'maplibre-gl'
import { mapReady } from './instance'

/** Outlines the exact road edges a detail panel is talking about. */
export function showSelectedLines(lines: LineString[]): () => void {
  let dead = false
  const put = (g: LineString[]) => void mapReady.then((m) => (m?.getSource('selected-line') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: g.map((geometry) => ({ type: 'Feature', geometry, properties: {} })) }))
  void mapReady.then(() => { if (!dead) put(lines) })
  return () => { dead = true; put([]) }
}
