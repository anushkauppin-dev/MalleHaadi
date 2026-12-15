import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson'
import type { LatLng, UnderpassStatus } from './index'

/** Types for the geospatial API. Every geometry here is GeoJSON [lon, lat]; request points are {lat,lng}. null always means unknown. */
export type DataKind = 'observed' | 'historical' | 'forecast' | 'simulated' | 'mapped'
export type Profile = 'foot' | 'car'
export type Objective = 'fastest' | 'balanced' | 'lower_risk'

export interface SourceInfo { source_id: string; name: string; organisation: string | null; license: string | null; source_url: string | null; snapshot_at: string | null; ingested_at: string | null; meta?: Record<string, unknown> | null }
export interface GeoStatus {
  ok: boolean
  postgis: { ok: boolean; segments?: number; underpasses?: number; incidents?: number; detail?: string }
  graphhopper: { ok: boolean; version?: string | null; profiles?: string[]; detail?: string }
  sources: SourceInfo[]; baseline_version: string | null; susceptibility_model: string | Record<string, unknown> | null
}

export interface UnderpassProps { id: string; name: string | null; record_kind: 'documented' | 'osm_mapped'; historically_vulnerable: true | null; link_status: 'exact' | 'inferred' | 'unresolved'; current_status: UnderpassStatus; data_kind: DataKind }
export interface IncidentProps { id: string; name: string; area: string | null; category: string; event_period: string | null; source_org: string | null; source_year: number | null; coordinate_quality: string; verification_status: string; data_kind: 'historical' }
export interface ReportProps { id: string; category: string; severity: string; status: string; observation: 'hazard' | 'passable'; source: string; observed_at: string; freshness: string; data_kind: 'observed' }
export type UnderpassFC = FeatureCollection<Point, UnderpassProps>
export type IncidentFC = FeatureCollection<Point, IncidentProps>
export type ReportFC = FeatureCollection<Point, ReportProps>
export type FeatureLayer = 'underpasses' | 'incidents' | 'reports'
export interface GeoFeatures { underpasses?: UnderpassFC; incidents?: IncidentFC; reports?: ReportFC; truncated?: Partial<Record<FeatureLayer, boolean>> }

export interface ReasonComponent { kind: string; value: number | null; ref: string | null; distance_m: number | null; note: string | null }
export interface RoadAssessment {
  data_kind: DataKind
  susceptibility: { score: number | null; components: ReasonComponent[]; model_version: string }
  exposure: { level: 'none' | 'light' | 'moderate' | 'heavy' | 'extreme' | 'unknown'; rain_mm_per_h: number | null; factor: number | null; valid_at: string | null; fetched_at: string | null; data_kind: 'forecast' | 'simulated' }
  reports: { id: string; category: string; severity: string; status: string; observation: string; observed_at: string; distance_m: number; weight: number }[]
  hazard: number | null; confidence: 'low' | 'medium' | 'high'; reason_codes: string[]; explanation: string; assessed_at: string; model_version: string
}
export interface SegmentDetail {
  segment_id: string; osm_way_id: number; osm_url: string | null; name: string | null; ref: string | null; road_class: string; surface: string | null; length_m: number
  is_tunnel: boolean; is_bridge: boolean; layer: number | null; elevation_m: number | null; relative_elevation_m: number | null
  access: { foot_forward: boolean; foot_backward: boolean; car_forward: boolean; car_backward: boolean }
  geometry: LineString; underpasses: { id: string; name: string | null; record_kind: string }[]
  assessment: RoadAssessment; provenance: { source_id: string; snapshot_at: string | null; license: string | null }
}
export interface UnderpassEdge { segment_id: string; osm_way_id: number; name: string | null; road_class: string; length_m: number; link_method: string; distance_m: number | null; geometry: LineString }
export interface UnderpassRecord extends UnderpassProps {
  geometry?: Point; area?: string | null; type?: string | null
  historical: { period?: string | null; description?: string | null; source_name?: string | null; source_url?: string | null; source_year?: number | null; confidence_note?: string | null; hazard_type?: string | null } | null
  link_note: string | null; coordinate_quality: string | null; edges: UnderpassEdge[]; status_basis: string
  nearby_reports: { id: string; category: string; severity?: string; status: string; observation?: string; observed_at?: string; created_at?: string; distance_m?: number }[]
}
export type SearchCategory = 'locality' | 'landmark' | 'station' | 'road' | 'water' | 'underpass' | 'incident'
export interface SearchResult { id: string; name: string; kind: string; category: SearchCategory; lon: number; lat: number; bbox: [number, number, number, number] | null; source_id: string }

export interface RainCellProps { cell_id: string; mm: (number | null)[]; prob: (number | null)[] }
export interface Rainfall {
  data_kind: 'forecast'; provider: string; data_mode: 'live' | 'cached' | 'partial' | 'unavailable'; fetched_at: string | null; age_minutes: number | null
  resolution_note: string; hours: string[]; cells: FeatureCollection<Polygon, RainCellProps>; attribution: string
}

export interface Point3 { code: string; text: string; refs: string[] }
export interface NavEdge { segment_id: string; edge_id: string; name: string | null; road_class: string; offset_m: number; used_m: number; hazard: number | null; susceptibility: number | null; reason_codes: string[]; geometry: LineString }
export interface RiskExposure { max_hazard: number | null; mean_hazard: number | null; hazardous_m: number; unknown_m: number }
export interface GeoStep { text: string; distance_m: number; duration_s: number; street: string | null; sign: number; location: [number, number] }
export interface NavRoute {
  id: string; label: string; geometry: LineString; distance_m: number; duration_s: number; risk_penalty_s: number; generalized_cost: number
  risk_exposure: RiskExposure; blocked: boolean; blocked_edge_ids: string[]; edges: NavEdge[]; underpass_ids: string[]; steps: GeoStep[]
  match_quality: { matched_fraction: number; edges: number; path_m: number }
}
export interface NavResponse {
  profile: Profile; objective: Objective; rain_basis: 'forecast' | 'historical'; data_kind: 'forecast' | 'historical' | 'mapped'; baseline_version: string; engine: { name: string; version: string | null }
  requested: { start: LatLng; end: LatLng }; snapped: { start: LatLng & { distance_m: number }; end: LatLng & { distance_m: number } }
  recommended_id: string | null; routes: NavRoute[]; explanation: { summary: string; points: Point3[] }; data_quality_notes: string[]
  weather: { data_mode: string; fetched_at: string | null; valid_at: string | null }
  outlook: NavOutlook | null
}
/** Shown when no rain is forecast: the same trip ranked under the real heavy-rain hour of the area (Open-Meteo ERA5 history). Not a prediction. */
export interface NavOutlook {
  basis: 'historical_heavy_rain'; data_kind: 'historical'; mm_per_h: number | null; hours: number; summary: string
  history: { source: string; period: [string, string]; license: string } | null
  recommended_id: string; differs_from_forecast_route: boolean; routes: NavRoute[]; explanation: { summary: string; points: Point3[] }
}

export type ScenarioEvent =
  | { type: 'heavy_rainfall'; mm_per_h: number; duration_h: number; area?: { lat: number; lng: number; radius_m: number } }
  | { type: 'underpass_blocked'; underpass_id: string }
  | { type: 'road_waterlogging'; segment_ids?: string[]; fraction_on_route?: number; closes: boolean; hazard?: number }
  | { type: 'drainage_failure'; lat?: number; lng?: number; on_route?: boolean; radius_m: number }
  | { type: 'community_report'; lat?: number; lng?: number; fraction_on_route?: number; category: string; severity: string; corroborated: boolean }
  | { type: 'conflicting_reports'; lat?: number; lng?: number; fraction_on_route?: number }
  | { type: 'data_source_unavailable'; sources: ('weather' | 'reports' | 'historical')[] }
export interface SimPreset { id: string; label: string; description: string; events: ScenarioEvent[] }
export interface AffectedProps { segment_id: string; name: string | null; road_class: string; baseline_hazard: number | null; scenario_hazard: number | null; blocked: boolean; causes: { event_index: number; code: string; text: string }[]; on_baseline: boolean; on_simulated: boolean }
export type SimDecision = 'unchanged' | 'rerouted' | 'no_feasible_route' | 'unchanged_higher_risk'
/** The contract names both a flag and the new route `simulated`. The client normalises that: `after` is the route, or null when none is feasible. */
export interface SimResult {
  after: NavRoute | null; data_kind: 'simulated'; run_id: string; baseline_version: string; engine_version: string; model_version: string; routing_engine: unknown; created_at: string
  scenario_inputs: { start: LatLng; end: LatLng; profile: Profile; objective: Objective; events: ScenarioEvent[] }
  decision: SimDecision; route_changed: boolean; affected_edge_ids: string[]; blocked_edge_ids: string[]
  baseline: NavRoute; baseline_under_scenario: { duration_s: number | null; risk_exposure: RiskExposure; blocked: boolean; blocked_edge_ids: string[] }
  alternatives: NavRoute[]
  delta: { duration_s: number | null; distance_m: number | null; risk_penalty_s: number | null }
  affected_edges: FeatureCollection<LineString, AffectedProps>; affected_summary: { total: number; blocked: number; returned: number; on_baseline: number }
  event_areas: FeatureCollection<Polygon, { event_index: number; type: string; label: string }>
  resolved_events: { index: number; type: string; label: string; status: 'applied' | 'no_effect' | 'rejected'; detail: string; edges_affected: number; segment_ids?: string[] }[]
  reason_codes: string[]; explanation: { summary: string; points: Point3[] }; explanation_events: { step: number; kind: string; title: string; detail: string; refs: string[] }[]
  assumptions: string[]; data_quality_notes: string[]; state_hash_before: string; state_hash_after: string
}
export type AnyFeature = Feature
