import { useEffect } from 'react'
import { Pause, Play } from 'lucide-react'
import { RAIN_STEPS, rainColor } from '../map/registry'
import { layerVisible, mapActions, mapStore, useMap } from '../map/store'
import type { TimeSegment } from '../map/types'
import { prefersReducedMotion } from '../map/motion'
import { useTick } from '../hooks/useTick'
import { ago, dayTime, hm, hourSpan } from '../services/time'
import KindBadge from './KindBadge'
import Swatch from './Swatch'

const SEGS: { id: TimeSegment; label: string }[] = [{ id: 'past', label: 'Past' }, { id: 'now', label: 'Now' }, { id: 'forecast', label: 'Forecast' }, { id: 'simulation', label: 'Simulation' }]

/** Highest value across cells in one hour. null when no cell has a value: that is "no data", never 0. */
export function hourMax(cells: { properties: { mm: (number | null)[] } }[], h: number): number | null {
  let out: number | null = null
  for (const c of cells) { const v = c.properties.mm[h]; if (v != null) out = out == null ? v : Math.max(out, v) }
  return out
}

function Forecast() {
  const [rain, err, time] = useMap((s) => [s.rainfall, s.rainError, s.time] as const)
  const n = rain?.hours.length ?? 0
  const playing = time.playing
  useEffect(() => {
    if (!playing || n < 2) return
    const i = setInterval(() => { const { hour } = mapStore.get().time; mapActions.setTime({ hour: hour + 1 >= n ? 0 : hour + 1 }) }, prefersReducedMotion() ? 1800 : 850)
    return () => clearInterval(i)
  }, [playing, n])
  if (!rain || rain.data_mode === 'unavailable' || !n) return <p className="text-[12.5px] text-ink-soft"><b className="text-ink">No rain forecast available.</b> {err ?? 'The weather provider is not answering. Missing data is not the same as no rain.'}</p>
  const cells = rain.cells.features
  const h = Math.min(time.hour, n - 1)
  const max = hourMax(cells, h)
  const missing = cells.filter((c) => c.properties.mm[h] == null).length
  const peak = Math.max(1, ...rain.hours.map((_, i) => hourMax(cells, i) ?? 0))
  return (
    <div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => mapActions.setTime({ playing: !playing })} aria-label={playing ? 'Pause forecast' : 'Play forecast'} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rain-strong text-white transition hover:bg-rain">{playing ? <Pause size={17} /> : <Play size={17} className="translate-x-px" />}</button>
        <div className="min-w-0 flex-1">
          <div className="relative h-7" aria-hidden>
            <div className="absolute inset-0 flex items-end gap-[2px]">
              {rain.hours.map((t, i) => { const v = hourMax(cells, i); return <span key={t} className={`flex-1 rounded-t-[2px] ${i === h ? '' : 'opacity-70'}`} style={{ height: v == null ? 8 : 3 + (v / peak) * 22, background: v == null ? 'repeating-linear-gradient(135deg,#9fb0b7 0 2px,#eef2f3 2px 4px)' : v <= 0 ? '#cfdfe5' : rainColor(v), outline: i === h ? '2px solid #0a4456' : undefined, outlineOffset: 1 }} /> })}
            </div>
          </div>
          <input type="range" min={0} max={n - 1} step={1} value={h} onChange={(e) => mapActions.setTime({ hour: Number(e.target.value), playing: false })} aria-label="Forecast hour" aria-valuetext={hourSpan(rain.hours[h])} className="rr-range block w-full" />
          <div className="tnum flex justify-between text-[10.5px] text-ink-mute"><span>{hm(rain.hours[0])}</span><span>{hm(rain.hours[Math.floor(n / 2)])}</span><span>{dayTime(rain.hours[n - 1])}</span></div>
        </div>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-snug text-ink-soft" aria-live={playing ? 'off' : 'polite'}>
        <b className="text-ink">{hourSpan(rain.hours[h])}.</b> {max == null ? 'No data for this hour.' : max <= 0 ? 'The model expects no rain in any cell with data.' : `Up to ${max} mm in the wettest cell.`}{missing > 0 && max != null ? ` ${missing} of ${cells.length} cells have no data.` : ''}
        <span className="hidden sm:inline"> Fetched {ago(rain.fetched_at)}{rain.data_mode === 'partial' ? ', partly complete' : ''}.</span>
      </p>
    </div>
  )
}

function Past() {
  const [years, undated, year, n] = useMap((s) => [s.years, s.hasUndated, s.time.year, s.data.counts.incidents] as const)
  const opts: ('all' | 'undated' | number)[] = ['all', ...years, ...(undated ? ['undated' as const] : [])]
  return (
    <div>
      <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Filter past incidents by source year">
        {opts.map((y) => <button key={y} type="button" aria-pressed={year === y} onClick={() => mapActions.setTime({ year: y })} className={`tnum chip !px-2.5 !py-1 !text-[12px] ${year === y ? '!border-hist-strong !bg-hist-strong !text-white' : ''}`}>{y === 'all' ? 'All years' : y === 'undated' ? 'Undated' : y}</button>)}
      </div>
      <p className="mt-1 text-[12.5px] leading-snug text-ink-soft"><b className="text-ink">{year === 'all' ? `${n ?? 'Some'} recorded flood places around here.` : year === 'undated' ? 'Records without a date.' : `Places reported in ${year}.`}</b> <span className="hidden sm:inline">Year is when the source was published. </span>Not current conditions.</p>
    </div>
  )
}

function Now() {
  const now = useTick(30000)
  const [rain, err, showReports, reports, demo, dataErr] = useMap((s) => [s.rainfall, s.rainError, layerVisible(s, 'reports'), s.data.counts.reports, s.data.counts.demoReports, s.data.error] as const)
  // the grid's first hour is when it was fetched; if the provider keeps failing, 'this hour' moves on and may no longer be covered
  const hi = rain?.hours.length ? Math.max(0, Math.floor((now - Date.parse(rain.hours[0])) / 3600000)) : -1
  const v = rain && hi >= 0 && hi < rain.hours.length ? hourMax(rain.cells.features, hi) : null
  return (
    <p className="text-[12.5px] leading-snug text-ink-soft"><b className="tnum text-ink">{dayTime(new Date(now).toISOString())}.</b> {showReports ? (reports == null && dataErr ? 'Community reports failed to load, so their number is unknown.' : `${reports ?? 'No'} community reports around here${demo ? `, ${demo === reports ? 'all' : demo} of them demo data` : ''}.`) : 'Community reports are switched off.'}{' '}
      {rain && rain.hours.length ? `Rain forecast this hour: ${v == null ? 'no data' : v <= 0 ? 'none expected' : `up to ${v} mm`}.` : `No rain forecast: ${err ?? 'provider unavailable'}.`}</p>
  )
}

export default function Timeline() {
  const [seg, sim, rainOn] = useMap((s) => [s.time.segment, s.sim, layerVisible(s, 'rain')] as const)
  return (
    <section aria-label="Map time" className={`pointer-events-auto rounded-[20px] border bg-white/95 p-2.5 shadow-float backdrop-blur ${seg === 'simulation' ? 'border-uncertain' : 'border-white/70'}`}>
      <div className="flex items-center gap-2.5">
        <div role="tablist" aria-label="Time shown on the map" className="seg !flex flex-1 lg:!inline-flex lg:flex-none">
          {SEGS.map((x) => <button key={x.id} type="button" role="tab" aria-selected={seg === x.id} disabled={x.id === 'simulation' && !sim} title={x.id === 'simulation' && !sim ? 'Run a what-if simulation first' : undefined} onClick={() => mapActions.setSegment(x.id)} className="flex-1 !px-2.5 !py-1.5 disabled:cursor-not-allowed disabled:opacity-40 lg:flex-none lg:!px-3.5">{x.label}</button>)}
        </div>
        <span className="ml-auto hidden lg:inline">{seg === 'past' ? <KindBadge kind="historical" /> : seg === 'now' ? <KindBadge kind="observed" label={rainOn ? 'Observed + forecast' : 'Observed'} /> : seg === 'forecast' ? <KindBadge kind="forecast" /> : <KindBadge kind="simulated" />}</span>
      </div>
      <div className="px-1 pt-2">
        {seg === 'past' && <Past />}{seg === 'now' && <Now />}{seg === 'forecast' && <Forecast />}
        {seg === 'simulation' && sim && <p className="text-[12.5px] leading-snug text-ink-soft"><b className="text-uncertain-strong">Hypothetical conditions.</b> <span className="hidden sm:inline">Run </span><span className="hidden font-mono text-[11.5px] text-ink sm:inline">{sim.result.run_id}. </span>Nothing here is happening, and real data is unchanged.</p>}
        {rainOn && <ul className="mt-2 hidden flex-wrap gap-x-3 gap-y-1 border-t border-line/70 pt-2 lg:flex" aria-label="Rain legend, millimetres in one hour">{RAIN_STEPS.map((s) => <li key={s.label} className="flex items-center gap-1.5 text-[11px] text-ink-soft"><Swatch color={s.color} />{s.label}</li>)}<li className="flex items-center gap-1.5 text-[11px] text-ink-soft"><Swatch color="#9fb0b7" shape="hatch" />No data</li></ul>}
      </div>
    </section>
  )
}
