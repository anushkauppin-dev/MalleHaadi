import { useState } from 'react'
import { ArrowRight, Ban, Check, ChevronLeft, ChevronRight, CircleAlert, Equal, RotateCcw, Route as RouteIcon } from 'lucide-react'
import { fmtDist, fmtDur } from '../../services/format'
import { dayTime } from '../../services/time'
import type { NavRoute, RiskExposure, SimDecision, SimResult } from '../../types/geo'
import { fitTo } from '../../map/camera'
import { mapActions } from '../../map/store'
import type { LonLat } from '../../map/types'
import KindBadge from '../../workspace/KindBadge'
import { HazardStrip } from '../explore/DriveResults'

const HEAD: Record<SimDecision, { title: string; cls: string; Icon: typeof Check }> = {
  rerouted: { title: 'The route changes', cls: 'border-brand-300 bg-brand-50 text-brand-700', Icon: RouteIcon },
  unchanged_higher_risk: { title: 'Same route, higher hazard', cls: 'border-uncertain/50 bg-uncertain-soft text-uncertain-strong', Icon: CircleAlert },
  unchanged: { title: 'Nothing changes for this trip', cls: 'border-line bg-white text-ink', Icon: Equal },
  no_feasible_route: { title: 'No way through', cls: 'border-blocked/40 bg-blocked-soft text-blocked-strong', Icon: Ban },
}
const haz = (x: RiskExposure | undefined) => (x?.max_hazard == null ? 'Unknown' : x.max_hazard.toFixed(2))
const signed = (v: number | null, f: (n: number) => string, zero: string) => (v == null ? 'Not available' : Math.abs(v) < 1 ? zero : `${v > 0 ? '+' : '−'}${f(Math.abs(v))}`)
const secs = (s: number) => (s < 90 ? `${Math.round(s)} s` : fmtDur(s))

function Compare({ r }: { r: SimResult }) {
  const a = r.baseline, b: NavRoute | null = r.after
  const closed = r.baseline_under_scenario.blocked
  const rows: [string, string, string, string][] = [
    ['Travel time', fmtDur(a.duration_s), b ? fmtDur(b.duration_s) : 'No route', b ? signed(r.delta.duration_s, secs, 'same') : ''],
    ['Distance', fmtDist(a.distance_m), b ? fmtDist(b.distance_m) : 'No route', b ? signed(r.delta.distance_m, fmtDist, 'same') : ''],
    ['Highest hazard', haz(a.risk_exposure), b ? haz(b.risk_exposure) : 'No route', ''],
    ['Hazardous stretch', a.risk_exposure.max_hazard == null ? 'Unknown' : fmtDist(a.risk_exposure.hazardous_m), b ? (b.risk_exposure.max_hazard == null ? 'Unknown' : fmtDist(b.risk_exposure.hazardous_m)) : 'No route', ''],
  ]
  return (
    <section className="card p-4">
      <table className="tnum w-full text-left text-[13px]">
        <caption className="sr-only">The trip in real conditions and in the simulation</caption>
        <thead><tr className="text-[11.5px] text-ink-mute"><th className="pb-1.5 font-medium" /><th className="pb-1.5 font-medium">Real</th><th className="pb-1.5 font-semibold text-uncertain-strong">Simulated</th><th className="pb-1.5 text-right font-medium">Change</th></tr></thead>
        <tbody>{rows.map(([k, x, y, d]) => <tr key={k} className="border-t border-line/70"><th scope="row" className="py-2 pr-2 font-medium text-ink-soft">{k}</th><td className="py-2 pr-2">{x}</td><td className="py-2 pr-2 font-bold">{y}</td><td className="py-2 text-right text-ink-soft">{d}</td></tr>)}</tbody>
      </table>
      {r.route_changed && <p className="mt-2 border-t border-line/70 pt-2.5 text-[12.5px] text-ink-soft">{closed ? 'Your usual route is closed in this scenario.' : `Staying on your usual route would mean a highest hazard of ${haz(r.baseline_under_scenario.risk_exposure)} over ${fmtDist(r.baseline_under_scenario.risk_exposure.hazardous_m)}.`}</p>}
      {b && <div className="mt-3"><p className="mb-1 text-[11.5px] text-ink-mute">Simulated hazard, start to end</p><HazardStrip route={b} /></div>}
      <p className="mt-2 text-[11.5px] text-ink-mute">Hazard is an index from 0 to 1, kept apart from travel time.</p>
    </section>
  )
}

function Trace({ r }: { r: SimResult }) {
  const [i, setI] = useState(0)
  const steps = r.explanation_events
  if (!steps.length) return null
  const s = steps[Math.min(i, steps.length - 1)]
  return (
    <section className="card p-4" aria-label="How the answer was reached">
      <div className="flex items-center justify-between"><h2 className="font-display text-[15px] font-bold">How we got here</h2><span className="tnum text-[12px] text-ink-mute">Step {i + 1} of {steps.length}</span></div>
      <div className="mt-2.5 flex gap-1" role="group" aria-label="Steps">{steps.map((x, n) => <button key={x.step} type="button" onClick={() => setI(n)} aria-label={`Step ${n + 1}: ${x.title}`} aria-current={n === i ? 'step' : undefined} className="group flex-1 py-1.5"><span className={`block h-1.5 rounded-full transition-colors ${n <= i ? 'bg-uncertain-strong' : 'bg-line group-hover:bg-brand-300'}`} /></button>)}</div>
      <div aria-live="polite" className="min-h-[72px]"><p className="mt-2 text-[13.5px] font-semibold">{s.title}</p><p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{s.detail}</p></div>
      <div className="mt-2 flex justify-between"><button type="button" className="btn !px-3 !py-1.5 !text-[12.5px]" disabled={i === 0} onClick={() => setI(i - 1)}><ChevronLeft size={14} aria-hidden />Back</button><button type="button" className="btn !px-3 !py-1.5 !text-[12.5px]" disabled={i === steps.length - 1} onClick={() => setI(i + 1)}>Next<ChevronRight size={14} aria-hidden /></button></div>
    </section>
  )
}

const EV = { applied: ['Applied', 'pill-clear'], no_effect: ['No effect', 'pill-unknown'], rejected: ['Not possible', 'pill-blocked'] } as const
export default function SimResultView({ r, stage, onStage, onReset, resetting, onEdit, onWhole }: { r: SimResult; stage: 'before' | 'after'; onStage: (s: 'before' | 'after') => void; onReset: () => void; resetting: boolean; onEdit: () => void; onWhole: () => void }) {
  const h = HEAD[r.decision] ?? HEAD.unchanged
  // closures first: they decide the route
  const edges = [...r.affected_edges.features].sort((a, b) => Number(b.properties.blocked) - Number(a.properties.blocked) || Number(b.properties.on_baseline) - Number(a.properties.on_baseline) || (b.properties.scenario_hazard ?? 0) - (a.properties.scenario_hazard ?? 0))
  const named = [...new Map(edges.filter((f) => f.properties.on_baseline || f.properties.on_simulated || f.properties.blocked).map((f) => [f.properties.name ?? f.properties.segment_id, f])).values()].slice(0, 6)
  return (
    <div className="space-y-3.5 p-4">
      <section role="status" className={`rounded-[18px] border p-4 ${h.cls}`}>
        <div className="flex items-center justify-between gap-2"><KindBadge kind="simulated" /><span className="font-mono text-[11px] text-ink-soft">{r.run_id}</span></div>
        <p className="font-display mt-2 flex items-center gap-2 text-[20px] font-extrabold leading-tight"><h.Icon size={20} className="shrink-0" aria-hidden />{h.title}</p>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink">{r.explanation.summary.replace(`${h.title}. `, '')}</p>
        {!r.route_changed && r.blocked_edge_ids.length > 0 && !r.baseline_under_scenario.blocked && r.decision !== 'unchanged' && <p className="mt-1.5 text-[13px] text-ink-soft">The closed road is not on this route.</p>}
        {r.route_changed && r.after && <button type="button" className="link mt-1.5 text-[12.5px]" onClick={onWhole}>Show the whole trip</button>}
      </section>
      <div className="flex items-center gap-2">
        <div className="seg !flex flex-1" role="tablist" aria-label="Compare on the map"><button type="button" role="tab" aria-selected={stage === 'before'} onClick={() => onStage('before')} className="flex-1 !py-1.5">Before</button><button type="button" role="tab" aria-selected={stage === 'after'} onClick={() => onStage('after')} className="flex-1 !py-1.5">After</button></div>
        <button type="button" className="btn !py-2" onClick={onEdit}>Edit scenario</button>
      </div>
      <Compare r={r} />
      <section className="card p-4">
        <h2 className="font-display text-[15px] font-bold">Events</h2>
        <ul className="mt-1.5 divide-y divide-line/70">{r.resolved_events.map((e) => <li key={e.index} className="py-2 text-[13px]"><div className="flex items-center justify-between gap-2"><b>{e.label}</b><span className={`pill ${EV[e.status][1]}`}>{EV[e.status][0]}</span></div><p className="mt-0.5 text-ink-soft">{e.detail}</p></li>)}</ul>
      </section>
      <section className="card p-4">
        <h2 className="font-display text-[15px] font-bold">Roads that changed</h2>
        <p className="tnum mt-0.5 text-[13px] text-ink-soft">{r.affected_summary.total.toLocaleString('en-IN')} road sections affected, {r.affected_summary.blocked} closed, {r.affected_summary.on_baseline} on your usual route.{r.affected_summary.returned < r.affected_summary.total ? ` The map shows ${r.affected_summary.returned.toLocaleString('en-IN')} of them.` : ''}</p>
        {named.length > 0 && <ul className="mt-1.5 divide-y divide-line/70">{named.map((f) => <li key={f.properties.segment_id}><button type="button" className="flex w-full items-center gap-2 py-2 text-left text-[13px] hover:text-brand-600" onClick={() => { onStage('after'); void fitTo(f.geometry.coordinates as LonLat[], { maxZoom: 16.5 }); mapActions.select({ kind: 'segment', id: f.properties.segment_id, name: f.properties.name, at: f.geometry.coordinates[0] as LonLat }) }}><span className="min-w-0 flex-1 truncate font-medium">{f.properties.name ?? 'Unnamed road'}</span><span className={`tnum shrink-0 ${f.properties.blocked ? 'font-semibold text-blocked-strong' : 'text-ink-soft'}`}>{f.properties.blocked ? 'Closed' : <span className="inline-flex items-center gap-1">{f.properties.baseline_hazard?.toFixed(2) ?? 'Unknown'}<ArrowRight size={11} aria-label="to" />{f.properties.scenario_hazard?.toFixed(2) ?? 'Unknown'}</span>}</span></button></li>)}</ul>}
      </section>
      {r.explanation.points.length > 0 && <section className="card p-4"><h2 className="font-display text-[15px] font-bold">Why</h2><ul className="mt-1.5 space-y-1.5 text-[13px] leading-relaxed text-ink-soft">{r.explanation.points.map((p, i) => <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-uncertain" aria-hidden />{p.text}</li>)}</ul></section>}
      <Trace r={r} />
      <details className="card p-4 text-[12.5px] text-ink-soft"><summary className="cursor-pointer text-[13.5px] font-semibold text-ink">Assumptions and data quality</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">{[...r.assumptions, ...r.data_quality_notes].map((a, i) => <li key={i}>{a}</li>)}</ul>
        <p className="mt-2 break-all font-mono text-[11px]">{r.engine_version} · {r.model_version} · {r.baseline_version} · {dayTime(r.created_at)}</p>
      </details>
      <div className="sticky bottom-0 -mx-4 -mb-4 border-t border-line bg-white px-4 py-3"><button type="button" className="btn btn-primary w-full" onClick={onReset} disabled={resetting}><RotateCcw size={15} className={resetting ? 'animate-spin' : ''} aria-hidden />Reset to real conditions</button></div>
    </div>
  )
}
