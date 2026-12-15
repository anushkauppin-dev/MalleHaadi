import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Inbox } from 'lucide-react'
import { useReportsFeed } from '../../components/SocketContext'
import { fitTo, flyTo } from '../../map/camera'
import { mapActions, mapStore, useMap } from '../../map/store'
import { toast } from '../../workspace/toasts'
import { imageUrl } from '../shared/api'
import { HBars } from '../shared/charts'
import { relTime, useGet, useNow } from '../shared/hooks'
import { Empty, ErrorState, Sk, inputCls } from '../shared/ui'
import { CATEGORIES, DemoBadge, STATUS_META, StatusBadge, catLabel } from './meta'
import type { Report, ReportList, Stats } from './types'

const sel = `${inputCls} !w-auto min-w-0 flex-1 !px-2 !py-2 !text-[12.5px]`
const open = (r: Report) => { mapActions.select({ kind: 'report', id: r.id, at: [r.longitude, r.latitude] }); void flyTo([r.longitude, r.latitude], 15) }

/** Live list of community reports. The map shows the same filtered set; details and votes open from either. */
export default function Dashboard({ highlightId }: { highlightId: string | null }) {
  const [category, setCategory] = useState(''), [status, setStatus] = useState(''), [area, setArea] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const now = useNow()
  const feed = useReportsFeed()
  const list = useGet<ReportList>('/reports', { category, status, area, limit: 100 })
  const stats = useGet<Stats>('/reports/stats')
  const selection = useMap((s) => s.selection)
  const { reload: r1 } = list, { reload: r2 } = stats
  const reload = useCallback(() => { r1(); r2() }, [r1, r2])
  useEffect(() => feed.subscribe((e) => {
    if (e.event === 'state.reset') { reload(); toast('Demo data was reset. The list is up to date.'); return }
    if (!e.event.startsWith('report.')) return
    const r = e.data?.report as Report | undefined
    if (e.event === 'report.created' && r) { setFresh(r.id); toast(`New report${r.area ? ` near ${r.area}` : ''}: ${catLabel(r.category)}.`, 'neutral', { label: 'Show', run: () => open(r) }) }
    reload()
  }, reload), [feed, reload])

  const items = useMemo(() => list.data?.reports ?? [], [list.data])
  const key = items.map((r) => r.id).join()
  const filtered = !!(category || status || area)
  useEffect(() => {
    if (!list.data) return
    mapStore.set((s) => ({ only: { ...s.only, reports: filtered ? items.map((r) => r.id) : null } }))
    if (items.length && !mapStore.get().selection && !highlightId) void fitTo(items.map((r) => [r.longitude, r.latitude]), { maxZoom: 14 })
  }, [key, filtered]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => mapStore.set((s) => ({ only: { ...s.only, reports: null } })), [])
  const linked = useRef(false)
  useEffect(() => { if (!highlightId || linked.current || !list.data) return; linked.current = true; const r = items.find((x) => x.id === highlightId); if (r) open(r); else mapActions.select({ kind: 'report', id: highlightId }) }, [highlightId, list.data, items])
  const st = stats.data
  return (
    <>
      <div className="space-y-2 bg-white px-4 pb-3 pt-3.5">
        {st ? <p className="tnum text-[13px] text-ink-soft"><b className="text-ink">{st.total} reports</b>, {st.last_24h} in the last 24 hours, {st.with_images} with a photo.</p> : stats.error ? <p className="text-[12.5px] text-uncertain-strong">Totals are not available.</p> : <Sk className="h-5 w-56" />}
        <div className="flex gap-1.5">
          <select aria-label="Category" className={sel} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All types</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          <select aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{Object.entries(STATUS_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select>
          <select aria-label="Area" className={sel} value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{Object.keys(st?.by_area ?? {}).sort().map((a) => <option key={a}>{a}</option>)}</select>
        </div>
        <p className="flex justify-between text-[12px] text-ink-mute" aria-live="polite"><span>{items.length} shown</span>{filtered && <button type="button" className="link" onClick={() => { setCategory(''); setStatus(''); setArea('') }}>Clear filters</button>}</p>
      </div>
      {list.error && !list.data ? <div className="p-4"><ErrorState message={list.error} onRetry={list.reload} /></div>
        : !list.data ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Sk key={i} className="h-20" />)}</div>
        : !items.length ? <div className="p-4"><Empty icon={<Inbox size={22} />} title={filtered ? 'No reports match' : 'No reports yet'} hint={filtered ? 'Clear the filters to see everything.' : 'Reports show up here as soon as someone files one.'} /></div> : (
          <ul className="divide-y divide-line/70 border-t border-line bg-white">{items.map((r) => {
            const img = imageUrl(r.image_url)
            return (
              <li key={r.id}><button type="button" onClick={() => open(r)} aria-current={selection?.id === r.id} className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-brand-50 ${fresh === r.id ? 'rr-feat-new' : ''}`}>
                <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-[13.5px] font-semibold">{r.observation === 'passable' ? 'Path is passable' : catLabel(r.category)}</span><StatusBadge status={r.status} fallback={r.analysis?.is_fallback} /></span>
                  <span className="mt-0.5 block text-[12px] text-ink-soft">{r.area ?? 'Area unknown'}, {relTime(r.created_at, now)}{r.observation === 'passable' ? '' : `, ${r.severity} severity`}</span>
                  {r.description && <span className="mt-1 line-clamp-2 block text-[12.5px] text-ink-soft">{r.description}</span>}
                  {(r.source === 'seed_demo' || r.duplicate_of) && <span className="mt-1.5 flex gap-1">{r.source === 'seed_demo' && <DemoBadge />}{r.duplicate_of && <span className="pill pill-uncertain !text-[11px]">Duplicate photo</span>}</span>}</span>
                {img && <img src={img} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" />}
              </button></li>)
          })}</ul>
        )}
      {st && st.total > 0 && <details className="m-4 rounded-[16px] border border-line bg-white p-4 text-[13px]"><summary className="cursor-pointer font-semibold">Totals by type and status</summary><div className="mt-3 space-y-4"><HBars color="#d6457a" data={Object.entries(st.by_category).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: catLabel(k), value: v }))} /><HBars data={Object.entries(st.by_status).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: STATUS_META[k as keyof typeof STATUS_META]?.label ?? k, value: v, color: STATUS_META[k as keyof typeof STATUS_META]?.color }))} /></div></details>}
      <p className="px-4 pb-5 pt-3 text-[12px] leading-relaxed text-ink-mute">Reports come from the community and are unverified until others agree. A photo does not prove where it was taken, and no report can declare a path safe.</p>
    </>
  )
}
