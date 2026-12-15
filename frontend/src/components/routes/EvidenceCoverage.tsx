import { CircleHelp } from 'lucide-react'
import type { EvaluatedRoute } from '../../types'
import { fmtDist } from '../../services/format'

const pct = (f: number | null | undefined) => (f == null ? 'No data' : `${Math.round(f * 100)}%`)

function Meter({ f, color }: { f: number | null | undefined; color: string }) {
  return (
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-field" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={f == null ? undefined : Math.round(f * 100)} aria-label={f == null ? 'no data' : undefined}>
      {f != null && <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(f * 100)}%`, background: color }} />}
    </div>
  )
}

function Row({ label, def, children }: { label: string; def?: string; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink">
        {label}
        {def && <span title={def} tabIndex={0} aria-label={`${label}: ${def}`} className="cursor-help text-ink-mute hover:text-brand-600"><CircleHelp size={12} aria-hidden /></span>}
      </div>
      {children}
    </div>
  )
}

/** Evidence coverage straight from route.evidence_coverage. Nothing is computed here; null shows an em dash. */
export default function EvidenceCoverage({ route }: { route: EvaluatedRoute }) {
  const c = route.evidence_coverage
  if (!c) return <p className="text-xs text-ink-mute">Evidence coverage detail is not available from this API version.</p>
  const age = c.freshness.newest_age_minutes
  return (
    <div className="divide-y divide-line" aria-label="Evidence coverage">
      <Row label="Weather forecast data" def={c.weather.definition}>
        <div className="flex items-center gap-3"><Meter f={c.weather.fraction} color="#2f80c9" /><span className="num w-10 text-right text-xs font-bold">{pct(c.weather.fraction)}</span></div>
        <p className="num mt-1 text-[11px] text-ink-mute">{c.weather.samples_with_data} of {c.weather.samples_total} samples{c.weather.freshness_minutes != null ? `, fetched ${Math.round(c.weather.freshness_minutes)} min ago` : ''}</p>
      </Row>
      <Row label="Historical exposure" def={c.historical.definition}>
        <div className="flex items-center gap-3"><Meter f={c.historical.fraction} color="#7a5bd1" /><span className="num w-10 text-right text-xs font-bold">{pct(c.historical.fraction)}</span></div>
        <p className="num mt-1 text-[11px] text-ink-mute">{c.historical.records_nearby} flood records and {c.historical.underpasses_nearby} underpasses nearby. This is exposure, not completeness.</p>
      </Row>
      <Row label="Ground observation" def={c.ground_observation.definition}>
        <div className="flex items-center gap-3"><Meter f={c.ground_observation.fraction} color="#0f9d74" /><span className="num w-10 text-right text-xs font-bold">{pct(c.ground_observation.fraction)}</span></div>
        <p className="num mt-1 text-[11px] text-ink-mute">{c.ground_observation.fresh_observation_count} fresh observations</p>
      </Row>
      <Row label="Freshness">
        <p className="num text-xs text-ink-soft">Newest evidence: {age == null ? 'No data' : age < 60 ? `${Math.round(age)} min old` : `${(age / 60).toFixed(1)} h old`}</p>
        <p className="num mt-0.5 text-[11px] text-ink-mute">{c.freshness.fresh_count} fresh · {c.freshness.aging_count} aging · {c.freshness.stale_count} stale (ignored)</p>
      </Row>
      <Row label="Verification">
        <p className="num text-[11px] text-ink-soft">{c.verification.corroborated} corroborated · {c.verification.unverified} unverified · {c.verification.disputed} disputed</p>
        <p className="num mt-0.5 text-[11px] text-ink-mute">{c.verification.ai_analysed} AI analysed{c.verification.fallback_analysed ? ` (${c.verification.fallback_analysed} demo fallback, not real AI)` : ''}</p>
      </Row>
      <Row label="Conflicting evidence">
        <p className="num text-xs text-ink-soft">{c.conflicts.count === 0 ? 'None' : `${c.conflicts.count} conflict${c.conflicts.count > 1 ? 's' : ''} on segment${c.conflicts.segment_indices.length > 1 ? 's' : ''} ${c.conflicts.segment_indices.map((i) => i + 1).join(', ')}`}</p>
      </Row>
      <Row label="Unobserved stretches" def="Segments with no fresh ground observation or hazard report. These stay Unknown, never assumed safe.">
        <div className="flex items-center gap-3"><Meter f={c.unobserved.fraction} color="#6b7d86" /><span className="num w-10 text-right text-xs font-bold">{pct(c.unobserved.fraction)}</span></div>
        <p className="num mt-1 text-[11px] text-ink-mute">{fmtDist(c.unobserved.length_m)} across {c.unobserved.segment_indices.length} segment{c.unobserved.segment_indices.length === 1 ? '' : 's'}</p>
      </Row>
    </div>
  )
}
