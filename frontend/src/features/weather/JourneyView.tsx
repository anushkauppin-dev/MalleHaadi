import { useEffect, useMemo, useState } from 'react'
import { Route as RouteIcon, MapPin } from 'lucide-react'
import type { JourneyEval, JourneyRoute } from './types'
import { GROUP_COLORS, LEVEL_COLOR, LEVEL_LABEL, hhmm, ptKey, wmo } from './utils'
import { Banner, Empty, Panel, Pill } from '../shared/ui'
import { TimeBars } from '../shared/charts'
import { num } from '../shared/hooks'
import { fitTo } from '../../map/camera'
import { mapStore } from '../../map/store'
import type { EvaluatedRoute } from '../../types'
import { dayTime } from '../../services/time'
import { walkRoute } from '../explore/overlay'

function load(): JourneyEval | null {
  try {
    const raw = localStorage.getItem('rainroute.lastJourney')
    if (!raw) return null
    const j = JSON.parse(raw) as JourneyEval
    if (!j || !Array.isArray(j.routes)) return null
    return j
  } catch { return null }
}

export default function JourneyView() {
  const journey = useMemo(load, [])
  const withW = (journey?.routes ?? []).filter((r): r is JourneyRoute & { route_weather: NonNullable<JourneyRoute['route_weather']> } => !!r.route_weather && Array.isArray(r.route_weather.samples))
  const [rid, setRid] = useState(() => withW.find((r) => r.id === journey?.recommended_route_id)?.id ?? withW[0]?.id ?? '')
  // the stored journey is a full walking evaluation, so its route can be drawn under the rain grid
  useEffect(() => {
    const r = withW.find((x) => x.id === rid) as unknown as EvaluatedRoute | undefined
    if (!r?.coordinates?.length) return
    const o = walkRoute(r)
    mapStore.set({ routes: { key: `weather|${r.id}`, routes: [o], selectedId: o.id }, pins: [{ id: 'start', at: { lat: r.coordinates[0][0], lng: r.coordinates[0][1] }, kind: 'start', label: 'Start' }, { id: 'end', at: { lat: r.coordinates[r.coordinates.length - 1][0], lng: r.coordinates[r.coordinates.length - 1][1] }, kind: 'end', label: 'Destination' }] })
    void fitTo(o.line, { maxZoom: 14 })
  }, [rid]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!journey || withW.length === 0) {
    return <Empty icon={<RouteIcon size={22} />} title="No active journey" hint="Plan a journey on the Explore page. Its route weather appears here: expected rain at about 500 m intervals along each route." />
  }
  const route = withW.find((r) => r.id === rid) ?? withW[0]
  const w = route.route_weather
  const gIdx = new Map(w.grid_groups.map((g, i) => [g.grid_cell_key, i]))
  const col = (key: string) => GROUP_COLORS[(gIdx.get(key) ?? 0) % GROUP_COLORS.length]
  const s = w.samples
  const wet = s.find((x) => x.id === w.exposure.wettest_sample_id)

  return (
    <div className="space-y-5">
      <Banner tone="info" icon={<MapPin size={16} />}>
        Weather <b>exposure</b> along your route, not ground condition. Expected rain does not mark a route blocked or flooded. {w.note}
      </Banner>
      {!w.is_live && <Banner tone="warn">Fallback weather, not live.</Banner>}

      <Panel title={`${journey.start_name ?? 'Start'} to ${journey.end_name ?? 'destination'}`} subtitle={journey.evaluated_at ? `Checked ${dayTime(journey.evaluated_at)}` : undefined}
        right={withW.length > 1 ? (
          <div className="flex gap-1" role="tablist" aria-label="Route">
            {withW.map((r) => <button key={r.id} role="tab" aria-selected={r.id === route.id} onClick={() => setRid(r.id)} className={`rounded-lg px-2.5 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${r.id === route.id ? 'bg-brand-50 text-ink' : 'text-ink-soft hover:text-ink'}`}>{r.label}{r.recommended ? ' (recommended)' : ''}</button>)}
          </div>
        ) : null}>
        <dl className="mb-4 grid grid-cols-2 gap-4 text-sm ">
          <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Exposure</dt><dd><Pill color={LEVEL_COLOR[w.exposure.level]}>{LEVEL_LABEL[w.exposure.level]}</Pill></dd></div>
          <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Max rain</dt><dd className="tabular-nums text-ink">{num(w.exposure.max_precipitation_mm, 1, ' mm')}</dd></div>
          <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Max chance</dt><dd className="tabular-nums text-ink">{num(w.exposure.max_probability_pct, 0, '%')}</dd></div>
          <div><dt className="text-[10px] uppercase tracking-wider text-ink-mute">Wettest sample</dt><dd className="text-ink">{wet ? `${num(wet.distance_along_m / 1000, 1)} km along` : 'None'}</dd></div>
        </dl>
        <TimeBars labels={s.map((x) => num(x.distance_along_m / 1000, 1))} values={s.map((x) => x.expected.precipitation_mm)} line={s.map((x) => x.expected.precipitation_probability_pct)} colorFor={(_, i) => col(s[i].grid_cell_key)} nullLabel="no value" />
        <p className="mt-1 text-xs text-ink-mute">Horizontal axis: kilometres along the route. Bars are coloured by weather grid cell; adjacent bars of one colour share a single model value.</p>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-ink-soft">
          {w.grid_groups.map((g, i) => <span key={g.grid_cell_key} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: GROUP_COLORS[i % GROUP_COLORS.length] }} />Cell {i + 1}: {g.sample_ids.length} samples at {ptKey(g.returned.lat, g.returned.lng)}</span>)}
        </div>
        <p className="mt-3 text-xs text-ink-mute">{w.api_status.requested_points} points requested, {w.api_status.deduplicated_points} unique grid lookups. API {w.api_status.ok ? 'OK' : 'failed'}, HTTP {w.api_status.http_status ?? 'unknown'}.</p>
      </Panel>

      <Panel title="Samples: requested vs returned coordinates" subtitle="Where we asked, and where the weather model actually answered from.">
        <div className="max-h-[360px] overflow-auto rr-scroll">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 bg-white text-[10px] uppercase tracking-wider text-ink-mute"><tr><th className="py-2 pr-3 font-medium">Km</th><th className="pr-3 font-medium">ETA</th><th className="pr-3 font-medium">Requested</th><th className="pr-3 font-medium">Returned</th><th className="pr-3 font-medium">Rain</th><th className="pr-3 font-medium">Chance</th><th className="font-medium">Conditions</th></tr></thead>
            <tbody>
              {s.map((x) => (
                <tr key={x.id} className="border-t border-line" style={{ boxShadow: `inset 3px 0 0 ${col(x.grid_cell_key)}` }}>
                  <td className="py-1.5 pl-2 pr-3 tabular-nums text-ink">{num(x.distance_along_m / 1000, 2)}</td>
                  <td className="pr-3 tabular-nums text-ink-soft">{hhmm(x.eta)}</td>
                  <td className="pr-3 font-mono text-ink-soft">{ptKey(x.requested.lat, x.requested.lng)}</td>
                  <td className="pr-3 font-mono text-ink-soft">{ptKey(x.returned.lat, x.returned.lng)}</td>
                  <td className="pr-3 tabular-nums text-ink">{num(x.expected.precipitation_mm, 1, ' mm')}</td>
                  <td className="pr-3 tabular-nums text-ink">{num(x.expected.precipitation_probability_pct, 0, '%')}</td>
                  <td className="text-ink-soft">{wmo(x.expected.weather_code)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
