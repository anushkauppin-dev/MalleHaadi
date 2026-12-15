import type { Report } from '../reports/types'

export type UpStatus = 'unknown' | 'possible_waterlogging' | 'reported_obstructed' | 'verified_blocked' | 'recent_clear_observation'
export interface UpHistorical { period: string; hazard_type: string; description: string; source_name: string; source_url: string | null; source_year: number | null; confidence_note: string }
export interface Underpass {
  id: string; name: string; type: string; latitude: number; longitude: number; area: string | null; coordinate_quality: string
  historical: UpHistorical; historical_status: string; current_status: UpStatus; current_assessment: string
  last_known_observation: { report_id: string; category: string; status: string; observed_at: string; observation: 'hazard' | 'passable' } | null
  pedestrian_use_documented?: boolean; nearby_report_ids: string[]; pedestrian_accessibility: 'unverified' | 'recent_passable_report' | 'obstruction_reported'
  weather_note: string | null; alternative_crossing: string | null; kind: 'underpass'; last_updated: string
  nearby_reports?: Report[]
}
export interface UpList { underpasses: Underpass[]; total: number; last_updated: string; disclaimer: string }

export const UP_STATUS: Record<UpStatus, { label: string; color: string; hint: string }> = {
  unknown: { label: 'Current conditions unknown', color: '#6b7d86', hint: 'No recent observations. Not a statement that it is dry or flooded.' },
  possible_waterlogging: { label: 'Possible waterlogging', color: '#b86f0c', hint: 'A recent unverified report mentions water here.' },
  reported_obstructed: { label: 'Currently reported obstructed', color: '#d6452d', hint: 'A recent report says the way is obstructed. Not yet confirmed by others.' },
  verified_blocked: { label: 'Verified blocked', color: '#a8301c', hint: 'Obstruction confirmed by the community.' },
  recent_clear_observation: { label: 'Recent clear observation', color: '#0a7556', hint: 'A recent report says people could pass.' },
}
export const UP_TYPE: Record<string, string> = { road_underpass: 'Road underpass', railway_underpass: 'Railway underpass', pedestrian_subway: 'Pedestrian subway', flyover_underside: 'Flyover underside', other: 'Other' }

