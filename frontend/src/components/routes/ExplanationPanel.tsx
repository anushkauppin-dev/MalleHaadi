import { CloudRain, History, TrafficCone, Users, CircleHelp, Lightbulb } from 'lucide-react'
import type { ReactNode } from 'react'
import type { EvaluatedRoute, EvaluationResponse } from '../../types'
import { fmtDist, fmtNum } from '../../services/format'
import { RainBadge } from '../Badges'
import EvidenceCoverage from './EvidenceCoverage'

const UP_STATUS: Record<string, string> = {
  unknown: 'No recent observations', possible_waterlogging: 'Possible waterlogging reported', reported_obstructed: 'Obstruction reported',
  verified_blocked: 'Obstruction verified by community', recent_clear_observation: 'Recent passable observation',
}

function Sec({ Icon, title, tone = 'text-brand-600', children }: { Icon: typeof CloudRain; title: string; tone?: string; children: ReactNode }) {
  return (
    <section className="py-3">
      <h4 className="mb-1.5 flex items-center gap-2 text-sm font-bold text-ink"><Icon size={15} className={tone} aria-hidden />{title}</h4>
      <div className="text-[13px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  )
}

/** Why this route has this status, separated by evidence type. Nothing here is invented: every line is backend data. */
export default function ExplanationPanel({ data, route, onSelectRoute, onOpenUnderpass }: {
  data: EvaluationResponse; route: EvaluatedRoute
  onSelectRoute: (id: string) => void; onOpenUnderpass: (id: string) => void
}) {
  const w = route.route_weather
  const es = route.evidence_summary
  const hist = route.segments.flatMap((s) => s.evidence).filter((e) => e.type === 'historical' && !e.title.startsWith('Underpass:'))
  const histUnique = [...new Map(hist.map((e) => [e.ref_id, e])).values()]
  const unobs = route.evidence_coverage?.unobserved
  const ups = route.underpasses ?? []
  return (
    <div className="divide-y divide-line">
      <Sec Icon={Lightbulb} title="Why this recommendation">
        {route.recommended ? <p>{data.recommendation_summary}</p> : (
          <ul className="list-disc space-y-1 pl-4">{(route.reasons.length ? route.reasons : ['No reasons were returned for this route.']).map((r, i) => <li key={i}>{r}</li>)}</ul>
        )}
        {route.score != null && <p className="num mt-2 text-xs text-ink-mute">Backend ranking value: {fmtNum(route.score, '', 1)}. Lower-ranked routes are shown for comparison only.</p>}
      </Sec>

      <Sec Icon={CloudRain} title="Weather evidence (forecast, separate from ground)" tone="text-rain">
        <div className="mb-1.5 flex flex-wrap items-center gap-2"><RainBadge level={w.exposure.level} /><span className="num text-xs">max {fmtNum(w.exposure.max_precipitation_mm, ' mm')} · up to {fmtNum(w.exposure.max_probability_pct, '%', 0)} chance</span></div>
        <p>A model grid cell is several km wide: this is not street-level rain. Rain alone never marks a path blocked.{!w.is_live && ' This weather is a demo fallback, not live.'}</p>
      </Sec>

      <Sec Icon={History} title="Historical vulnerability" tone="text-hist">
        {histUnique.length ? (
          <ul className="list-disc space-y-1 pl-4">{histUnique.map((e) => <li key={e.ref_id}><b className="text-ink">{e.title}</b>: {e.detail || 'historically flood-prone area'}</li>)}</ul>
        ) : <p>No historical flood records within 150 m of this route.</p>}
        <p className="mt-1.5 text-xs text-hist-strong">Historical vulnerability is not current flooding.</p>
      </Sec>

      <Sec Icon={Users} title="Community reports" tone="text-report">
        <p className="num">{es.fresh_reports} fresh, {es.stale_reports} stale (ignored), {es.unverified_reports} unverified, {es.corroborated_reports} corroborated.</p>
      </Sec>

      <Sec Icon={TrafficCone} title="Underpasses on this route">
        {ups.length === 0 ? <p>No documented underpass within 60 m of this route.</p> : (
          <ul className="space-y-2">
            {ups.map((u) => (
              <li key={u.underpass_id} className="rounded-xl border border-line bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button className="link text-sm" onClick={() => onOpenUnderpass(u.underpass_id)}>{u.name}</button>
                  <span className={`pill ${u.affects_eligibility ? 'pill-blocked' : 'pill-unknown'} !text-[11px]`}>{UP_STATUS[u.current_status] ?? u.current_status}</span>
                </div>
                <p className="num mt-1 text-[11px] text-ink-mute">{fmtDist(u.distance_along_m)} along the route, segment {u.segment_index + 1}</p>
                <p className="mt-1 text-xs">{u.effect_explanation}</p>
                {u.historical_summary && <p className="mt-1 text-xs text-hist-strong">{u.historical_summary}</p>}
                {u.alternative_route_id && data.routes.some((r) => r.id === u.alternative_route_id) && (
                  <button className="btn mt-2 !px-3 !py-1.5 !text-xs" onClick={() => onSelectRoute(u.alternative_route_id!)}>Compare alternative: {data.routes.find((r) => r.id === u.alternative_route_id)?.label}</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Sec>

      <Sec Icon={CircleHelp} title="Unknown sections" tone="text-unknown">
        {unobs ? (unobs.segment_indices.length
          ? <p>{unobs.segment_indices.length} of {route.segments.length} segments ({fmtDist(unobs.length_m)}) have no fresh ground observation. They are Unknown, not safe.</p>
          : <p>Every segment has a fresh ground observation.</p>)
          : <p>{route.segments.filter((s) => s.status === 'UNKNOWN').length} of {route.segments.length} segments are Unknown (no fresh ground observation).</p>}
      </Sec>

      <div className="py-3">
        <h4 className="mb-1 text-sm font-bold text-ink">Evidence coverage</h4>
        <EvidenceCoverage route={route} />
      </div>
    </div>
  )
}
