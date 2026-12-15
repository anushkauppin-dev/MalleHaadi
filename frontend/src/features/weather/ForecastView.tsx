import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { flyTo } from '../../map/camera'
import { rainColor } from '../../map/registry'
import { mapActions, useMap } from '../../map/store'
import { ago, hourSpan, hm } from '../../services/time'
import KindBadge from '../../workspace/KindBadge'
import { Facts, Metric } from '../../workspace/details/parts'
import { hourMax } from '../../workspace/Timeline'
import { TimeBars } from '../shared/charts'
import { num } from '../shared/hooks'
import { Banner } from '../shared/ui'
import type { Collection, WPoint } from './types'
import { hourLabel, ptKey, wmo } from './utils'

const total = (p: WPoint) => { const k = p.hourly.filter((h) => h.precipitation != null); return k.length ? k.reduce((a, h) => a + h.precipitation!, 0) : null }

/** The grid on the map: city-wide maximum per hour, driven by the same timeline. */
function CityHours() {
  const [rain, err, hour, seg] = useMap((s) => [s.rainfall, s.rainError, s.time.hour, s.time.segment] as const)
  if (!rain || !rain.hours.length) return <Banner tone="warn" icon={<AlertTriangle size={16} />}><b>No rain grid.</b> {err ?? 'The weather provider is not answering.'} Missing data is not the same as no rain.</Banner>
  const cells = rain.cells.features
  const h = seg === 'forecast' ? Math.min(hour, rain.hours.length - 1) : 0
  const v = hourMax(cells, h)
  const wet = cells.filter((c) => (c.properties.mm[h] ?? 0) > 0).length, known = cells.filter((c) => c.properties.mm[h] != null).length
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-[15px] font-bold">Across the city</h2><KindBadge kind="forecast" /></div>
      <p className="tnum mt-0.5 text-[12.5px] text-ink-soft">{hourSpan(rain.hours[h])}</p>
      <div className="mt-2.5 grid grid-cols-2 gap-2"><Metric label="Wettest cell" value={v == null ? 'No data' : `${v} mm`} muted={v == null} color={rainColor(v)} /><Metric label="Cells with rain" value={known ? `${wet} of ${known}` : 'No data'} muted={!known} sub={known < cells.length ? `${cells.length - known} cells have no data` : undefined} /></div>
      <div className="mt-3"><TimeBars labels={rain.hours.map(hm)} values={rain.hours.map((_, i) => hourMax(cells, i))} colorFor={rainColor} nullLabel="no data" height={150} /></div>
      <p className="text-[12px] leading-relaxed text-ink-mute">Highest value of any cell, hour by hour. Move the timeline to see each hour on the map, or tap a cell for its own forecast.</p>
    </section>
  )
}

export default function ForecastView({ data }: { data: Collection }) {
  const [sel, setSel] = useState<string | null>(null)
  const pts = [...data.points].sort((a, b) => (total(b) ?? -1) - (total(a) ?? -1))
  const st = data.api_status
  const shared = data.grid_groups.filter((g) => g.point_ids.length > 1)
  return (
    <div className="space-y-4 p-4">
      {!data.is_live && <Banner tone="warn" icon={<AlertTriangle size={16} />}><b>Fallback data, not live.</b> The weather provider could not be reached, so the place values below are not a current forecast.{st.error ? ` (${st.error})` : ''}</Banner>}
      <CityHours />
      <section className="card overflow-hidden">
        <div className="px-4 pb-2 pt-4"><h2 className="font-display text-[15px] font-bold">By place</h2><p className="text-[12.5px] text-ink-soft">Model estimate now, and the next 24 hours. Wettest first.</p></div>
        <ul className="divide-y divide-line/70">{pts.map((p) => {
          const open = sel === p.id, t = total(p)
          return (
            <li key={p.id}>
              <button type="button" aria-expanded={open} onClick={() => { setSel(open ? null : p.id); if (!open) void flyTo([p.requested.lng, p.requested.lat], 11.8) }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50">
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold">{p.name}</span><span className="block truncate text-[12px] text-ink-soft">{wmo(p.current.weather_code, p.current.summary)}, {num(p.current.temperature_2m, 0, '°C')}</span></span>
                <span className="flex h-5 w-[86px] items-end gap-px" aria-hidden>{p.hourly.map((h) => <span key={h.time} className="flex-1 rounded-[1px]" style={{ height: h.precipitation == null ? 4 : 3 + Math.min(17, h.precipitation * 3), background: h.precipitation == null ? '#9fb0b7' : h.precipitation <= 0 ? '#d7e4e8' : rainColor(h.precipitation) }} />)}</span>
                <span className="tnum w-14 shrink-0 text-right text-[13px] font-bold">{t == null ? 'No data' : num(t, 1, ' mm')}</span>
              </button>
              {open && (
                <div className="animate-fade-in border-t border-line/70 bg-surface px-4 py-3">
                  <TimeBars labels={p.hourly.map((h) => hourLabel(h.time))} values={p.hourly.map((h) => h.precipitation)} line={p.hourly.map((h) => h.precipitation_probability)} colorFor={rainColor} nullLabel="no data" height={150} />
                  <Facts rows={[['Rain now', p.current.precipitation == null ? null : num(p.current.precipitation, 1, ' mm')], ['Wind', p.current.wind_speed_10m == null ? null : num(p.current.wind_speed_10m, 0, ' km/h')], ['Humidity', p.current.relative_humidity_2m == null ? null : num(p.current.relative_humidity_2m, 0, '%')], ['Asked for', ptKey(p.requested.lat, p.requested.lng)], ['Answered for', ptKey(p.returned.lat, p.returned.lng)]]} />
                  <button type="button" className="link mt-2 text-[12.5px]" onClick={() => mapActions.setSegment('forecast')}>Show the hours on the map</button>
                </div>
              )}
            </li>)
        })}</ul>
      </section>
      <details className="card p-4 text-[12.5px] text-ink-soft"><summary className="cursor-pointer text-[13.5px] font-semibold text-ink">Where these numbers come from</summary>
        <div className="mt-3"><Facts rows={[['Source', 'Open-Meteo forecast model'], ['Collected', `${ago(data.collected_at)}${data.cache_hit ? ', from cache' : ''}`], ['Provider', st.ok ? 'Answering' : 'Failed'], ['HTTP status', st.http_status], ['Response time', st.latency_ms == null ? null : num(st.latency_ms, 0, ' ms')], ['Points', `${st.requested_points} asked, ${st.deduplicated_points} unique`]]} /></div>
        {shared.length > 0 && <><p className="mt-3 font-semibold text-ink">Places that share one weather cell</p><ul className="mt-1 list-disc space-y-0.5 pl-4">{shared.map((g) => <li key={g.grid_cell_key}>{g.point_names.join(', ')}</li>)}</ul></>}
        <p className="mt-3 leading-relaxed">The grid is several km wide. It cannot see rain on one street. Rain does not prove a path is flooded, and no rain does not prove it is dry.</p>
      </details>
    </div>
  )
}
