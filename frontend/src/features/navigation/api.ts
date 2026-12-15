import { API_URL, ApiError } from '../../services/api'
import type { LatLng, Report } from '../../types'
import type { NavAssessment } from './types'

const BASE = API_URL + '/api/v1'
async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try { res = await fetch(BASE + path, init) } catch { throw new ApiError('Cannot reach the MalleHaadi server.', 0) }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const j = await res.json()
      const d = j.detail ?? j.message
      if (typeof d === 'string') msg = d
      else if (Array.isArray(d) && d[0]?.msg) msg = d.map((x: { msg: string }) => x.msg).join('; ')
    } catch { /* ignore */ }
    throw new ApiError(msg, res.status)
  }
  return res.json() as Promise<T>
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export interface ScenarioParam { name: string; type: 'number' | 'string' | 'enum' | 'underpass_id' | 'route_id' | 'segment_index' | 'latlng'; required: boolean; enum?: string[]; default?: unknown }
export interface ScenarioDef { type: string; label: string; description: string; params: ScenarioParam[] }
export interface SimChange { route_id: string; label: string; segment_index: number | null; before_status: string; after_status: string; before_recommended: boolean; after_recommended: boolean; reason: string }
export interface SimResult { simulated: boolean; banner: string; applied_scenarios: { type: string; params: Record<string, unknown> }[]; before: NavAssessment; after: NavAssessment; changes: SimChange[]; rules_note: string }
export interface UnderpassLite { id: string; name: string; area: string | null; current_status: string }

export const navApi = {
  scenarios: () => req<{ scenarios: ScenarioDef[] }>('/simulate/scenarios'),
  underpasses: () => req<{ underpasses: UnderpassLite[] }>('/underpasses'),
  simulate: (body: { start: LatLng; end: LatLng; start_name?: string; end_name?: string; scenarios: { type: string; params: Record<string, unknown> }[] }) =>
    req<SimResult>('/simulate', post(body)),
  assessment: (id: string) => req<NavAssessment>(`/assessment/${id}`),
  evaluate: (start: LatLng, end: LatLng, start_name?: string, end_name?: string) =>
    req<NavAssessment>('/routes/evaluate', post({ start, end, start_name, end_name })),
  report: (id: string) => req<Report>(`/reports/${id}`),
  reportsByClient: (clientId: string) => req<{ reports: Report[]; total?: number }>(`/reports?client_id=${encodeURIComponent(clientId)}&limit=200`),
}
