import { Check, Flag, FlaskConical, Navigation, ShieldQuestion, TriangleAlert, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ProviderBadge, RainBadge, StatusBadge } from '../../components/Badges'
import RouteCard from '../../components/RouteCard'
import ExplanationPanel from '../../components/routes/ExplanationPanel'
import type { AssessmentNotice } from '../../hooks/useRouteEvaluation'
import { fmtDist, fmtDur, fmtNum } from '../../services/format'
import type { EvaluatedRoute, EvaluationResponse, Segment } from '../../types'

interface Props {
  data: EvaluationResponse; selectedId: string | null; activeSegmentId: string | null; changedIds: string[]; notice: AssessmentNotice | null; reportHref: string
  onSelect: (id: string) => void; onSegment: (r: EvaluatedRoute, s: Segment) => void; onStart: (r: EvaluatedRoute) => void; onAccept: (id: string) => void; onDismiss: () => void; onUnderpass: (id: string) => void
}
const via = (r: EvaluatedRoute) => [...new Set((r.steps ?? []).filter((s) => s.road_name && s.distance_m > 150).sort((a, b) => b.distance_m - a.distance_m).map((s) => s.road_name))].slice(0, 2).join(' and ')

function Notice({ p }: { p: Props }) {
  const n = p.notice!, d = p.data
  const alt = n.reroute && d.routes.find((r) => r.id === n.reroute!.to_route_id)
  return (
    <div role="status" className="animate-slide-up rounded-[18px] border border-uncertain/50 bg-uncertain-soft p-4">
      <div className="flex items-start justify-between gap-2"><p className="flex items-center gap-2 font-display text-sm font-bold text-uncertain-strong"><TriangleAlert size={16} aria-hidden />Conditions changed on your route</p><button type="button" onClick={p.onDismiss} aria-label="Dismiss notice" className="text-ink-mute hover:text-ink"><X size={15} /></button></div>
      <ul className="mt-2 space-y-1.5 text-[13px]">{n.changes.map((c) => <li key={c.route_id}><b>{c.label}</b>: {c.previous_status.toLowerCase()} to <b>{c.status.toLowerCase()}</b>. <span className="text-ink-soft">{c.reason}</span>{c.affected_segment_indices.length ? ` (section ${c.affected_segment_indices.map((i) => i + 1).join(', ')})` : ''}</li>)}</ul>
      {alt && <div className="mt-3 rounded-xl bg-white p-3 text-[13px]"><p><b>{alt.label} is an alternative</b>, {fmtDist(n.reroute!.extra_distance_m)} longer ({fmtDur(n.reroute!.extra_duration_s)} more). <span className="text-ink-soft">{n.reroute!.reason}</span></p><button type="button" className="btn btn-primary mt-2 !px-4 !py-2" onClick={() => p.onAccept(alt.id)}><Check size={15} aria-hidden />Switch to {alt.label}</button></div>}
      <p className="mt-2 text-[11.5px] text-ink-soft">Your route stays as it is until you switch.</p>
    </div>
  )
}

/** Walking uses the evidence engine (/routes/evaluate): sections are clear, uncertain, blocked or unknown from ground reports. */
export default function WalkResults(p: Props) {
  const d = p.data
  const best = d.routes.find((r) => r.id === d.recommended_route_id)
  const sel = d.routes.find((r) => r.id === p.selectedId) ?? null
  return (
    <div className="space-y-4 p-4">
      {p.notice && <Notice p={p} />}
      {best ? (
        <section aria-label="Best route right now" className="rounded-[18px] border border-clear/30 bg-clear-soft p-4">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-clear-strong"><Check size={14} strokeWidth={3} aria-hidden />Best route right now</p>
          <p className="font-display mt-0.5 text-[24px] font-extrabold leading-tight">Take {best.label}</p>
          <p className="tnum mt-0.5 text-[13.5px] font-semibold">{fmtDur(best.duration_s)}, {fmtDist(best.distance_m)}{via(best) ? ` via ${via(best)}` : ''}</p>
          <p className="mt-2 text-[13px] leading-snug text-ink-soft">{d.recommendation_summary}</p>
          <div className="mt-3 flex gap-2"><button type="button" className="btn btn-primary flex-1" onClick={() => p.onStart(best)}><Navigation size={15} aria-hidden />Start navigation</button><Link to={p.reportHref} className="btn"><Flag size={15} className="text-report" aria-hidden />Report here</Link></div>
        </section>
      ) : (
        <section role="status" aria-label="No confident recommendation" className="rounded-[18px] border border-uncertain/40 bg-uncertain-soft p-4">
          <p className="flex items-start gap-2 font-display text-[16px] font-extrabold leading-snug text-uncertain-strong"><ShieldQuestion size={20} className="mt-px shrink-0" aria-hidden />No route can be confidently recommended</p>
          <p className="mt-1.5 text-[13px] text-ink-soft">We recommend a walk only when recent ground reports show the path is passable. A missing report is not proof it is safe.</p>
          <details className="mt-1.5 text-[12.5px] text-ink-soft"><summary className="link cursor-pointer">Full explanation</summary><p className="mt-1">{d.recommendation_summary}</p></details>
          <div className="mt-3 flex gap-2">{sel && <button type="button" className="btn btn-primary flex-1" onClick={() => p.onStart(sel)}><Navigation size={15} aria-hidden />Start {sel.label} anyway</button>}<Link to={p.reportHref} className="btn"><Flag size={15} className="text-report" aria-hidden />Report here</Link></div>
        </section>
      )}
      {d.provider_note && <p className="flex items-start gap-1.5 text-xs text-uncertain-strong"><TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden />{d.provider_note}</p>}
      <section aria-label="Compare routes" className="space-y-2.5">
        <div className="flex items-center justify-between"><h2 className="font-display text-[15px] font-bold">Compare routes</h2><ProviderBadge provider={d.provider} short /></div>
        {d.routes.map((r) => <RouteCard key={r.id} route={r} selected={r.id === p.selectedId} changed={p.changedIds.includes(r.id)} highlight={p.notice?.changes.find((c) => c.route_id === r.id)?.affected_segment_indices} onSelect={() => p.onSelect(r.id)} onPickSegment={(s) => p.onSegment(r, s)} activeSegmentId={p.activeSegmentId} />)}
      </section>
      {sel && (
        <section className="card p-4" aria-label={`Why ${sel.label}`}>
          <div className="flex items-center justify-between gap-2"><h2 className="font-display flex items-center gap-2 text-[15px] font-bold">Why {sel.label}?<StatusBadge status={sel.status} size="sm" /></h2>{best && sel.id !== best.id && <button type="button" className="btn !px-3 !py-1.5 !text-xs" onClick={() => p.onStart(sel)}><Navigation size={13} aria-hidden />Start</button>}</div>
          <ExplanationPanel data={d} route={sel} onSelectRoute={p.onSelect} onOpenUnderpass={p.onUnderpass} />
        </section>
      )}
      <Link to="/simulator" className="btn w-full"><FlaskConical size={15} className="text-uncertain-strong" aria-hidden />What if conditions change on this trip?</Link>
      <p className="tnum flex flex-wrap items-center gap-2 text-xs text-ink-soft"><RainBadge level={d.weather.rain_level} />At the start now: {d.weather.current.precipitation_mm == null ? 'rain unknown' : fmtNum(d.weather.current.precipitation_mm, ' mm')}{d.weather.current.temperature_c == null ? '' : `, ${fmtNum(d.weather.current.temperature_c, ' °C', 0)}`}{d.weather.is_live ? '' : ' (fallback data, not live)'}</p>
    </div>
  )
}
