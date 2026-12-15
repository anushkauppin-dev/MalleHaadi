export interface LatLng { lat: number; lng: number }
export type Severity = 'low' | 'medium' | 'high'
/** v3 categories. `road_obstruction` is still accepted by the API on input (stored as blocked_pedestrian_path). */
export type Category = 'waterlogging' | 'flooding' | 'fallen_tree' | 'damaged_footpath' | 'blocked_pedestrian_path' | 'open_manhole' | 'underpass_obstruction' | 'other' | 'road_obstruction'
export type ReportStatus = 'UNVERIFIED' | 'AI_ANALYZED' | 'COMMUNITY_CORROBORATED' | 'DISPUTED' | 'EXPIRED'
export type RouteStatus = 'CLEAR' | 'BLOCKED' | 'UNCERTAIN' | 'UNKNOWN'
export type LocationSource = 'gps' | 'map' | 'search' | 'seed'
export type Provider = 'graphhopper' | 'ors' | 'osrm' | 'demo-fallback'
export type RainLevel = 'none' | 'light' | 'moderate' | 'heavy' | 'unknown'

export interface ImageAnalysis {
  hazard_detected: boolean
  category: Category
  severity: Severity
  confidence: number
  description: string
  recommended_action: string
  provider: string
  is_fallback: boolean
  disclaimer: string
  visible_evidence?: string[]
  limitations?: string[]
}

export interface Report {
  id: string
  category: Category
  severity: Severity
  latitude: number
  longitude: number
  description: string
  image_url: string | null
  image_sha256: string | null
  duplicate_of: string | null
  analysis: ImageAnalysis | null
  created_at: string
  captured_at: string | null
  location_source: LocationSource
  source: 'community' | 'seed_demo' | 'simulation'
  status: ReportStatus
  verify_count: number
  dispute_count: number
  observation: 'hazard' | 'passable'
  area: string | null
  kind: 'current_report'
}

export type HazardType = 'lake_overflow' | 'road_waterlogging' | 'underpass_flooding' | 'stormwater_drain_overflow' | 'residential_inundation' | 'other'
export interface HistoricalLocation {
  id: string
  name: string
  latitude: number
  longitude: number
  area: string | null
  hazard_type: HazardType
  historical_period: string
  risk_level: 'high' | 'medium' | 'low' | 'unclassified'
  description: string
  source_name: string
  source_url: string | null
  source_year: number | null
  coordinate_quality: 'approximate_area_centre' | 'approximate_landmark' | 'precise'
  confidence_note: string
  is_illustrative: boolean
  kind: 'historical'
  last_updated: string
}

export interface ApiStatus {
  ok: boolean; http_status: number | null; latency_ms: number | null
  requested_points: number; deduplicated_points: number; error: string | null
}

export interface SegmentWeather {
  sample_id: string; expected_time: string
  precipitation_mm: number | null; rain_mm: number | null; precipitation_probability_pct: number | null
  temperature_c: number | null; weather_code: number | null; wind_kmh: number | null; humidity_pct: number | null
  exposure: RainLevel
}

export interface RouteWeather {
  source: 'open-meteo'; is_live: boolean; fetched_at: string; sample_spacing_m: number; note: string
  samples: { id: string; index: number; distance_along_m: number; eta: string; grid_cell_key: string; expected: SegmentWeather }[]
  grid_groups: { grid_cell_key: string; sample_ids: string[] }[]
  exposure: { level: RainLevel; max_precipitation_mm: number | null; max_probability_pct: number | null; wettest_sample_id: string | null }
  api_status: ApiStatus
}

export interface Weather {
  source: 'open-meteo' | 'demo-fallback'
  is_live: boolean
  fetched_at: string
  latitude: number
  longitude: number
  current: {
    precipitation_mm: number | null; rain_mm: number | null; temperature_c: number | null
    humidity_pct: number | null; wind_kmh: number | null; weather_code: number | null; summary: string
  }
  forecast_hourly: { time: string; precipitation_mm: number | null; precipitation_probability_pct: number | null }[]
  rain_level: RainLevel
  note: string | null
}

export interface RouteGeometry {
  id: string; label: string; distance_m: number; duration_s: number
  coordinates: [number, number][]
  source: Provider
}

export type EvidenceEffect = 'blocks' | 'raises_concern' | 'supports_clear' | 'informational' | 'ignored_stale' | 'ignored_duplicate'
export interface Evidence {
  type: 'ground_report' | 'vision' | 'historical' | 'weather'
  ref_id: string; title: string
  /** 'simulation' only inside simulate responses */
  kind: 'current_report' | 'historical' | 'weather'
  effect: EvidenceEffect
  severity: Severity | null
  status: ReportStatus | null
  distance_to_segment_m: number | null
  age_minutes: number | null
  freshness: 'fresh' | 'aging' | 'stale' | 'historical' | 'forecast'
  source: string; location_quality: string
  latitude: number | null; longitude: number | null
  detail: string
}

export interface Segment {
  id: string; index: number; start_distance_m: number; end_distance_m: number; length_m: number
  coordinates: [number, number][]
  eta: string
  status: RouteStatus
  explanation: string
  weather: SegmentWeather | null
  evidence: Evidence[]
}

export interface Step {
  index: number; instruction: string; maneuver: string
  modifier: 'left' | 'right' | 'slight left' | 'slight right' | 'sharp left' | 'sharp right' | 'straight' | 'uturn' | null
  road_name: string; distance_m: number; duration_s: number
  start_distance_m: number; location: [number, number]; segment_index: number
}

export type UnderpassType = 'road_underpass' | 'railway_underpass' | 'pedestrian_subway' | 'flyover_underside' | 'other'
export type UnderpassStatus = 'unknown' | 'possible_waterlogging' | 'reported_obstructed' | 'verified_blocked' | 'recent_clear_observation'
export interface Underpass {
  id: string; name: string; type: UnderpassType
  latitude: number; longitude: number; area: string | null
  coordinate_quality: 'approximate_area_centre' | 'approximate_landmark' | 'precise'
  historical: { period: string; hazard_type: string; description: string; source_name: string; source_url: string | null; source_year: number | null; confidence_note: string }
  historical_status: 'historically_vulnerable'
  current_status: UnderpassStatus
  current_assessment: string
  last_known_observation: { report_id: string; category: Category; status: ReportStatus; observed_at: string; observation: 'hazard' | 'passable' } | null
  nearby_report_ids: string[]
  pedestrian_accessibility: 'unverified' | 'recent_passable_report' | 'obstruction_reported'
  weather_note: string | null
  alternative_crossing: string | null
  /** false: pedestrian use of the underpass is not documented in sources */
  pedestrian_use_documented?: boolean
  kind: 'underpass'; last_updated: string
  nearby_reports?: Report[]
}
export interface RouteUnderpass {
  underpass_id: string; name: string; current_status: UnderpassStatus
  distance_to_route_m: number; distance_along_m: number; segment_index: number
  affects_eligibility: boolean; effect_explanation: string; historical_summary: string
  alternative_route_id: string | null
}

export interface EvidenceCoverage {
  weather: { fraction: number | null; samples_with_data: number; samples_total: number; freshness_minutes: number | null; definition: string }
  historical: { fraction: number | null; records_nearby: number; underpasses_nearby: number; definition: string }
  ground_observation: { fraction: number; fresh_observation_count: number; definition: string }
  freshness: { newest_evidence_at: string | null; newest_age_minutes: number | null; fresh_count: number; aging_count: number; stale_count: number }
  verification: { corroborated: number; unverified: number; disputed: number; ai_analysed: number; fallback_analysed: number }
  conflicts: { count: number; segment_indices: number[] }
  unobserved: { length_m: number; fraction: number; segment_indices: number[] }
}

export interface EvaluatedRoute extends RouteGeometry {
  /** v3 (optional until backend v3 is live; always guard) */
  steps?: Step[]
  steps_source?: 'graphhopper' | 'osrm' | 'ors' | 'none'
  steps_note?: string | null
  underpasses?: RouteUnderpass[]
  evidence_coverage?: EvidenceCoverage
  status: RouteStatus
  recommended: boolean
  rank: number | null
  score: number | null
  reasons: string[]
  evidence_freshness: string
  segments: Segment[]
  route_weather: RouteWeather
  coverage: { covered_fraction: number; policy: string }
  evidence_summary: {
    fresh_reports: number; stale_reports: number; historical_hotspots: number
    unverified_reports: number; corroborated_reports: number; newest_evidence_at: string | null
  }
}

export interface EvaluationResponse {
  journey_id: string
  evaluated_at: string
  departure_time: string
  start: LatLng; end: LatLng
  start_name: string | null; end_name: string | null
  provider: Provider
  provider_note: string | null
  routes: EvaluatedRoute[]
  recommended_route_id: string | null
  no_safe_recommendation: boolean
  recommendation_summary: string
  weather: Weather
  /** v3: true only for simulation results */
  simulated?: boolean
}
/** v1 name kept for compatibility */
export type EvaluateResponse = EvaluationResponse

export interface AssessmentChange {
  route_id: string; label: string; previous_status: RouteStatus; status: RouteStatus
  previous_recommended: boolean; recommended: boolean; reason: string
  report_id: string | null; affected_segment_indices: number[]
}
export interface RerouteSuggestion {
  from_route_id: string; to_route_id: string; extra_distance_m: number; extra_duration_s: number; reason: string
}
export interface AssessmentUpdateData {
  journey_id: string; reason: string; changed_route_ids: string[]
  assessment: EvaluationResponse
  previous_recommended_route_id?: string | null
  changes?: AssessmentChange[]
  reroute_suggestion?: RerouteSuggestion | null
}

export type SimScenarioType = 'rain_increase' | 'underpass_obstructed' | 'unverified_report' | 'multiple_independent_reports' | 'conflicting_reports' | 'segment_unavailable'
export interface SimParamDef { name: string; type: 'number' | 'string' | 'enum' | 'underpass_id' | 'route_id' | 'segment_index' | 'latlng'; required: boolean; enum?: string[]; default?: unknown }
export interface SimScenarioDef { type: SimScenarioType; label: string; description: string; params: SimParamDef[] }
export interface SimScenarioInput { type: SimScenarioType; params: Record<string, unknown> }
export interface SimChange {
  route_id: string; label: string; segment_index: number | null
  before_status: RouteStatus; after_status: RouteStatus
  before_recommended: boolean; after_recommended: boolean; reason: string
}
export interface SimulationResponse {
  simulated: true; banner: string; applied_scenarios: SimScenarioInput[]
  before: EvaluationResponse; after: EvaluationResponse
  changes: SimChange[]; rules_note: string
}

export interface Place { id: string; name: string; latitude: number; longitude: number; area: string | null; is_approximate: boolean }
export interface GeocodeResult {
  id: string; name: string; display_name: string; latitude: number; longitude: number
  area: string | null; source: 'open-meteo' | 'nominatim' | 'gazetteer'; is_approximate: boolean
}
export interface GeocodeResponse {
  query: string; results: GeocodeResult[]
  provider_status: { provider: string; ok: boolean; error: string | null }
}
export interface Health {
  status: string; time: string
  routing_provider?: 'graphhopper' | 'ors' | 'osrm'; vision_provider?: 'anthropic' | 'demo-fallback'
  weather_provider?: string; geocoder?: string; ws_clients?: number; reports?: number; journeys?: number; underpasses?: number
}
export interface WeatherLocation { id: string; name: string; area: string | null; latitude: number; longitude: number; is_default_origin: boolean }

export type WsEventName =
  | 'connection.ready' | 'report.created' | 'report.updated' | 'report.verified'
  | 'report.disputed' | 'hazard.detected' | 'route.alert' | 'state.reset' | 'assessment.updated'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface WsEnvelope { event: WsEventName; data: Record<string, any> }

/** An origin/destination the user picked. */
export interface Endpoint extends LatLng { name: string; approximate?: boolean }
