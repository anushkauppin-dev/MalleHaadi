import type { ReactNode } from 'react'
import { AlertTriangle, ArrowRight, Check, Crosshair, Info, LocateFixed, Pause, Play, Route as RouteIcon, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { ageText, distParts, fmtDist, fmtDuration } from './geo'
import type { AheadItem } from './logic'
import type { NavAssessment, NavRoute, RerouteSuggestion, Step } from './types'
import { btnGhost, btnPrimary, btnSmall, cardCls, ErrorBox, ManeuverIcon, Spinner, StatusPill } from './ui'
import type { Permission, SimControls } from './hooks'
import type { Report } from '../../types'

export function Numeral({ value, unit, className = '' }: { value: string; unit: string; className?: string }) {
  return <span className={`font-display font-bold leading-none tabular-nums ${className}`}>{value}<span className="ml-1 text-[0.45em] font-semibold text-current opacity-70">{unit}</span></span>
}

export function ManeuverCard({ step, dist, road, hasSteps, note }: { step: Step | null; dist: number; road: string; hasSteps: boolean; note: string | null }) {
  if (!hasSteps) {
    return (
      <div className={`${cardCls} flex items-start gap-3 p-3.5`} role="status">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-unknown-soft text-unknown-strong"><Info size={18} aria-hidden /></span>
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-ink">Turn-by-turn not available for this route</p>
          <p className="mt-0.5 text-ink-soft">Reason: {note || 'the routing provider returned no step instructions'}. The map and your progress along the line still work.</p>
        </div>
      </div>
    )
  }
  const { value, unit } = distParts(dist)
  const arrive = step?.maneuver === 'arrive'
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-brand-900 p-3 text-white shadow-float sm:p-3.5" aria-live="polite">
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-white/12 ring-1 ring-white/15"><ManeuverIcon step={step} size={30} /></span>
      <div className="min-w-0 flex-1">
        <Numeral value={value} unit={unit} className="text-[28px]" />
        <p className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug">{step?.instruction ?? 'Continue'}</p>
        {!arrive && road && <p className="truncate text-xs text-white/70">Continue towards {road}</p>}
      </div>
    </div>
  )
}

export function StepList({ steps, nextIdx, onClose }: { steps: Step[]; nextIdx: number; onClose?: () => void }) {
  return (
    <ol className="divide-y divide-line">
      {steps.map((s, i) => {
        const done = i < nextIdx
        const next = i === nextIdx
        return (
          <li key={s.index} className={`flex items-start gap-3 py-2.5 ${done ? 'opacity-45' : ''} ${next ? 'rounded-lg bg-brand-50 px-2 -mx-2' : ''}`}>
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${next ? 'bg-brand-800 text-white' : 'bg-brand-100 text-brand-800'}`}>{i + 1}</span>
            <span className="min-w-0 flex-1 text-sm leading-snug text-ink">{s.instruction}</span>
            <span className="shrink-0 text-xs tabular-nums text-ink-mute">{fmtDist(s.distance_m)}</span>
          </li>
        )
      })}
      {onClose && <li className="pt-2"><button onClick={onClose} className="text-sm font-semibold text-brand-700 underline underline-offset-2">Hide steps</button></li>}
    </ol>
  )
}

export function AheadCard({ items }: { items: AheadItem[] }) {
  if (!items.length) return null
  const top = items[0]
  return (
    <div className={`rounded-2xl border p-3 text-sm shadow-card ${top.severe ? 'border-blocked/40 bg-blocked-soft text-blocked-strong' : 'border-uncertain/40 bg-uncertain-soft text-uncertain-strong'}`} role="status" aria-live="polite">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold">{top.title} <span className="font-medium opacity-80">in {fmtDist(top.distance_m)}</span></p>
          <p className="mt-0.5 leading-snug text-ink">{top.text}</p>
          {items.length > 1 && <p className="mt-1 text-xs font-medium">+{items.length - 1} more within 400 m</p>}
        </div>
      </div>
    </div>
  )
}

export interface HazardNote {
  at: number
  routeLabel: string
  prev: string | null
  now: string | null
  reason: string
  reportId: string | null
  report: Report | null
  suggestion: RerouteSuggestion | null
  affected: number[]
}
export function HazardUpdateCard({ note, onDismiss, onAccept, onKeep, onAlternatives }: {
  note: HazardNote; onDismiss: () => void; onAccept: () => void; onKeep: () => void; onAlternatives: () => void
}) {
  const s = note.suggestion
  return (
    <div className="rounded-2xl border border-uncertain/50 bg-white p-3.5 text-sm shadow-float" role="alert">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-uncertain px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white">NEW HAZARD UPDATE</span>
        <button onClick={onDismiss} aria-label="Dismiss hazard update" className="rounded-lg p-1 text-ink-mute hover:bg-brand-50 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"><X size={16} /></button>
      </div>
      <p className="mt-2 font-semibold text-ink">{note.routeLabel}{note.prev && note.now && note.prev !== note.now ? ' assessment changed' : ' was reassessed'}</p>
      {note.prev && note.now && note.prev !== note.now && (
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5"><StatusPill status={note.prev} short /><ArrowRight size={14} className="text-ink-mute" aria-hidden /><StatusPill status={note.now} short /></p>
      )}
      <p className="mt-2 leading-snug text-ink-soft">{note.reason}</p>
      {note.report && (
        <p className="mt-1.5 text-xs text-ink-mute">Report: {note.report.category.replace(/_/g, ' ')} · {ageText(note.report.created_at)} · {note.report.status.replace(/_/g, ' ').toLowerCase()}</p>
      )}
      {note.affected.length > 0 && <p className="mt-1 text-xs text-ink-mute">Affected section highlighted on the map.</p>}
      {s ? (
        <div className="mt-3 rounded-xl bg-brand-50 p-2.5">
          <p className="font-semibold text-ink">Alternative route available: +{fmtDist(s.extra_distance_m)} <span className="font-medium text-ink-soft">(+{fmtDuration(s.extra_duration_s)})</span></p>
          <p className="mt-0.5 text-xs text-ink-soft">{s.reason}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={onAccept} className={`${btnPrimary} ${btnSmall}`}><Check size={14} aria-hidden />Accept</button>
            <button onClick={onKeep} className={`${btnGhost} ${btnSmall}`}>Keep current</button>
          </div>
        </div>
      ) : (note.now === 'BLOCKED' || note.now === 'UNCERTAIN') && (
        <div className="mt-3"><button onClick={onAlternatives} className={`${btnGhost} ${btnSmall}`}><RouteIcon size={14} aria-hidden />Look for an alternative route</button></div>
      )}
      <p className="mt-2 text-[11px] text-ink-mute">Nothing changes unless you choose it.</p>
    </div>
  )
}

export function DeviationBanner({ offM, busy, onReroute, error }: { offM: number | null; busy: boolean; onReroute: () => void; error: string | null }) {
  const far = (offM ?? 0) > 1500
  return (
    <div className="rounded-2xl border border-blocked/40 bg-blocked-soft p-3 text-sm text-blocked-strong shadow-card" role="alert">
      <p className="flex items-center gap-2 font-semibold"><LocateFixed size={16} aria-hidden />{far ? 'You are far from this route' : 'You have deviated from your planned route'}</p>
      <p className="mt-0.5 text-ink">{far ? `Your position is about ${fmtDist(offM ?? 0)} from the route line. Routing covers Bengaluru only.` : `You are about ${fmtDist(offM ?? 0)} from the route.`}</p>
      <div className="mt-2 flex items-center gap-2">
        <button onClick={onReroute} disabled={busy} className={`${btnPrimary} ${btnSmall}`}>{busy ? <Spinner /> : <RouteIcon size={14} aria-hidden />}Reroute from here</button>
      </div>
      {error && <p className="mt-2 text-xs font-medium">{error}</p>}
    </div>
  )
}

export function AlternativePicker({ current, result, loading, error, fromLabel, onPick, onClose, onRetry }: {
  current: NavRoute; result: NavAssessment | null; loading: boolean; error: string | null; fromLabel: string
  onPick: (a: NavAssessment, routeId: string) => void; onClose: () => void; onRetry: () => void
}) {
  return (
    <div className={`${cardCls} p-3.5 shadow-float`} role="dialog" aria-label="Alternative routes">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-bold text-ink">Alternative routes</h3>
          <p className="text-xs text-ink-soft">Re-checked from {fromLabel}. Nothing changes until you pick one.</p>
        </div>
        <button onClick={onClose} aria-label="Close alternatives" className="rounded-lg p-1 text-ink-mute hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"><X size={16} /></button>
      </div>
      <div className="mt-3 space-y-2">
        {loading && <><div className="h-14 animate-pulse rounded-xl bg-brand-100/70 motion-reduce:animate-none" /><div className="h-14 animate-pulse rounded-xl bg-brand-100/70 motion-reduce:animate-none" /></>}
        {error && <ErrorBox title="Could not check alternatives" message={error} onRetry={onRetry} />}
        {result && result.routes.map((r) => (
          <button key={r.id} onClick={() => onPick(result, r.id)}
            className="flex w-full items-center gap-3 rounded-xl border border-line bg-white p-2.5 text-left transition-colors hover:border-brand-300 hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-bold text-ink">{r.label}</span><StatusPill status={r.status} short />{r.recommended && <span className="rounded-full bg-brand-800 px-2 py-0.5 text-[11px] font-semibold text-white">Recommended</span>}{r.source === 'demo-fallback' && <span className="rounded-full bg-unknown-soft px-2 py-0.5 text-[11px] font-semibold text-unknown-strong">Demo route</span>}</span>
              <span className="mt-0.5 block text-xs text-ink-soft">{fmtDist(r.distance_m)} · {fmtDuration(r.duration_s)}{r.id === current.id ? ' · similar to your current route' : ''}</span>
            </span>
            <span className="text-xs font-semibold text-brand-700 underline underline-offset-2">Use</span>
          </button>
        ))}
        {result && result.no_safe_recommendation && <p className="text-xs text-ink-soft">{result.recommendation_summary}</p>}
      </div>
      <button onClick={onClose} className={`${btnGhost} ${btnSmall} mt-3 w-full`}>Keep current route</button>
    </div>
  )
}

const MULTS = [1, 10, 30, 100]
export function SimBar({ sim, onNextTurn, canNextTurn }: { sim: SimControls; onNextTurn: () => void; canNextTurn: boolean }) {
  return (
    <div className="rounded-xl border border-uncertain/40 bg-uncertain-soft p-2.5">
      <p className="text-[11px] font-bold tracking-wide text-uncertain-strong">SIMULATED GPS, not your real location</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button onClick={() => sim.setPlaying(!sim.playing)} aria-label={sim.playing ? 'Pause demo walk' : 'Play demo walk'} className={`${btnGhost} ${btnSmall} !px-2.5`}>{sim.playing ? <Pause size={14} /> : <Play size={14} />}</button>
        <div className="flex items-center gap-1" role="group" aria-label="Demo walk speed">
          {MULTS.map((m) => (
            <button key={m} onClick={() => sim.setMult(m)} aria-pressed={sim.mult === m}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${sim.mult === m ? 'border-brand-800 bg-brand-800 text-white' : 'border-line bg-white text-ink hover:bg-brand-50'}`}>{m}×</button>
          ))}
        </div>
        <button onClick={onNextTurn} disabled={!canNextTurn} className={`${btnGhost} ${btnSmall}`}><SkipForward size={14} aria-hidden />Next turn</button>
        <button onClick={() => sim.setOffset(sim.offset ? 0 : 90)} className={`${btnGhost} ${btnSmall}`}>{sim.offset ? 'Rejoin route' : 'Step off route'}</button>
      </div>
    </div>
  )
}

export function StartCard({ route, a, permission, message, onGps, onSim, startName, endName }: {
  route: NavRoute; a: NavAssessment; permission: Permission; message: string | null; onGps: () => void; onSim: () => void; startName: string; endName: string
}) {
  const km = distParts(route.distance_m)
  const hasSteps = (route.steps?.length ?? 0) > 0
  const denied = permission === 'denied' || permission === 'unavailable'
  return (
    <div className={`${cardCls} p-4`}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-brand-600">Live navigation</p>
      <h1 className="mt-1 font-display text-xl font-bold leading-tight text-ink">{route.label}<span className="ml-2 align-middle"><StatusPill status={route.status} short /></span></h1>
      <p className="mt-1 truncate text-sm text-ink-soft" title={`${startName} to ${endName}`}>{startName} <ArrowRight size={12} className="inline" aria-hidden /> {endName}</p>
      <div className="mt-3 flex items-end gap-4">
        <Numeral value={km.value} unit={`${km.unit} walk`} className="text-[40px] text-ink" />
        <span className="pb-1 text-sm font-medium text-ink-soft">about {fmtDuration(route.duration_s)}</span>
      </div>
      <p className="mt-2 text-xs text-ink-soft">{hasSteps ? `${route.steps!.length} turn-by-turn steps from ${({ graphhopper: 'GraphHopper', osrm: 'OSRM', ors: 'OpenRouteService' } as Record<string, string>)[route.steps_source ?? ''] ?? 'the routing provider'}.` : 'Turn-by-turn steps are not available for this route; you will still see the map and your progress.'}{a.provider === 'demo-fallback' ? ' This route is a demo fallback, not a real walking path.' : ''}</p>
      {denied && (
        <div role="alert" className="mt-3 rounded-xl border border-uncertain/40 bg-uncertain-soft p-3 text-sm text-uncertain-strong">
          <p className="font-semibold">{permission === 'denied' ? 'Location is blocked for this site' : 'GPS is not available'}</p>
          <p className="mt-0.5 text-ink">{message} {permission === 'denied' ? 'Allow location in your browser settings and try again, or use the demo walk below.' : 'Use the demo walk to see how guidance works.'}</p>
        </div>
      )}
      {permission === 'acquiring' && <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft" role="status"><Spinner />{message ?? 'Waiting for a GPS fix…'}</p>}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button onClick={onGps} disabled={permission === 'acquiring'} className={`${btnPrimary} flex-1`}><Crosshair size={16} aria-hidden />{denied ? 'Try my location again' : 'Start with my location'}</button>
        <button onClick={onSim} className={`${btnGhost} flex-1`}><Play size={16} aria-hidden />Demo walk (simulated GPS)</button>
      </div>
      <p className="mt-3 text-[11px] leading-snug text-ink-mute">Navigation may pause when your browser is in the background or your phone is locked. Keep this screen open while walking.</p>
    </div>
  )
}

export function IconToggle({ on, onClick, labelOn, labelOff, children }: { on: boolean; onClick: () => void; labelOn: string; labelOff: string; children: ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-label={on ? labelOn : labelOff} title={on ? labelOn : labelOff}
      className={`grid h-9 w-9 place-items-center rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${on ? 'border-brand-800 bg-brand-800 text-white' : 'border-line bg-white text-ink hover:bg-brand-50'}`}>{children}</button>
  )
}
export const VoiceIcon = ({ on }: { on: boolean }) => (on ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />)
