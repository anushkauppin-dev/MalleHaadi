import { useEffect, useState } from 'react'
import { Loader2, ThumbsDown, ThumbsUp } from 'lucide-react'
import { navApi } from '../../features/navigation/api'
import { api, imageSrc } from '../../services/api'
import { useAsync } from '../../hooks/useAsync'
import { onFeatureChange } from '../../map/data'
import { CATEGORY_LABEL } from '../../services/format'
import { ago, dayTime, sentence } from '../../services/time'
import { DemoBadge, FallbackBadge, ReportStatusBadge } from '../../components/Badges'
import Analysis from '../../features/reports/Analysis'
import KindBadge from '../KindBadge'
import { Facts, Failed, Loading, Sect } from './parts'

export default function ReportDetails({ id, onTitle }: { id: string; onTitle: (t: string) => void }) {
  const q = useAsync(id, () => navApi.report(id))
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const r = q.data
  useEffect(() => { if (r) onTitle(r.observation === 'passable' ? 'Reported passable' : CATEGORY_LABEL[r.category] ?? sentence(r.category)) }, [r, onTitle])
  useEffect(() => onFeatureChange((l) => { if (l === 'reports') q.reload() }), [q.reload])
  if (!r) return q.error ? <Failed what="This report is not available" error={`${q.error} It may have expired or been reset.`} onRetry={q.reload} /> : <Loading />
  const vote = async (a: 'verify' | 'dispute') => {
    setBusy(a); setMsg(null)
    try { await api.vote(id, a); setMsg({ ok: true, t: a === 'verify' ? 'Thanks. Your confirmation was recorded.' : 'Thanks. Your dispute was recorded.' }); q.reload() } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : 'Your vote could not be saved.' }) }
    setBusy(null)
  }
  const a = r.analysis
  return (
    <>
      <div className="flex flex-wrap gap-1.5">{r.source !== 'seed_demo' && <KindBadge kind="observed" />}<ReportStatusBadge status={r.status} />{r.source === 'seed_demo' && <DemoBadge />}{r.duplicate_of && <FallbackBadge label="Duplicate photo" />}</div>
      {r.image_url && <img src={imageSrc(r.image_url)} alt="Photo attached to the report" loading="lazy" className="mt-3 max-h-56 w-full rounded-[14px] object-cover" />}
      <p className="mt-3 text-[14px] leading-relaxed text-ink">{r.description || (r.observation === 'passable' ? 'Someone passed through here.' : 'No description was given.')}</p>
      <Sect title="Report"><Facts rows={[['Reported', `${ago(r.created_at)} (${dayTime(r.created_at)})`], ['Captured', r.captured_at ? `${dayTime(r.captured_at)}, by the reporter's clock` : undefined], ['Severity', r.observation === 'passable' ? 'Not applicable' : sentence(r.severity)], ['Area', r.area], ['Position from', `${({ gps: 'GPS', map: 'a tap on the map', search: 'search', seed: 'demo data' } as Record<string, string>)[r.location_source] ?? r.location_source}, not verified`], ['Others say', `${r.verify_count} confirm, ${r.dispute_count} dispute`]]} /></Sect>
      {a && <div className="pb-3.5"><Analysis a={a} /></div>}
      <Sect title="Are you nearby?"><p className="mb-2 text-[12.5px]">Two more people confirming than disputing makes it corroborated.</p>
        <div className="flex gap-2">
          <button type="button" className="btn flex-1" disabled={!!busy} onClick={() => void vote('verify')}>{busy === 'verify' ? <Loader2 size={15} className="animate-spin" /> : <ThumbsUp size={15} aria-hidden />}It is true</button>
          <button type="button" className="btn flex-1" disabled={!!busy} onClick={() => void vote('dispute')}>{busy === 'dispute' ? <Loader2 size={15} className="animate-spin" /> : <ThumbsDown size={15} aria-hidden />}Not any more</button>
        </div>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-[12.5px] font-medium ${msg.ok ? 'text-clear-strong' : 'text-blocked-strong'}`}>{msg.t}</p>}
      </Sect>
    </>
  )
}
