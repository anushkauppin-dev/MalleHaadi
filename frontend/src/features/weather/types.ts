export type RainLevel = 'none' | 'light' | 'moderate' | 'heavy' | 'unknown'
export interface LatLngO { lat: number; lng: number }
export interface Returned extends LatLngO { elevation_m?: number | null }
export interface ApiStatus { ok: boolean; http_status: number | null; latency_ms: number | null; requested_points: number; deduplicated_points: number; error: string | null; url?: string }
export interface Current { time: string | null; temperature_2m: number | null; precipitation: number | null; rain: number | null; weather_code: number | null; wind_speed_10m: number | null; relative_humidity_2m: number | null; summary?: string }
export interface HourlyPt { time: string; temperature_2m: number | null; precipitation: number | null; rain: number | null; precipitation_probability: number | null; weather_code: number | null; wind_speed_10m: number | null; relative_humidity_2m: number | null }
export interface WPoint { id: string; name: string; area: string | null; requested: LatLngO; returned: Returned; grid_cell_key: string; current: Current; hourly: HourlyPt[]; rain_level: RainLevel }
export interface GridGroup { grid_cell_key: string; returned: LatLngO; point_ids: string[]; point_names: string[] }
export interface Collection {
  collected_at: string; is_live: boolean; source: string; kind: string; timezone: string; units: Record<string, string>
  api_status: ApiStatus; freshness_minutes: number; cache_hit: boolean
  points: WPoint[]; grid_groups: GridGroup[]
  summary: { avg_temperature_c: number | null; max_precipitation_mm: number | null; max_probability_pct: number | null; wettest_point_id: string | null; points_with_rain: number | null }
}
export interface WLocation { id: string; name: string; area: string | null; latitude: number; longitude: number; is_default_origin: boolean }
export interface History {
  source: string; kind: string; requested: LatLngO; returned: Returned; timezone: string; units: Record<string, string>
  hourly: unknown[]; daily_totals: { date: string; precipitation_sum_mm: number | null }[]; api_status: ApiStatus
}
export interface SegWeather { sample_id?: string; expected_time: string; precipitation_mm: number | null; rain_mm: number | null; precipitation_probability_pct: number | null; temperature_c: number | null; weather_code: number | null; wind_kmh: number | null; humidity_pct: number | null; exposure: RainLevel }
export interface RouteSample { id: string; index: number; distance_along_m: number; eta: string; requested: LatLngO; returned: Returned; grid_cell_key: string; expected: SegWeather }
export interface RouteWeather {
  source: string; is_live: boolean; fetched_at: string; sample_spacing_m: number; note: string
  samples: RouteSample[]; grid_groups: { grid_cell_key: string; returned: LatLngO; sample_ids: string[] }[]
  exposure: { level: RainLevel; max_precipitation_mm: number | null; max_probability_pct: number | null; wettest_sample_id: string | null }
  api_status: ApiStatus
}
export interface JourneyRoute { id: string; label: string; distance_m: number; status: string; recommended: boolean; route_weather?: RouteWeather }
export interface JourneyEval { journey_id: string; start_name: string | null; end_name: string | null; evaluated_at: string; routes: JourneyRoute[]; recommended_route_id: string | null }
