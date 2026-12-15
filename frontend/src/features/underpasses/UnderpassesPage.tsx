import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, Search, TrafficCone } from 'lucide-react'
import { onFeatureChange } from '../../map/data'
import { fitTo, flyTo } from '../../map/camera'
import { mapActions, mapStore, useMap } from '../../map/store'
import type { LonLat } from '../../map/types'
import Panel, { PanelBody, useSection } from '../../workspace/Panel'
import Swatch from '../../workspace/Swatch'
import { UP_STATUS } from '../../workspace/details/UnderpassDetails'
import { useGet } from '../shared/hooks'
import { Empty, ErrorState, Sk, inputCls } from '../shared/ui'
import { UP_TYPE, type Underpass, type UpList, type UpStatus } from '../shared/underpass'

const at = (u: Underpass): LonLat => [u.longitude, u.latitude]
const sel = `${inputCls} !w-auto min-w-0 flex-1 !px-2.5 !py-2 !text-[13px]`

export default function UnderpassesPage() {
  useSection('underpasses', 'Underpasses')
  const [qs] = useSearchParams()
  const [area, setArea] = useState(''), [status, setStatus] = useState(''), [q, setQ] = useState('')
  const list = useGet<UpList>('/underpasses')
  const [selection, total] = useMap((s) => [s.selection, s.geoStatus?.postgis.underpasses ?? null] as const)
  const all = list.data?.underpasses
  const { reload } = list
  useEffect(() => onFeatureChange((l) => { if (l === 'reports' || l === 'underpasses' || l === 'all') reload() }), [reload])
  const areas = useMemo(() => [...new Set((all ?? []).flatMap((u) => u.area ?? []))].sort(), [all])
  const shown = useMemo(() => { const s = q.trim().toLowerCase(); return (all ?? []).filter((u) => (!area || u.area === area) && (!status || u.current_status === status) && (!s || `${u.name} ${u.area ?? ''}`.toLowerCase().includes(s))) }, [all, area, status, q])
  const key = shown.map((u) => u.id).join()
  useEffect(() => {
    if (!all) return
    mapStore.set((s) => ({ only: { ...s.only, underpasses: shown.map((u) => u.id) } }))
    if (shown.length && !mapStore.get().selection) void fitTo(shown.map(at), { maxZoom: 14 })
  }, [key, !!all]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = (u: Underpass) => { mapActions.select({ kind: 'underpass', id: u.id, at: at(u) }); void flyTo(at(u), 15.6) }
  const linked = qs.get('id')
  useEffect(() => { if (!linked) return; const u = all?.find((x) => x.id === linked); if (u) open(u); else if (all) mapActions.select({ kind: 'underpass', id: linked }) }, [linked, !!all]) // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = !!(area || status || q)

  return (
    <Panel label="Underpasses" peek={<p className="text-sm font-semibold">{shown.length} underpasses with a flood record</p>}>
      <PanelBody title="Underpasses" intro="Underpasses that have flooded before, and what people report there now." header={
        <div className="mt-3 space-y-2" role="search">
          <div className="relative"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden /><input aria-label="Search underpasses" className={`${inputCls} !py-2 !pl-9 !text-[13.5px]`} placeholder="Search these underpasses" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="flex gap-2">
            <select aria-label="Area" className={sel} value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select aria-label="Current status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any condition now</option>{(Object.keys(UP_STATUS) as UpStatus[]).map((k) => <option key={k} value={k}>{UP_STATUS[k].label}</option>)}</select>
          </div>
          <p className="flex justify-between text-[12px] text-ink-mute" aria-live="polite"><span>{all ? `${shown.length} of ${all.length} documented` : 'Loading underpasses'}</span>{filtered && <button type="button" className="link" onClick={() => { setArea(''); setStatus(''); setQ('') }}>Clear filters</button>}</p>
        </div>}>
        {list.loading && !all ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Sk key={i} className="h-20" />)}</div>
          : list.error && !all ? <div className="p-4"><ErrorState message={list.error} onRetry={list.reload} /></div>
          : shown.length === 0 ? <div className="p-4"><Empty icon={<TrafficCone size={22} />} title="No underpasses match" hint="Clear the filters to see all of them." /></div> : (
            <ul className="divide-y divide-line/70 bg-white">{shown.map((u) => { const st = UP_STATUS[u.current_status] ?? UP_STATUS.unknown; return (
              <li key={u.id}><button type="button" aria-current={selection?.id === u.id} onClick={() => open(u)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-50">
                <Swatch color="#0a4456" shape="arch" />
                <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold leading-snug">{u.name}</span><span className="block truncate text-[12px] text-ink-soft">{UP_TYPE[u.type] ?? 'Underpass'}{u.area ? `, ${u.area}` : ''}</span><span className="mt-1 flex items-center gap-1.5 text-[12px] font-medium" style={{ color: st.color }}><span className="h-2 w-2 rounded-full" style={{ background: st.color }} aria-hidden />{st.label}</span></span>
                <ChevronRight size={15} className="shrink-0 text-ink-mute" aria-hidden />
              </button></li>) })}</ul>
          )}
        <div className="m-4 flex items-start gap-3 rounded-[16px] border border-line bg-white p-3.5 text-[12.5px] leading-relaxed text-ink-soft"><span className="mt-0.5"><Swatch color="#5d7d88" shape="archOutline" /></span><p><b className="text-ink">{total != null && all ? `${total - all.length} more underpasses` : 'More underpasses'} are on the map,</b> found in OpenStreetMap. We have no flood records for them, so their history is unknown. Zoom in and tap one to see it.</p></div>
        <p className="px-4 pb-5 text-[12px] leading-relaxed text-ink-mute">{list.data?.disclaimer}</p>
      </PanelBody>
    </Panel>
  )
}
