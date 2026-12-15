export type Category = 'waterlogging' | 'flooding' | 'fallen_tree' | 'damaged_footpath' | 'blocked_pedestrian_path' | 'open_manhole' | 'underpass_obstruction' | 'other'
export type Severity = 'low' | 'medium' | 'high'
export type ReportStatus = 'UNVERIFIED' | 'AI_ANALYZED' | 'COMMUNITY_CORROBORATED' | 'DISPUTED' | 'EXPIRED'
export type LocationSource = 'gps' | 'map' | 'search' | 'seed'

export interface ImageAnalysis {
  hazard_detected: boolean; category: Category; severity: Severity; confidence: number; description: string; recommended_action: string
  provider: string; is_fallback: boolean; disclaimer: string; visible_evidence?: string[]; limitations?: string[]
}
export interface Report {
  id: string; category: Category; severity: Severity; latitude: number; longitude: number; description: string
  image_url: string | null; image_sha256?: string | null; duplicate_of?: string | null; analysis: ImageAnalysis | null
  created_at: string; captured_at?: string | null; location_source?: LocationSource; source: 'community' | 'seed_demo'
  status: ReportStatus; verify_count: number; dispute_count: number; observation: 'hazard' | 'passable'; area?: string | null; kind: string
}
export interface ReportList { reports: Report[]; total?: number }
export interface Stats { total: number; by_category: Record<string, number>; by_status: Record<string, number>; by_area: Record<string, number>; last_24h: number; with_images: number; generated_at?: string }
export interface GeoResult { id: string; name: string; display_name: string; latitude: number; longitude: number; area: string | null; source: string; is_approximate: boolean }
export interface GeoResponse { query: string; results: GeoResult[]; provider_status: { provider: string; ok: boolean; error: string | null } }
export interface Picked { lat: number; lng: number; source: 'gps' | 'map' | 'search'; label?: string; accuracy?: number | null }

export const BBOX = { latMin: 12.7, latMax: 13.3, lngMin: 77.3, lngMax: 77.9 }
export const inBengaluru = (lat: number, lng: number) => lat >= BBOX.latMin && lat <= BBOX.latMax && lng >= BBOX.lngMin && lng <= BBOX.lngMax
