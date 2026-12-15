import type {
  EvaluationResponse, GeocodeResponse, SimScenarioDef, SimScenarioInput, SimulationResponse, Underpass, Health, HistoricalLocation, ImageAnalysis, LatLng, Place, Report, Weather, WeatherLocation,
} from '../types'

import { getClientId } from './clientId'

export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8010'
export const TILES_URL: string = (import.meta.env.VITE_TILES_URL as string | undefined) || 'http://localhost:3010'
export const WS_URL = API_URL.replace(/^http/, 'ws') + '/ws/reports'
const BASE = API_URL + '/api/v1'

export class ApiError extends Error {
  status: number
  /** machine-readable code when the API sends one, e.g. NO_ROUTE or GEO_UNAVAILABLE */
  code: string | null
  constructor(message: string, status: number, code: string | null = null) { super(message); this.status = status; this.code = code }
}
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

export async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try { res = await fetch(BASE + path, init) } catch (e) { if (isAbort(e)) throw e; throw new ApiError('Cannot reach the MalleHaadi server.', 0) }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    let code: string | null = null
    try {
      const j = await res.json()
      code = typeof j.code === 'string' ? j.code : null
      const d = j.detail ?? j.message
      if (typeof d === 'string') msg = d
      else if (Array.isArray(d) && d[0]?.msg) msg = d.map((x: { msg: string }) => x.msg).join('; ')
    } catch { /* ignore */ }
    throw new ApiError(msg, res.status, code)
  }
  return res.json() as Promise<T>
}

export const json = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
})

export const imageSrc = (url: string | null) => (!url ? '' : /^https?:/.test(url) ? url : API_URL + url)

export const api = {
  health: () => req<Health>('/health'),
  weather: (lat: number, lng: number) => req<Weather>(`/weather?lat=${lat}&lng=${lng}`),
  weatherLocations: () => req<{ locations: WeatherLocation[] }>('/weather/locations'),
  historical: () => req<{ locations: HistoricalLocation[]; disclaimer: string }>('/historical-locations'),
  places: () => req<{ origin_default: Place; places: Place[] }>('/places/popular'),
  geocode: (q: string, signal?: AbortSignal) => req<GeocodeResponse>(`/geocode?q=${encodeURIComponent(q)}&limit=6`, { signal }),
  evaluate: (start: LatLng, end: LatLng, start_name?: string, end_name?: string) =>
    req<EvaluationResponse>('/routes/evaluate', json({ start, end, start_name, end_name })),
  assessment: (journeyId: string) => req<EvaluationResponse>(`/assessment/${journeyId}`),
  reports: (clientId?: string) => req<{ reports: Report[]; total?: number }>(`/reports${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ''}`),
  underpasses: () => req<{ underpasses: Underpass[]; total: number; last_updated: string; disclaimer: string }>('/underpasses'),
  underpass: (id: string) => req<Underpass>(`/underpasses/${id}`),
  simScenarios: () => req<{ scenarios: SimScenarioDef[] }>('/simulate/scenarios'),
  simulate: (body: { start: LatLng; end: LatLng; start_name?: string; end_name?: string; scenarios: SimScenarioInput[] }) =>
    req<SimulationResponse>('/simulate', json(body)),
  analyze: (file: File) => {
    const fd = new FormData()
    fd.append('image', file)
    return req<{ image_url: string; analysis: ImageAnalysis }>('/reports/analyze', { method: 'POST', body: fd })
  },
  createReport: (fd: FormData) => req<Report>('/reports', { method: 'POST', body: fd }),
  verify: (id: string) => req<Report>(`/reports/${id}/verify`, { method: 'POST', headers: { 'X-Client-Id': getClientId() } }),
  dispute: (id: string) => req<Report>(`/reports/${id}/dispute`, { method: 'POST', headers: { 'X-Client-Id': getClientId() } }),
  vote: (id: string, action: 'verify' | 'dispute') => req<Report>(`/reports/${id}/${action}`, { method: 'POST', headers: { 'X-Client-Id': getClientId() } }),
  reset: () => req<{ ok: boolean }>('/demo/reset', { method: 'POST' }),
}
