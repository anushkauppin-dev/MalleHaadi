import type { FeatureLayer, GeoFeatures, GeoStatus, IncidentProps, NavResponse, NavRoute, Objective, Profile, Rainfall, ScenarioEvent, SearchResult, SegmentDetail, SimPreset, SimResult, UnderpassRecord } from '../types/geo'
import type { LatLng } from '../types'
import { API_URL, json, req } from './api'

export type Bbox = [number, number, number, number]
const enc = encodeURIComponent

const normaliseSim = (r: SimResult & { simulated?: unknown; simulated_route?: NavRoute | null }): SimResult => {
  const s = r.simulated && typeof r.simulated === 'object' ? (r.simulated as NavRoute) : null
  return { ...r, after: s ?? r.simulated_route ?? null }
}

/** Contract v5: geography, navigation and simulation. */
export const geoApi = {
  status: (signal?: AbortSignal) => req<GeoStatus>('/geo/status', { signal }),
  features: (bbox: Bbox, layers: FeatureLayer[], signal?: AbortSignal) =>
    req<GeoFeatures>(`/geo/features?bbox=${bbox.map((v) => v.toFixed(5)).join(',')}&layers=${layers.join(',')}`, { signal }),
  incident: (id: string, signal?: AbortSignal) => req<IncidentProps & Record<string, unknown>>(`/geo/incidents/${enc(id)}`, { signal }),
  underpass: (id: string, signal?: AbortSignal) => req<UnderpassRecord>(`/geo/underpasses/${enc(id)}`, { signal }),
  segment: (id: string, at?: string | null, signal?: AbortSignal) => req<SegmentDetail>(`/geo/segments/${enc(id)}${at ? `?at=${enc(at)}` : ''}`, { signal }),
  search: (q: string, near: LatLng | null, signal?: AbortSignal) =>
    req<{ results: SearchResult[] }>(`/geo/search?q=${enc(q)}&limit=8${near ? `&lat=${near.lat.toFixed(4)}&lng=${near.lng.toFixed(4)}` : ''}`, { signal }),
  rainfall: (signal?: AbortSignal) => req<Rainfall>('/geo/rainfall', { signal }),
  route: (b: { start: LatLng; end: LatLng; profile: Profile; objective: Objective; alternatives?: number }, signal?: AbortSignal) => req<NavResponse>('/nav/route', json(b, signal)),
  simPresets: () => req<{ presets: SimPreset[]; event_types: { type: string; label: string; description: string }[]; engine_version: string }>('/sim/presets'),
  simRun: (b: { start: LatLng; end: LatLng; profile: Profile; objective: Objective; events: ScenarioEvent[] }, signal?: AbortSignal) => req<SimResult>('/sim/run', json(b, signal)).then(normaliseSim),
  stateHash: () => req<{ hash: string; components: Record<string, string> }>('/sim/state-hash'),
}
export const EVENTS_URL = `${API_URL}/api/v1/events`
