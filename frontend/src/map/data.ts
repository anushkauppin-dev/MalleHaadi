import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { isAbort } from '../services/api'
import { EVENTS_URL, geoApi, type Bbox } from '../services/geoApi'
import type { FeatureLayer, IncidentFC, ReportFC, UnderpassFC } from '../types/geo'
import { mapReady } from './instance'
import { mapStore } from './store'

/** Service area: the API rejects anything larger. */
const AREA: Bbox = [77.3, 12.7, 77.9, 13.3]
const ALL: FeatureLayer[] = ['underpasses', 'incidents', 'reports']
const clamp = (b: Bbox): Bbox => [Math.max(AREA[0], b[0]), Math.max(AREA[1], b[1]), Math.min(AREA[2], b[2]), Math.min(AREA[3], b[3])]
const within = (a: Bbox, b: Bbox) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Could not load map data.')

let loaded: Bbox | null = null
let ctl: AbortController | null = null
const cache: { underpasses?: UnderpassFC; incidents?: IncidentFC; reports?: ReportFC } = {}

function viewport(m: MlMap): Bbox {
  const b = m.getBounds()
  return clamp([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
}
const pad = (b: Bbox, f = 0.35): Bbox => { const w = (b[2] - b[0]) * f, h = (b[3] - b[1]) * f; return clamp([b[0] - w, b[1] - h, b[2] + w, b[3] + h]) }

function apply(m: MlMap, layers: FeatureLayer[]) {
  for (const l of layers) { const fc = cache[l]; if (fc) (m.getSource(l) as GeoJSONSource | undefined)?.setData(fc) }
  const sel = mapStore.get().selection
  // setData keeps feature-state, but a feature that only just arrived still needs its highlight
  if (sel && (sel.kind === 'underpass' || sel.kind === 'incident' || sel.kind === 'report')) m.setFeatureState({ source: `${sel.kind === 'underpass' ? 'underpasses' : sel.kind === 'incident' ? 'incidents' : 'reports'}`, id: sel.id }, { selected: true })
  const years = new Set<number>(); let undated = false
  for (const f of cache.incidents?.features ?? []) if (f.properties.source_year == null) undated = true; else years.add(f.properties.source_year)
  mapStore.set((s) => ({ years: [...new Set([...s.years, ...years])].sort((a, b) => b - a), hasUndated: s.hasUndated || undated }))
}

async function fetchLayers(m: MlMap, box: Bbox, layers: FeatureLayer[], signal?: AbortSignal) {
  const r = await geoApi.features(box, layers, signal)
  if (r.underpasses) cache.underpasses = r.underpasses
  if (r.incidents) cache.incidents = r.incidents
  if (r.reports) cache.reports = r.reports
  apply(m, layers)
  return r
}

const countDemo = (fc?: ReportFC) => fc?.features.filter((f) => f.properties.source === 'seed_demo').length

async function load(m: MlMap, force = false) {
  const v = viewport(m)
  if (v[0] >= v[2] || v[1] >= v[3]) return                       // looking outside the service area
  if (!force && loaded && within(v, loaded)) return
  ctl?.abort(); ctl = new AbortController()
  const box = pad(v)
  mapStore.set((s) => ({ data: { ...s.data, loading: true } }))
  try {
    const r = await fetchLayers(m, box, ALL, ctl.signal)
    const truncated = Object.entries(r.truncated ?? {}).filter(([, t]) => t).map(([k]) => k)
    loaded = truncated.length ? v : box                            // a truncated answer is only trusted for this view
    mapStore.set({ data: { loading: false, error: null, truncated, counts: { underpasses: r.underpasses?.features.length, incidents: r.incidents?.features.length, reports: r.reports?.features.length, demoReports: countDemo(r.reports) } } })
  } catch (e) {
    if (isAbort(e)) return
    loaded = null
    mapStore.set((s) => ({ data: { ...s.data, loading: false, error: msg(e) } }))
  }
}

export async function refetchLayer(l: FeatureLayer) {
  const m = await mapReady
  if (!m) return
  try {
    const n = (await fetchLayers(m, loaded ?? pad(viewport(m)), [l]))[l]?.features.length
    mapStore.set((s) => ({ data: { ...s.data, counts: { ...s.data.counts, [l]: n, ...(l === 'reports' ? { demoReports: countDemo(cache.reports) } : {}) } } }))
  } catch (e) { if (!isAbort(e)) mapStore.set((s) => ({ data: { ...s.data, error: msg(e) } })) }
}
export async function reloadFeatures() { const m = await mapReady; if (m) await load(m, true) }

export async function loadRainfall() {
  try { mapStore.set({ rainfall: await geoApi.rainfall(), rainError: null }) } catch (e) { mapStore.set({ rainError: msg(e) }) }
}
export async function loadStatus() {
  try { mapStore.set({ geoStatus: await geoApi.status(), geoError: null }) } catch (e) { mapStore.set({ geoError: msg(e) }) }
}

const changeSubs = new Set<(layer: string) => void>()
/** Panels that show one feature (details, route cards) can react to the same change events. */
export const onFeatureChange = (f: (layer: string) => void) => { changeSubs.add(f); return () => { changeSubs.delete(f) } }

/** Server-sent events say which layer changed; only that layer is fetched again. EventSource reconnects by itself. */
function listen() {
  let hello = 0
  const es = new EventSource(EVENTS_URL)
  es.addEventListener('hello', () => { if (hello++) { void reloadFeatures(); void loadRainfall(); changeSubs.forEach((f) => f('all')) } })
  es.addEventListener('feature.changed', (e) => {
    try {
      const d = JSON.parse((e as MessageEvent<string>).data) as { layer: string }
      if (d.layer === 'reports' || d.layer === 'underpasses') void refetchLayer(d.layer)
      changeSubs.forEach((f) => f(d.layer))
    } catch { /* malformed event */ }
  })
  es.addEventListener('rainfall.updated', () => { void loadRainfall(); changeSubs.forEach((f) => f('rainfall')) })
  return () => es.close()
}

/** Starts data loading once; returns a stop function. */
export function startData(): () => void {
  let off = () => {}
  let dead = false
  void mapReady.then((m) => {
    if (!m || dead) return
    let t: ReturnType<typeof setTimeout>
    const onMove = () => { clearTimeout(t); t = setTimeout(() => void load(m), 260) }
    m.on('moveend', onMove)
    void load(m)
    off = () => { clearTimeout(t); m.off('moveend', onMove); ctl?.abort() }
  })
  void loadRainfall(); void loadStatus()
  // forecasts age and a part that was down may be back
  const poll = setInterval(() => { void loadRainfall(); void loadStatus(); }, 120000)
  const retry = setInterval(() => { const s = mapStore.get(); if (s.data.error) void reloadFeatures(); if (s.rainError) void loadRainfall(); if (s.geoError) void loadStatus() }, 15000)
  const stop = listen()
  return () => { dead = true; off(); clearInterval(poll); clearInterval(retry); stop() }
}
