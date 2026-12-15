import { Footprints, Star, TrafficCone, CloudRain, ShieldAlert, History } from 'lucide-react'
import type { EvaluatedRoute, RouteStatus, Segment } from '../types'
import { fmtDist, fmtDur } from '../services/format'
import { STATUS_COLOR } from '../map/style'
import { ProviderBadge, StatusBadge } from './Badges'

const PATTERN: Record<RouteStatus, string> = {
  CLEAR: 'none',
  BLOCKED: 'repeating-linear-gradient(45deg, rgba(255,255,255,.55) 0 2px, transparent 2px 5px)',
  UNCERTAIN: 'repeating-linear-gradient(90deg, rgba(255,255,255,.6) 0 4px, transparent 4px 8px)',
  UNKNOWN: 'radial-gradient(rgba(255,255,255,.7) 1px, transparent 1.2px) 0 0/5px 5px',
}

/** Clickable segment timeline: one block per ~500 m segment, pattern + colour so status is not colour-only. */
export function SegmentStrip({ route, onPick, activeId, highlight }: { route: EvaluatedRoute; onPick: (s: Segment) => void; activeId?: string | null; highlight?: number[] }) {
  const total = route.segments.reduce((a, s) => a + s.length_m, 0) || 1
  return (
    <div>
      <div className="flex h-5 gap-px overflow-hidden rounded-md" role="list" aria-label="Route segments">
        {route.segments.map((s) => (
          <button key={s.id} role="listitem" onClick={(e) => { e.stopPropagation(); onPick(s) }}
            aria-label={`Segment ${s.index + 1}, ${s.status.toLowerCase()}, ${fmtDist(s.length_m)}`} title={`Segment ${s.index + 1}: ${s.status}`}
            style={{ flexGrow: s.length_m / total, flexBasis: 0, background: `${PATTERN[s.status]}, ${STATUS_COLOR[s.status]}` }}
            className={`min-w-[5px] transition-opacity hover:opacity-80 ${activeId === s.id ? 'ring-2 ring-ink ring-inset' : ''} ${highlight?.includes(s.index) ? 'outline outline-2 -outline-offset-2 outline-ink' : ''}`} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-ink-mute"><span>Start</span><span>{route.segments.length} segments · tap one for evidence</span><span>End</span></div>
    </div>
  )
}

export function routeHazards(route: EvaluatedRoute) {
  const seen = new Set<string>()
  for (const s of route.segments) for (const e of s.evidence) if (e.kind === 'current_report' && (e.effect === 'blocks' || e.effect === 'raises_concern')) seen.add(e.ref_id)
  return seen.size
}
export const affectedSegments = (route: EvaluatedRoute) => route.segments.filter((s) => s.status === 'BLOCKED' || s.status === 'UNCERTAIN').length

interface Props {
  route: EvaluatedRoute
  selected: boolean
  changed: boolean
  onSelect: () => void
  onPickSegment: (s: Segment) => void
  activeSegmentId: string | null
  highlight?: number[]
}

/** Comparison card: ground status first; weather warning and history are separate badges. */
export default function RouteCard({ route, selected, changed, onSelect, onPickSegment, activeSegmentId, highlight }: Props) {
  const hazards = routeHazards(route)
  const aff = affectedSegments(route)
  const rain = route.route_weather?.exposure?.level
  const rainOn = rain && rain !== 'none' && rain !== 'unknown'
  const hist = route.evidence_summary?.historical_hotspots ?? 0
  const ups = route.underpasses?.length ?? 0
  return (
    <article className={`card overflow-hidden transition-all ${selected ? 'border-brand-600 ring-2 ring-brand-600/25' : 'hover:border-brand-300'} ${changed ? 'rr-card-changed' : ''}`}
      style={{ borderTop: `4px solid ${STATUS_COLOR[route.status]}` }} aria-current={selected}>
      <button onClick={onSelect} className="block w-full p-4 pb-3 text-left" aria-label={`${route.label}, ${route.status.toLowerCase()}`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-bold">{route.label}</h3>
              {route.recommended && <span className="pill !bg-brand-700 !text-white !text-[10px] uppercase tracking-wide"><Star size={10} fill="currentColor" aria-hidden />Recommended</span>}
            </div>
            <p className="num mt-1 flex items-center gap-3 text-sm text-ink-soft">
              <span className="flex items-center gap-1"><Footprints size={14} aria-hidden />{fmtDur(route.duration_s)}</span><span>{fmtDist(route.distance_m)}</span>
            </p>
          </div>
          <StatusBadge status={route.status} />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {hazards > 0 && <span className="pill pill-blocked !text-[11px]"><ShieldAlert size={11} aria-hidden />{hazards} ground report{hazards > 1 ? 's' : ''} on route</span>}
          {aff > 0 && <span className="pill pill-uncertain !text-[11px]">{aff} segment{aff > 1 ? 's' : ''} affected</span>}
          {rainOn && <span className="pill pill-rain !text-[11px]"><CloudRain size={11} aria-hidden />Rain warning: {rain} (forecast)</span>}
          {hist > 0 && <span className="pill pill-hist !text-[11px]"><History size={11} aria-hidden />{hist} historical spot{hist > 1 ? 's' : ''}</span>}
          {ups > 0 && <span className="pill !text-[11px]"><TrafficCone size={11} aria-hidden />{ups} underpass{ups > 1 ? 'es' : ''}</span>}
          {route.source === 'demo-fallback' && <ProviderBadge provider="demo-fallback" short />}
        </div>
        {route.reasons[0] && <p className="mt-2 text-[13px] leading-snug text-ink-soft">{route.reasons[0]}</p>}
      </button>
      <div className="px-4 pb-4"><SegmentStrip route={route} onPick={onPickSegment} activeId={activeSegmentId} highlight={highlight} /></div>
    </article>
  )
}
