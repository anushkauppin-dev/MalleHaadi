export type Risk = 'high' | 'medium' | 'low' | 'unclassified'
export interface HistLoc {
  id: string; name: string; latitude: number; longitude: number; area: string | null; hazard_type: string
  historical_period: string; risk_level: Risk; description: string; source_name: string; source_url: string | null; source_year: number | null
  coordinate_quality: string; confidence_note: string; is_illustrative: boolean; kind: 'historical'; last_updated: string
}
export interface HistList { locations: HistLoc[]; total: number; last_updated: string; disclaimer: string }
export interface HistSummary {
  total: number; last_updated: string; by_area: Record<string, number>; by_hazard_type: Record<string, number>; by_risk_level: Record<string, number>
  by_coordinate_quality: Record<string, number>; with_source_url: number; areas: string[]; hazard_types: string[]; risk_levels: string[]; disclaimer: string
}
