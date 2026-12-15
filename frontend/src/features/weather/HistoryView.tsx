import { useState } from 'react'
import { History as HistoryIcon } from 'lucide-react'
import type { History, WLocation } from './types'
import { useGet, num } from '../shared/hooks'
import { Banner, Empty, ErrorState, Panel, Pill, Sk, inputCls } from '../shared/ui'
import { TimeBars } from '../shared/charts'
import { ptKey } from './utils'

export default function HistoryView({ locations }: { locations: WLocation[] }) {
  const [locId, setLocId] = useState(locations.find((l) => l.is_default_origin)?.id ?? locations[0]?.id ?? '')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const loc = locations.find((l) => l.id === locId)
  const bad = !!start && !!end && start > end
  const { data, error, loading, reload } = useGet<History>(loc && !bad ? '/weather/history' : null, { lat: loc?.latitude, lng: loc?.longitude, start_date: start, end_date: end })
  const days = data?.daily_totals ?? []
  const total = days.reduce((s, d) => s + (d.precipitation_sum_mm ?? 0), 0)
  const wetDays = days.filter((d) => (d.precipitation_sum_mm ?? 0) >= 2.5).length

  return (
    <div className="space-y-4">
      <Banner tone="violet" icon={<HistoryIcon size={16} />}>
        <b>Historical reanalysis. Not live, not flood evidence.</b> This is archived model data for past days. It says how much rain a model estimates fell, not whether any street flooded and not what the weather is now.
      </Banner>
      <Panel title="Choose location and period" subtitle="Leave dates empty for the default recent week.">
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 text-xs text-ink-soft">Location
            <select className={inputCls + ' mt-1 !px-2.5 !py-2 !text-[13px]'} value={locId} onChange={(e) => setLocId(e.target.value)}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="text-xs text-ink-soft">From
            <input type="date" className={inputCls + ' mt-1 !px-2.5 !py-2 !text-[13px]'} value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="text-xs text-ink-soft">To
            <input type="date" className={inputCls + ' mt-1 !px-2.5 !py-2 !text-[13px]'} value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        {bad && <p role="alert" className="mt-2 text-xs text-blocked-strong">The start date must be before the end date.</p>}
      </Panel>

      <Panel right={<Pill color="#7a5bd1">Historical</Pill>} title={`Daily rainfall totals${loc ? ', ' + loc.name : ''}`} subtitle="Historical reanalysis (Open-Meteo archive). Bars are the model-estimated total per day.">
        {loading && !data ? <Sk className="h-48" /> : error ? <ErrorState message={error} onRetry={reload} /> : data && days.length ? (
          <>
            <TimeBars labels={days.map((d) => d.date.slice(5))} values={days.map((d) => d.precipitation_sum_mm)} unit="mm/day" color="#a78bfa" nullLabel="not available" />
            <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Period total</dt><dd className="tabular-nums text-ink">{num(total, 1, ' mm')}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Days with 2.5+ mm</dt><dd className="tabular-nums text-ink">{wetDays} of {days.length}</dd></div>
              <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Grid point used</dt><dd className="font-mono text-xs text-ink">{ptKey(data.returned.lat, data.returned.lng)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-ink-mute">Source: {data.source} ({data.kind}). API {data.api_status.ok ? 'OK' : 'failed'}, HTTP {data.api_status.http_status ?? 'unknown'}, {num(data.api_status.latency_ms, 0, ' ms')}. Archive data lags real time by several days.</p>
          </>
        ) : data ? <Empty title="No historical data for this period" hint="Try a different date range. The archive does not cover the most recent days." /> : null}
      </Panel>
    </div>
  )
}
