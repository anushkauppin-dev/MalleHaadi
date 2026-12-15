export const ageText = (min: number | null) => (min == null ? 'age unknown' : min < 60 ? `${Math.round(min)} min old` : `${(min / 60).toFixed(1)} h old`)
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)
export const fmtDur = (s: number) => {
  const m = Math.max(1, Math.round(s / 60))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}
export const fmtNum = (v: number | null | undefined, unit = '', digits = 1) => (v == null ? 'n/a' : `${Number(v.toFixed(digits))}${unit}`)
export const fmtTime = (iso: string) => {
  // weather times may be naive local strings; show HH:MM as given
  const m = /T(\d\d:\d\d)/.exec(iso)
  return m ? m[1] : iso
}
export const CATEGORY_LABEL: Record<string, string> = {
  waterlogging: 'Waterlogging', flooding: 'Flooding', fallen_tree: 'Fallen tree', damaged_footpath: 'Damaged footpath',
  road_obstruction: 'Blocked pedestrian path', blocked_pedestrian_path: 'Blocked pedestrian path', underpass_obstruction: 'Underpass obstruction', open_manhole: 'Open manhole', other: 'Other',
}
export const STATUS_LABEL: Record<string, string> = {
  UNVERIFIED: 'Unverified', AI_ANALYZED: 'AI analysed', COMMUNITY_CORROBORATED: 'Community corroborated', DISPUTED: 'Disputed', EXPIRED: 'Expired',
}
export const HAZARD_LABEL: Record<string, string> = {
  lake_overflow: 'Lake overflow', road_waterlogging: 'Road waterlogging', underpass_flooding: 'Underpass flooding',
  stormwater_drain_overflow: 'Stormwater drain overflow', residential_inundation: 'Residential inundation', other: 'Other',
}
