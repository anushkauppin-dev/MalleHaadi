import { Flag, History, LocateFixed, CloudRain } from 'lucide-react'
import { flyTo } from '../../map/camera'
import { mapActions } from '../../map/store'
import { ageText, fmtDist, fmtNum } from '../../services/format'
import { hm } from '../../services/time'
import type { EvaluatedRoute, Evidence, Segment } from '../../types'
import { RainBadge, ReportStatusBadge, StatusBadge } from '../../components/Badges'
import KindBadge from '../../workspace/KindBadge'
import { Facts, Sect } from '../../workspace/details/parts'

const EFFECT: Record<Evidence['effect'], [string, string]> = {
  blocks: ['Blocks the path', 'text-blocked-strong'], raises_concern: ['Raises concern', 'text-uncertain-strong'], supports_clear: ['Supports clear', 'text-clear-strong'],
  informational: ['For information', 'text-ink-soft'], ignored_stale: ['Ignored: too old', 'text-ink-mute'], ignored_duplicate: ['Ignored: duplicate photo', 'text-ink-mute'],
}
function Item({ e }: { e: Evidence }) {
  const [label, cls] = EFFECT[e.effect]
  const Icon = e.kind === 'historical' ? History : e.kind === 'weather' ? CloudRain : Flag
  const at = e.longitude != null && e.latitude != null ? ([e.longitude, e.latitude] as [number, number]) : undefined
  // historical evidence may be an underpass record: those are titled that way by the API
  const open = e.kind === 'current_report' ? () => mapActions.select({ kind: 'report', id: e.ref_id, at }) : e.kind === 'historical' ? () => mapActions.select({ kind: e.title.startsWith('Underpass:') ? 'underpass' : 'incident', id: e.ref_id, at }) : null
  return (
    <li className="rounded-[14px] bg-field p-3">
      <div className="flex items-start justify-between gap-2"><p className="flex min-w-0 items-center gap-1.5 font-semibold text-ink"><Icon size={13} className="shrink-0" aria-hidden /><span className="truncate">{e.title}</span></p>{e.status && <ReportStatusBadge status={e.status} />}</div>
      <p className={`text-[12px] font-semibold ${cls}`}>{label}{e.severity ? `, ${e.severity} severity` : ''}</p>
      {e.detail && <p className="mt-1 text-[12.5px] leading-snug">{e.detail}</p>}
      <p className="mt-1 text-[11.5px] text-ink-mute">{[e.freshness + (e.age_minutes != null ? `, ${ageText(e.age_minutes)}` : ''), e.distance_to_segment_m != null && `${fmtDist(e.distance_to_segment_m)} away`, e.source, e.location_quality && `position: ${e.location_quality}`].filter(Boolean).join(' · ')}</p>
      <div className="mt-1.5 flex gap-3 text-[12.5px]">{open && <button type="button" className="link" onClick={open}>Open details</button>}{at && <button type="button" className="link inline-flex items-center gap-1" onClick={() => void flyTo(at)}><LocateFixed size={12} aria-hidden />Show on map</button>}</div>
    </li>
  )
}
/** Evidence behind one section of an evaluated walking route. */
export default function WalkSegment({ route, segment: s }: { route: EvaluatedRoute; segment: Segment }) {
  const w = s.weather
  return (
    <>
      <div className="flex items-center gap-2"><StatusBadge status={s.status} /><span className="tnum text-[12px] text-ink-mute">{route.label}, {fmtDist(s.start_distance_m)} to {fmtDist(s.end_distance_m)}</span></div>
      <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink">{s.explanation}</p>
      <div className="mt-1">
        <Sect title={`Evidence (${s.evidence.length})`}>{s.evidence.length ? <ul className="space-y-2">{s.evidence.map((e, i) => <Item key={`${e.ref_id}${i}`} e={e} />)}</ul> : <p>Nothing matched this section. Without a recent ground report it stays Unknown. It is never assumed safe.</p>}</Sect>
        <Sect title="Rain when you arrive" right={<KindBadge kind="forecast" />}>
          {w ? <><div className="mb-2"><RainBadge level={w.exposure} /></div><Facts rows={[['Expected at', hm(s.eta)], ['Rain', w.precipitation_mm == null ? null : fmtNum(w.precipitation_mm, ' mm')], ['Chance', w.precipitation_probability_pct == null ? null : fmtNum(w.precipitation_probability_pct, '%', 0)], ['Temperature', w.temperature_c == null ? null : fmtNum(w.temperature_c, ' °C')]]} /><p className="mt-1.5 text-[12px]">From a grid several km wide, not this street.{route.route_weather.is_live ? '' : ' Fallback data, not live.'}</p></> : <p>No forecast for this section.</p>}
        </Sect>
      </div>
    </>
  )
}
