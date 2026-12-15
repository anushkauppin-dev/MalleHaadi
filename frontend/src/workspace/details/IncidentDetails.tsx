import { useEffect } from 'react'
import { geoApi } from '../../services/geoApi'
import { useAsync } from '../../hooks/useAsync'
import { sentence } from '../../services/time'
import { HAZARD_LABEL } from '../../services/format'
import KindBadge from '../KindBadge'
import { Ext, Facts, Failed, Loading, Sect } from './parts'

const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
export default function IncidentDetails({ id, onTitle }: { id: string; onTitle: (t: string) => void }) {
  const q = useAsync(id, (sig) => geoApi.incident(id, sig))
  const d = q.data
  useEffect(() => { if (d) onTitle(d.name) }, [d, onTitle])
  if (!d) return q.error ? <Failed what="This record is not available" error={q.error} onRetry={q.reload} /> : <Loading />
  const url = str(d.source_url)
  return (
    <>
      <div className="flex flex-wrap gap-1.5"><KindBadge kind="historical" /><span className="pill">{HAZARD_LABEL[d.category] ?? sentence(d.category)}</span>{d.is_illustrative === true && <span className="pill pill-uncertain">Illustrative</span>}</div>
      <p className="mt-3 rounded-[14px] bg-hist-soft px-3 py-2.5 text-[12.5px] font-medium text-hist-strong">{str(d.disclaimer) ?? 'A past event. It does not mean this place is flooded now.'}</p>
      <div className="mt-1">
        <Sect title="What was reported"><p className="text-ink">{str(d.description) ?? 'The source gives no description.'}</p></Sect>
        <Sect title="When and where"><Facts rows={[['Event period', d.event_period ?? 'Undated'], ['Area', d.area], ['Position', `${sentence(d.coordinate_quality)}`]]} /></Sect>
        <Sect title="Source"><Facts rows={[['Published by', d.source_org], ['Year', d.source_year ?? 'Undated'], ['Checked', sentence(d.verification_status)]]} />{str(d.confidence_note) && <p className="mt-2 text-[12.5px]">{str(d.confidence_note)}</p>}<p className="mt-1.5">{url ? <Ext href={url}>Read the source</Ext> : <span className="text-uncertain-strong">No public source link.</span>}</p></Sect>
      </div>
    </>
  )
}
