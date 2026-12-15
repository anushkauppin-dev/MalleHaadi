import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Flag } from 'lucide-react'
import { api } from '../../services/api'
import { geoApi } from '../../services/geoApi'
import { useAsync } from '../../hooks/useAsync'
import { onFeatureChange } from '../../map/data'
import { showSelectedLines } from '../../map/selectedLine'
import { mapActions } from '../../map/store'
import { fmtDist } from '../../services/format'
import { ago, sentence, words } from '../../services/time'
import type { UnderpassRecord } from '../../types/geo'
import type { UnderpassStatus } from '../../types'
import KindBadge from '../KindBadge'
import { Ext, Facts, Failed, Loading, Sect } from './parts'

export const UP_STATUS: Record<UnderpassStatus, { label: string; pill: string; color: string }> = {
  unknown: { label: 'Current condition unknown', pill: 'pill-unknown', color: '#6b7d86' },
  possible_waterlogging: { label: 'Possible waterlogging reported', pill: 'pill-uncertain', color: '#b86f0c' },
  reported_obstructed: { label: 'Reported obstructed, not confirmed', pill: 'pill-blocked', color: '#d6452d' },
  verified_blocked: { label: 'Blocked, confirmed by others', pill: 'pill-blocked', color: '#a8301c' },
  recent_clear_observation: { label: 'Recently reported passable', pill: 'pill-clear', color: '#0a7556' },
}
const LINK = { exact: 'Matched to the exact road', inferred: 'Matched by name and distance, not certain', unresolved: 'Not matched to any mapped road' }

function Body({ u }: { u: UnderpassRecord }) {
  const st = UP_STATUS[u.current_status] ?? UP_STATUS.unknown
  const h = u.historical
  // walking notes live in the older registry endpoint and exist only for documented records
  const extra = useAsync(u.record_kind === 'documented' ? u.id : null, () => api.underpass(u.id))
  useEffect(() => showSelectedLines(u.edges.map((e) => e.geometry)), [u])
  return (
    <>
      <div className="flex flex-wrap gap-1.5"><span className={`pill ${st.pill}`}>{st.label}</span>{u.historically_vulnerable ? <KindBadge kind="historical" label="Flooding on record" /> : <span className="pill pill-unknown">Flood history unknown</span>}</div>
      <div className="mt-2">
        <Sect title="Right now" right={<KindBadge kind="observed" />}><p>{u.status_basis}</p>
          {u.nearby_reports.length > 0 && <ul className="mt-2 space-y-1.5">{u.nearby_reports.map((r) => <li key={r.id}><button type="button" onClick={() => mapActions.select({ kind: 'report', id: r.id })} className="w-full rounded-xl bg-field px-3 py-2 text-left hover:bg-brand-50"><b className="text-ink">{r.observation === 'passable' ? 'Reported passable' : sentence(r.category)}</b><span className="block text-[12px]">{ago(r.observed_at ?? r.created_at)}, {words(r.status).toLowerCase()}</span></button></li>)}</ul>}
          {extra.data?.weather_note && <p className="mt-2"><b className="text-rain-strong">Forecast:</b> {extra.data.weather_note}</p>}
        </Sect>
        <Sect title="Flood history" right={<KindBadge kind="historical" />}>
          {h ? (
            <><p className="text-ink">{h.description ?? 'No description in the source.'}</p><p className="mt-1.5 text-[12px]">{[h.period, h.source_name].filter(Boolean).join(', ')}{h.source_year ? ` (${h.source_year})` : ', undated'}</p>
              {h.confidence_note && <p className="mt-1 text-[12px]">{h.confidence_note}</p>}{h.source_url ? <p className="mt-1"><Ext href={h.source_url}>Read the source</Ext></p> : <p className="mt-1 text-[12px] text-uncertain-strong">No public source link.</p>}
              <p className="mt-2 text-[12px] font-medium text-hist-strong">This is history. It does not mean the underpass is flooded now.</p></>
          ) : <p>We have no flood records for this underpass. That means unknown, not “never floods”.</p>}
        </Sect>
        {extra.data && <Sect title="On foot"><p>{extra.data.pedestrian_use_documented === false ? 'Our sources do not document pedestrian use. Do not assume you can walk through.' : sentence(extra.data.pedestrian_accessibility) + '.'}</p>{extra.data.alternative_crossing && <p className="mt-1"><b className="text-ink">Alternative crossing:</b> {extra.data.alternative_crossing}</p>}</Sect>}
        <Sect title="Linked road" right={<span className={`pill !text-[11px] ${u.link_status === 'exact' ? 'pill-clear' : u.link_status === 'inferred' ? 'pill-uncertain' : 'pill-blocked'}`}>{sentence(u.link_status)}</span>}>
          <p>{LINK[u.link_status]}.{u.link_note ? ` ${u.link_note}` : ''}</p>
          {u.link_status === 'unresolved' && <p className="mt-1.5 font-medium text-uncertain-strong">Because the road is not known for certain, the simulator cannot close this underpass.</p>}
          {u.edges.length > 0 && <ul className="mt-2 space-y-1">{u.edges.slice(0, 6).map((e) => <li key={e.segment_id}><button type="button" className="link text-[12.5px]" onClick={() => mapActions.select({ kind: 'segment', id: e.segment_id, name: e.name })}>{e.name ?? `Unnamed ${words(e.road_class)}`}</button> <span className="text-[12px]">{fmtDist(e.length_m)}</span></li>)}</ul>}
        </Sect>
        <Sect title="Record"><Facts rows={[['Kind', u.record_kind === 'documented' ? 'Documented in published sources' : 'Found in OpenStreetMap'], ['Position', u.coordinate_quality ? sentence(u.coordinate_quality) : null]]} /></Sect>
      </div>
      <ReportHere id={u.id} u={u} />
    </>
  )
}
function ReportHere({ u }: { id: string; u: UnderpassRecord }) {
  const g = u.geometry?.coordinates
  return g ? <Link to={`/reports?lat=${g[1].toFixed(6)}&lng=${g[0].toFixed(6)}&category=underpass_obstruction`} className="btn mt-2 w-full"><Flag size={15} className="text-report" aria-hidden />Report conditions here</Link> : null
}
export default function UnderpassDetails({ id, onTitle }: { id: string; onTitle: (t: string) => void }) {
  const q = useAsync(id, (sig) => geoApi.underpass(id, sig))
  useEffect(() => { if (q.data) onTitle(q.data.name ?? 'Unnamed underpass') }, [q.data, onTitle])
  useEffect(() => onFeatureChange((l) => { if (l === 'reports' || l === 'underpasses') q.reload() }), [q.reload])
  if (q.data) return <Body u={q.data} />
  return q.error ? <Failed what="Underpass details are not available" error={q.error} onRetry={q.reload} /> : <Loading />
}
