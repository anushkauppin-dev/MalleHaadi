import { useState } from 'react'
import { Car, Clock3, CloudRain, FlaskConical, Footprints, ShieldAlert, Star, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { mapActions } from '../../map/store'
import { HAZARD_BANDS, HAZARD_UNKNOWN, hazardColor } from '../../map/registry'
import { fitTo } from '../../map/camera'
import { fmtDist, fmtDur } from '../../services/format'
import { hourSpan, ago } from '../../services/time'
import type { NavEdge, NavResponse, NavRoute, RiskExposure } from '../../types/geo'
import type { LonLat } from '../../map/types'
import KindBadge from '../../workspace/KindBadge'
import Swatch from '../../workspace/Swatch'
import { hazardRuns, hazardText } from './overlay'

export const openEdge = (e: NavEdge) => { void fitTo(e.geometry.coordinates as LonLat[], { maxZoom: 16.6 }); mapActions.select({ kind: 'segment', id: e.segment_id, name: e.name, at: e.geometry.coordinates[0] as LonLat }) }
export const exposureText = (x: RiskExposure) => (x.max_hazard == null ? 'Hazard unknown' : x.hazardous_m > 0 ? `${fmtDist(x.hazardous_m)} hazardous` : 'No hazardous stretch found')

export function HazardStrip({ route, onPick = openEdge }: { route: NavRoute; onPick?: (e: NavEdge) => void }) {
  const runs = hazardRuns(route.edges)
  const total = runs.reduce((a, r) => a + r.m, 0) || 1
  return (
    <div className="flex h-4 gap-px overflow-hidden rounded-md" role="group" aria-label="Hazard along the route, start to end">
      {runs.map((r, i) => <button key={i} type="button" onClick={() => onPick(r.worst)} title={`${fmtDist(r.m)}, up to ${hazardText(r.worst.hazard)}`} aria-label={`${fmtDist(r.m)} with ${hazardText(r.worst.hazard)}. Open the road`} style={{ flexGrow: r.m / total, flexBasis: 0, background: r.band < 0 ? `repeating-linear-gradient(135deg, ${HAZARD_UNKNOWN} 0 3px, #cfd9dd 3px 6px)` : r.color }} className="min-w-[4px] hover:opacity-80" />)}
    </div>
  )
}
export const HazardLegend = () => <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label="Hazard index colours">{HAZARD_BANDS.map((b) => <li key={b.label} className="flex items-center gap-1.5 text-[11px] text-ink-soft"><Swatch color={b.color} shape="line" />{b.label}</li>)}<li className="flex items-center gap-1.5 text-[11px] text-ink-soft"><Swatch color={HAZARD_UNKNOWN} shape="dash" />Unknown</li></ul>

function Card({ r, best, fastest, foot, selected, onSelect }: { r: NavRoute; best: boolean; fastest: number; foot: boolean; selected: boolean; onSelect: () => void }) {
  const Icon = foot ? Footprints : Car
  const slower = r.duration_s - fastest
  return (
    <article className={`overflow-hidden rounded-[18px] border bg-white transition ${selected ? 'border-brand-600 ring-2 ring-brand-600/20' : 'border-line hover:border-brand-300'}`} aria-current={selected}>
      <button type="button" onClick={onSelect} className="block w-full px-4 pb-2.5 pt-3.5 text-left">
        <span className="flex items-center justify-between gap-2"><span className="font-display text-[15px] font-bold">{r.label}</span>{r.blocked ? <span className="pill pill-blocked">Closed ahead</span> : best && <span className="pill !bg-brand-700 !text-white"><Star size={10} fill="currentColor" aria-hidden />Recommended</span>}</span>
        <span className="mt-1 flex items-baseline gap-2.5"><Icon size={15} className="translate-y-0.5 text-ink-mute" aria-hidden /><b className="font-display tnum text-[22px] leading-none">{fmtDur(r.duration_s)}</b><span className="tnum text-[13px] text-ink-soft">{fmtDist(r.distance_m)}</span>{slower > 45 && <span className="tnum text-[12px] text-ink-mute">{fmtDur(slower)} slower</span>}</span>
        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className={`inline-flex items-center gap-1.5 font-semibold ${r.risk_exposure.hazardous_m > 0 ? 'text-uncertain-strong' : 'text-ink-soft'}`}><ShieldAlert size={13} aria-hidden />{exposureText(r.risk_exposure)}</span>
          {r.risk_exposure.unknown_m > 0 && r.risk_exposure.max_hazard != null && <span className="text-ink-mute">{fmtDist(r.risk_exposure.unknown_m)} unknown</span>}
        </span>
      </button>
      <div className="px-4 pb-3.5"><HazardStrip route={r} /></div>
    </article>
  )
}

function Outlook({ o, forecastId, known, onSelect }: { o: NonNullable<NavResponse['outlook']>; forecastId: string | null; known: Set<string>; onSelect: (id: string) => void }) {
  const pick = o.routes.find((r) => r.id === o.recommended_id)
  const hot = o.routes.flatMap((r) => r.edges).filter((e) => (e.hazard ?? 0) >= 0.15).sort((a, b) => b.hazard! - a.hazard!)
  const names = [...new Set(hot.map((e) => e.name ?? 'an unnamed road'))].slice(0, 3)
  return (
    <section className="card p-4" aria-label="If heavy rain comes">
      <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-1.5 font-display text-[15px] font-bold"><CloudRain size={15} className="text-brand-600" aria-hidden />If heavy rain comes</h2><KindBadge kind="historical" label="Rain history" /></div>
      <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{o.summary}</p>
      {pick && <p className="mt-2 text-[13px] font-semibold">{o.differs_from_forecast_route ? `In heavy rain, prefer ${pick.label}.` : `${pick.label} stays the best choice in heavy rain too.`}{names.length > 0 && <span className="font-normal text-ink-soft"> Watch {names.join(', ')}.</span>}</p>}
      {pick && o.differs_from_forecast_route && pick.id !== forecastId && known.has(pick.id) && <button type="button" className="btn mt-2 w-full" onClick={() => onSelect(pick.id)}>Show {pick.label} on the map</button>}
      {o.history && <p className="mt-2 text-[11.5px] text-ink-mute">{o.history.source}, {o.history.period[0].slice(0, 4)} to {o.history.period[1].slice(0, 4)}.</p>}
    </section>
  )
}

/** Routes from the navigation engine. Time, hazard and what we do not know are always separate. */
export default function DriveResults({ data, selectedId, onSelect, loading }: { data: NavResponse; selectedId: string | null; onSelect: (id: string) => void; loading: boolean }) {
  const [all, setAll] = useState(false)
  const sel = data.routes.find((r) => r.id === selectedId) ?? data.routes[0]
  const fastest = Math.min(...data.routes.map((r) => r.duration_s))
  const worst = sel ? [...new Map(sel.edges.filter((e) => (e.hazard ?? 0) > 0).sort((a, b) => b.hazard! - a.hazard!).map((e) => [e.name ?? e.segment_id, e])).values()] : []
  const far = [['start', data.snapped.start.distance_m], ['destination', data.snapped.end.distance_m]].filter(([, d]) => Number(d) > 60)
  return (
    <div className={`space-y-4 p-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <section>
        <div className="mb-1 flex items-center justify-between gap-2"><h2 className="font-display text-[15px] font-bold">{data.recommended_id ? 'Our pick' : 'No route to recommend'}</h2><KindBadge kind={data.data_kind} label={data.data_kind === 'forecast' ? 'Uses forecast' : data.data_kind === 'historical' ? 'Uses rain history' : 'Map data only'} /></div>
        <p className="text-[13px] leading-relaxed text-ink-soft">{data.explanation.summary}</p>
      </section>
      <div className="space-y-2.5">{data.routes.map((r) => <Card key={r.id} r={r} best={r.id === data.recommended_id} fastest={fastest} foot={data.profile === 'foot'} selected={r.id === sel?.id} onSelect={() => onSelect(r.id)} />)}</div>
      <HazardLegend />
      <p className="-mt-2 text-[11.5px] text-ink-mute">The hazard index runs from 0 to 1. It is not a probability and not a delay.</p>

      {sel && (
        <section className="card p-4" aria-label={`Roads to check on ${sel.label}`}>
          <h2 className="font-display text-[15px] font-bold">Roads to check on {sel.label}</h2>
          {worst.length === 0 ? <p className="mt-1 text-[13px] text-ink-soft">{sel.risk_exposure.max_hazard == null ? 'The hazard index could not be computed for this route. Treat it as unknown, not as safe.' : 'No road here has a hazard index above 0 right now. That is not proof the roads are dry.'}</p> : (
            <ul className="mt-2 divide-y divide-line/70">{worst.slice(0, all ? 40 : 4).map((e) => <li key={e.edge_id + e.offset_m}><button type="button" onClick={() => openEdge(e)} className="flex w-full items-center gap-2.5 py-2 text-left text-[13px] hover:text-brand-600"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: hazardColor(e.hazard) }} aria-hidden /><span className="min-w-0 flex-1 truncate font-medium">{e.name ?? `Unnamed ${e.road_class.replace(/_/g, ' ')}`}</span><span className="tnum text-ink-soft">{e.hazard!.toFixed(2)}</span></button></li>)}</ul>
          )}
          {worst.length > 4 && <button type="button" className="link mt-1 text-[12.5px]" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${Math.min(36, worst.length - 4)} more`}</button>}
        </section>
      )}

      {data.outlook && <Outlook o={data.outlook} forecastId={data.recommended_id} known={new Set(data.routes.map((r) => r.id))} onSelect={onSelect} />}

      <section className="card p-4">
        <h2 className="font-display text-[15px] font-bold">Why</h2>
        <ul className="mt-1.5 space-y-1.5 text-[13px] leading-relaxed text-ink-soft">{data.explanation.points.map((p, i) => <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-300" aria-hidden />{p.text}</li>)}</ul>
        {far.map(([k, d]) => <p key={k} className="mt-2 flex items-start gap-1.5 text-[12.5px] text-uncertain-strong"><TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden />Your {k} is {fmtDist(Number(d))} from the nearest road we can use.</p>)}
        {data.data_quality_notes.length > 0 && <details className="mt-2.5 text-[12.5px] text-ink-soft"><summary className="link cursor-pointer">What this does not know</summary><ul className="mt-1.5 list-disc space-y-1 pl-4">{data.data_quality_notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
        <p className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-ink-mute"><Clock3 size={12} aria-hidden />{data.weather.valid_at ? `Forecast for ${hourSpan(data.weather.valid_at)}${data.weather.fetched_at ? `, fetched ${ago(data.weather.fetched_at)}` : ''}.` : 'No rain forecast was used.'}</p>
      </section>
      <Link to="/simulator" className="btn w-full"><FlaskConical size={15} className="text-uncertain-strong" aria-hidden />What if conditions change on this trip?</Link>
      {sel && sel.steps.length > 0 && <details className="card p-4 text-[13px]"><summary className="cursor-pointer font-semibold">Directions ({sel.steps.length} steps)</summary><ol className="mt-2 divide-y divide-line/70">{sel.steps.map((s, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span>{s.text}</span><span className="tnum shrink-0 text-ink-mute">{s.distance_m > 0 ? fmtDist(s.distance_m) : ''}</span></li>)}</ol></details>}
    </div>
  )
}
