import { ageText } from './geo'
import type { NavRoute, Step } from './types'

export const AHEAD_M = 400

export interface AheadItem {
  key: string
  kind: 'segment' | 'underpass'
  distance_m: number
  severe: boolean
  title: string
  text: string
  voice: string | null
  segment_index: number
}

function statusPhrase(s: string | null | undefined): string {
  if (s === 'COMMUNITY_CORROBORATED') return 'Corroborated by other people.'
  if (s === 'DISPUTED') return 'Disputed by other people.'
  return 'Conditions are unverified.'
}

/** Hazards and underpasses within AHEAD_M of the current progress, from the backend assessment only. */
export function upcomingAhead(route: NavRoute, along: number, scale: number): AheadItem[] {
  const out: AheadItem[] = []
  const a = along * scale
  for (const seg of route.segments ?? []) {
    if (seg.status !== 'BLOCKED' && seg.status !== 'UNCERTAIN') continue
    if (seg.end_distance_m <= a) continue
    const d = Math.max(0, seg.start_distance_m - a)
    if (d > AHEAD_M) continue
    const ev = (seg.evidence ?? []).find((e) => e.effect === 'blocks' || e.effect === 'raises_concern')
    const blocked = seg.status === 'BLOCKED'
    const age = ev?.age_minutes != null ? ` (${ev.age_minutes < 60 ? `${Math.round(ev.age_minutes)} min` : `${Math.round(ev.age_minutes / 60)} h`} ago)` : ''
    out.push({
      key: `seg:${route.id}:${seg.index}`, kind: 'segment', distance_m: d, severe: blocked, segment_index: seg.index,
      title: blocked ? 'Blocked section ahead' : 'Hazard reported ahead',
      text: ev ? `${ev.title}${age}. ${statusPhrase(ev.status)}` : seg.explanation,
      voice: blocked ? 'Blocked section ahead.' : 'Hazard reported ahead.',
    })
  }
  for (const u of route.underpasses ?? []) {
    const d = u.distance_along_m - a
    if (d < -20 || d > AHEAD_M) continue
    out.push({
      key: `up:${route.id}:${u.underpass_id}`, kind: 'underpass', distance_m: Math.max(0, d), severe: u.affects_eligibility, segment_index: u.segment_index,
      title: `Underpass ahead: ${u.name}`, text: u.effect_explanation || u.historical_summary,
      voice: u.affects_eligibility ? `Underpass ahead. ${u.effect_explanation}` : null,
    })
  }
  return out.sort((x, y) => x.distance_m - y.distance_m)
}

export interface StepState {
  steps: Step[]
  nextIdx: number          // index in steps of the next maneuver (or last step)
  next: Step | null
  distToNext: number       // provider metres
  currentRoad: string
  arrived: boolean
}
export function stepState(route: NavRoute, along: number, scale: number): StepState {
  const steps = route.steps ?? []
  const a = along * scale
  const remaining = Math.max(0, route.distance_m - a)
  if (!steps.length) return { steps, nextIdx: -1, next: null, distToNext: remaining, currentRoad: '', arrived: remaining < 25 && a > 0 }
  let nextIdx = steps.findIndex((s, i) => i > 0 && s.start_distance_m > a + 2)
  if (nextIdx < 0) nextIdx = steps.length - 1
  const next = steps[nextIdx]
  const cur = steps[Math.max(0, nextIdx - 1)]
  const distToNext = Math.max(0, next.start_distance_m - a)
  const arrived = next.maneuver === 'arrive' ? distToNext < 25 : remaining < 25 && a > 0
  return { steps, nextIdx, next, distToNext, currentRoad: cur.road_name || '', arrived }
}

export function spokenInstruction(s: Step): string {
  const t = s.instruction.trim()
  return t.charAt(0).toLowerCase() + t.slice(1)
}
export const round10 = (m: number) => Math.max(10, Math.round(m / 10) * 10)
export { ageText }
