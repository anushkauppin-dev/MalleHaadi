import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { fitTo } from '../../map/camera'
import { loadRainfall } from '../../map/data'
import { mapStore } from '../../map/store'
import type { LonLat } from '../../map/types'
import Panel, { PanelBody, useSection } from '../../workspace/Panel'
import { getJson } from '../shared/api'
import { useGet } from '../shared/hooks'
import { ErrorState, Sk } from '../shared/ui'
import ForecastView from './ForecastView'
import HistoryView from './HistoryView'
import JourneyView from './JourneyView'
import type { Collection, WLocation } from './types'

type Tab = 'forecast' | 'history' | 'journey'
const TABS: { id: Tab; label: string }[] = [{ id: 'forecast', label: 'Forecast' }, { id: 'history', label: 'Past days' }, { id: 'journey', label: 'Your trip' }]
const CITY: LonLat[] = [[77.42, 12.82], [77.78, 13.16]]

export default function WeatherPage() {
  useSection('weather', 'Weather')
  const [tab, setTab] = useState<Tab>('forecast')
  const [forced, setForced] = useState<Collection | null>(null)
  const [busy, setBusy] = useState(false)
  const [refreshErr, setRefreshErr] = useState<string | null>(null)
  const col = useGet<Collection>('/weather/collection')
  const locs = useGet<{ locations: WLocation[] }>('/weather/locations')
  const data = forced ?? col.data
  useEffect(() => { void fitTo(CITY, { maxZoom: 11.5 }) }, [])
  useEffect(() => { if (tab !== 'journey') mapStore.set({ routes: null, pins: [] }) }, [tab])
  const refresh = async () => {
    setBusy(true); setRefreshErr(null)
    try { setForced(await getJson<Collection>('/weather/collection', { refresh: true })); await loadRainfall() } catch (e) { setRefreshErr(e instanceof Error ? e.message : 'The forecast could not be refreshed.') } finally { setBusy(false) }
  }
  return (
    <Panel label="Weather" peek={<p className="text-sm font-semibold">Rain forecast for Bengaluru</p>}>
      <PanelBody title="Weather" intro="A model forecast for rain over the city. It is not a measurement." header={
        <div className="mt-3 flex items-center gap-2">
          <div role="tablist" aria-label="Weather view" className="seg !flex flex-1">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="flex-1 !px-2 !py-1.5">{t.label}</button>)}</div>
          {tab === 'forecast' && <button type="button" onClick={() => void refresh()} disabled={busy} aria-label="Refresh forecast" title="Refresh forecast" className="btn !p-2.5"><RefreshCw size={15} className={busy ? 'animate-spin' : ''} /></button>}
        </div>}>
        {refreshErr && <div className="p-4 pb-0"><ErrorState title="Refresh failed" message={refreshErr} /></div>}
        {tab === 'forecast' && (data ? <ForecastView data={data} /> : col.error ? <div className="p-4"><ErrorState message={col.error} onRetry={col.reload} /></div> : <div className="space-y-3 p-4"><Sk className="h-64" /><Sk className="h-72" /></div>)}
        {tab === 'history' && <div className="p-4">{locs.data ? <HistoryView locations={locs.data.locations} /> : locs.error ? <ErrorState message={locs.error} onRetry={locs.reload} /> : <Sk className="h-64" />}</div>}
        {tab === 'journey' && <div className="p-4"><JourneyView /></div>}
      </PanelBody>
    </Panel>
  )
}
