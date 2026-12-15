import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, History, Search } from 'lucide-react'
import { fitTo, flyTo } from '../../map/camera'
import { mapActions, mapStore, useMap } from '../../map/store'
import type { LonLat } from '../../map/types'
import { HAZARD_LABEL } from '../../services/format'
import { sentence } from '../../services/time'
import Panel, { PanelBody, useSection } from '../../workspace/Panel'
import { HBars } from '../shared/charts'
import { useGet } from '../shared/hooks'
import { Empty, ErrorState, Sk, inputCls } from '../shared/ui'
import type { HistList, HistLoc, HistSummary } from './types'

const at = (l: HistLoc): LonLat => [l.longitude, l.latitude]
const sel = `${inputCls} !w-auto min-w-0 flex-1 !px-2.5 !py-2 !text-[13px]`

export default function FloodPage() {
  useSection('flood', 'Flood history')
  const [area, setArea] = useState(''), [hazard, setHazard] = useState(''), [q, setQ] = useState('')
  const summary = useGet<HistSummary>('/historical-locations/summary')
  const list = useGet<HistList>('/historical-locations', { area, hazard_type: hazard })
  const [segment, year, selection] = useMap((s) => [s.time.segment, s.time.year, s.selection] as const)
  const past = segment === 'past'
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (list.data?.locations ?? [])
      .filter((l) => !past || year === 'all' || (year === 'undated' ? l.source_year == null : l.source_year === year))
      .filter((l) => !s || `${l.name} ${l.area ?? ''} ${l.description}`.toLowerCase().includes(s))
      .sort((a, b) => (b.source_year ?? 0) - (a.source_year ?? 0))
  }, [list.data, q, past, year])
  const key = shown.map((l) => l.id).join()
  useEffect(() => {
    if (!list.data) return
    mapStore.set((s) => ({ only: { ...s.only, incidents: shown.map((l) => l.id) } }))
    if (shown.length && !mapStore.get().selection) void fitTo(shown.map(at), { maxZoom: 14 })
  }, [key, !!list.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = !!(area || hazard || q) || (past && year !== 'all')
  const clear = () => { setArea(''); setHazard(''); setQ(''); mapActions.setTime({ year: 'all' }) }
  const sm = summary.data

  return (
    <Panel label="Flood history" peek={<p className="text-sm font-semibold">{shown.length} places flooded in the past</p>}>
      <PanelBody title="Flood history" intro="Places reported to have flooded in earlier years. This is not what is happening now." header={
        <div className="mt-3 space-y-2" role="search">
          <div className="relative"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden /><input aria-label="Search flood records" className={`${inputCls} !py-2 !pl-9 !text-[13.5px]`} placeholder="Search these records" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="flex gap-2">
            <select aria-label="Area" className={sel} value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{sm?.areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select aria-label="Type of flooding" className={sel} value={hazard} onChange={(e) => setHazard(e.target.value)}><option value="">All types</option>{sm?.hazard_types.map((a) => <option key={a} value={a}>{HAZARD_LABEL[a] ?? sentence(a)}</option>)}</select>
          </div>
          <p className="flex justify-between text-[12px] text-ink-mute" aria-live="polite"><span>{list.data ? `${shown.length} of ${sm?.total ?? list.data.total} records` : 'Loading records'}</span>{filtered && <button type="button" className="link" onClick={clear}>Clear filters</button>}</p>
        </div>}>
        {list.loading && !list.data ? <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Sk key={i} className="h-16" />)}</div>
          : list.error && !list.data ? <div className="p-4"><ErrorState message={list.error} onRetry={list.reload} /></div>
          : shown.length === 0 ? <div className="p-4"><Empty icon={<History size={22} />} title="No records match" hint="Clear the filters to see all of them." /></div> : (
            <ul className="divide-y divide-line/70 bg-white">{shown.map((l) => (
              <li key={l.id}><button type="button" aria-current={selection?.id === l.id} onClick={() => { mapActions.select({ kind: 'incident', id: l.id, at: at(l) }); void flyTo(at(l), 14.6) }} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-50">
                <span className="tnum w-11 shrink-0 rounded-lg bg-hist-soft py-1.5 text-center text-[12px] font-bold text-hist-strong">{l.source_year ?? 'n.d.'}</span>
                <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold leading-snug">{l.name}</span><span className="block truncate text-[12px] text-ink-soft">{HAZARD_LABEL[l.hazard_type] ?? sentence(l.hazard_type)}{l.area ? `, ${l.area}` : ''}{l.is_illustrative ? ' (illustrative)' : ''}</span></span>
                <ChevronRight size={15} className="shrink-0 text-ink-mute" aria-hidden />
              </button></li>))}</ul>
          )}
        {sm && <details className="m-4 rounded-[16px] border border-line bg-white p-4 text-[13px]"><summary className="cursor-pointer font-semibold">What these records cover</summary>
          <div className="mt-3 space-y-4"><div><p className="mb-1.5 font-semibold">By type</p><HBars color="#7a5bd1" data={Object.entries(sm.by_hazard_type).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: HAZARD_LABEL[k] ?? sentence(k), value: v }))} /></div><div><p className="mb-1.5 font-semibold">By area</p><HBars color="#7a5bd1" data={Object.entries(sm.by_area).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }))} /></div>
            <p className="text-[12px] text-ink-soft">{sm.with_source_url} of {sm.total} records link to a public source. {Object.entries(sm.by_coordinate_quality).map(([k, v]) => `${v}: ${sentence(k).toLowerCase()}`).join('. ')}.</p></div>
        </details>}
        <p className="px-4 pb-5 pt-1 text-[12px] leading-relaxed text-ink-mute">{sm?.disclaimer} <Link className="link" to="/underpasses">See underpasses with a flood record</Link></p>
      </PanelBody>
    </Panel>
  )
}
