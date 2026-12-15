import type { EvaluatedRoute, EvaluationResponse, Report, RouteStatus } from '../../types'

/** V3 additions, declared locally and defensively (every field optional) so this feature works against v2 and v3 backends. */
export type Modifier = 'left' | 'right' | 'slight left' | 'slight right' | 'sharp left' | 'sharp right' | 'straight' | 'uturn' | null
export interface Step {
  index: number
  instruction: string
  maneuver: string
  modifier: Modifier
  road_name: string
  distance_m: number
  duration_s: number
  start_distance_m: number
  location: [number, number]
  segment_index: number
}
export interface RouteUnderpass {
  underpass_id: string
  name: string
  current_status: string
  distance_to_route_m: number
  distance_along_m: number
  segment_index: number
  affects_eligibility: boolean
  effect_explanation: string
  historical_summary: string
  alternative_route_id: string | null
}
export interface NavRoute extends Omit<EvaluatedRoute, 'steps' | 'underpasses' | 'steps_source' | 'steps_note' | 'evidence_coverage'> {
  steps?: Step[]
  steps_source?: 'graphhopper' | 'osrm' | 'ors' | 'none'
  steps_note?: string | null
  underpasses?: RouteUnderpass[]
}
export interface NavAssessment extends Omit<EvaluationResponse, 'routes'> { routes: NavRoute[] }

export interface RouteChange {
  route_id: string
  label: string
  previous_status: RouteStatus
  status: RouteStatus
  previous_recommended: boolean
  recommended: boolean
  reason: string
  report_id: string | null
  affected_segment_indices: number[]
}
export interface RerouteSuggestion {
  from_route_id: string
  to_route_id: string
  extra_distance_m: number
  extra_duration_s: number
  reason: string
}
export interface AssessmentUpdate {
  journey_id: string
  reason: string
  changed_route_ids: string[]
  assessment: NavAssessment
  previous_recommended_route_id?: string | null
  changes?: RouteChange[]
  reroute_suggestion?: RerouteSuggestion | null
}
export type { Report, RouteStatus }
