import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Crosshair, Radio, Route as RouteIcon, WifiOff, X } from 'lucide-react'
import { ApiError } from '../../services/api'
import { navApi } from './api'
import { buildPoly, clock, distParts, fmtDuration, type LL } from './geo'
import { useJourneySocket, useTracker, useVoice, type Mode } from './hooks'
import { round10, spokenInstruction, stepState, upcomingAhead } from './logic'
import { useNavMap, type UserPos } from './useNavMap'
import { useIsDesktop } from '../../hooks/useMedia'
import { mapStore, useMap } from '../../map/store'
import Panel, { PANEL_W, useSection } from '../../workspace/Panel'
import DetailHost from '../../workspace/details/DetailHost'
import { uiStore } from '../../workspace/ui'
import { AheadCard, AlternativePicker, DeviationBanner, HazardUpdateCard, IconToggle, ManeuverCard, Numeral, SimBar, StartCard, StepList, VoiceIcon, type HazardNote } from './NavPanels'
import type { AssessmentUpdate, NavAssessment } from './types'
import { btnGhost, btnPrimary, cardCls, ErrorBox, Skel, StatusPill } from './ui'

const ACTIVE_KEY = 'rainroute.activeRoute'
const LAST_KEY = 'rainroute.lastJourney'

function readStored(): { journey: string | null; route: string | null } {
  try {
    const a = JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? 'null') as { journey_id?: string; route_id?: string } | null
    if (a?.journey_id) return { journey: a.journey_id, route: a.route_id ?? null }
    const l = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as { journey_id?: string; recommended_route_id?: string | null } | null
    if (l?.journey_id) return { journey: l.journey_id, route: l.recommended_route_id ?? null }
  } catch { /* ignore */ }
  return { journey: null, route: null }
}

export default function NavigationPage() {
  useSection('navigate', 'Live navigation')
  const [sp, setSp] = useSearchParams()
  const nav = useNavigate()
  const stored = useMemo(readStored, [])
  const journeyParam = sp.get('journey') ?? stored.journey
  const routeParam = sp.get('route') ?? (sp.get('journey') ? null : stored.route)

  const [data, setData] = useState<NavAssessment | null>(null)
  const [loadErr, setLoadErr] = useState<{ msg: string; status: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [routeId, setRouteId] = useState<string | null>(routeParam)
  const [mode, setMode] = useState<Mode>('idle')
  const [follow, setFollow] = useState(true)
  const [recenterTick, setRecenterTick] = useState(0)
  const [stepsOpen, setStepsOpen] = useState(false)
  const [, setNow] = useState(0)

  const route = useMemo(() => data?.routes.find((r) => r.id === routeId) ?? data?.routes.find((r) => r.id === data.recommended_route_id) ?? data?.routes[0] ?? null, [data, routeId])
  const lastRoute = useRef(route); if (route) lastRoute.current = route
  const poly = useMemo(() => (route && route.coordinates.length > 1 ? buildPoly(route.coordinates) : null), [route?.id, route?.coordinates]) // eslint-disable-line react-hooks/exhaustive-deps
  const scale = poly && poly.total > 0 && route ? route.distance_m / poly.total : 1

  const { state: tr, sim } = useTracker(poly, route?.id ?? null, mode)
  const voice = useVoice()
  const navigating = mode !== 'idle' && !!tr.fix

  // ---------------------------------------------------------------- load
  const load = useCallback(() => {
    if (!journeyParam) { setLoading(false); return }
    setLoading(true); setLoadErr(null)
    navApi.assessment(journeyParam)
      .then((a) => { setData(a); setRouteId((cur) => cur ?? routeParam) })
      .catch((e: unknown) => setLoadErr({ msg: e instanceof Error ? e.message : 'Could not load the journey.', status: e instanceof ApiError ? e.status : 0 }))
      .finally(() => setLoading(false))
  }, [journeyParam, routeParam])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!route || !data) return
    try { localStorage.setItem(ACTIVE_KEY, JSON.stringify({ journey_id: data.journey_id, route_id: route.id })) } catch { /* ignore */ }
  }, [route?.id, data?.journey_id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const t = setInterval(() => setNow((n) => n + 1), 20000); return () => clearInterval(t) }, [])

  // ---------------------------------------------------------------- hazard updates (websocket)
  const [note, setNote] = useState<HazardNote | null>(null)
  const routeRef = useRef(route); routeRef.current = route
  const speakRef = useRef(voice.speak); speakRef.current = voice.speak
  const onUpdate = useCallback((u: AssessmentUpdate) => {
    if (u.reason === 'state.reset') { setData(u.assessment); setNote(null); return }
    const cur = routeRef.current
    if (!cur) { setData(u.assessment); return }
    const ch = u.changes?.find((c) => c.route_id === cur.id)
    const nr = u.assessment.routes.find((r) => r.id === cur.id)
    const prev = ch?.previous_status ?? cur.status
    const now = ch?.status ?? nr?.status ?? cur.status
    const suggestion = u.reroute_suggestion && u.reroute_suggestion.from_route_id === cur.id ? u.reroute_suggestion : null
    setData(u.assessment)
    if (!ch && prev === now && !suggestion) return
    const n: HazardNote = {
      at: Date.now(), routeLabel: ch?.label ?? cur.label, prev, now,
      reason: ch?.reason ?? `Reassessed after ${u.reason.replace(/\./g, ' ')}.`,
      reportId: ch?.report_id ?? null, report: null, suggestion, affected: ch?.affected_segment_indices ?? [],
    }
    setNote(n)
    speakRef.current(suggestion ? `Hazard update. Alternative route available, ${round10(suggestion.extra_distance_m)} metres longer.` : `Hazard update. ${n.routeLabel} is now ${String(now).toLowerCase()}.`, true)
    if (n.reportId) navApi.report(n.reportId).then((r) => setNote((x) => (x && x.at === n.at ? { ...x, report: r } : x))).catch(() => { /* optional */ })
  }, [])
  const sock = useJourneySocket(data ? data.journey_id : null, onUpdate, () => {
    if (data) navApi.assessment(data.journey_id).then(setData).catch(() => { /* keep last */ })
  })

  // ---------------------------------------------------------------- derived nav values
  const along = tr.along
  const provAlong = along * scale
  const remaining = route ? Math.max(0, route.distance_m - provAlong) : 0
  const remainingS = route && route.distance_m > 0 ? route.duration_s * (remaining / route.distance_m) : 0
  const eta = new Date(Date.now() + remainingS * 1000)
  const ss = useMemo(() => (route ? stepState(route, along, scale) : null), [route, along, scale])
  const ahead = useMemo(() => (route && navigating ? upcomingAhead(route, along, scale) : []), [route, along, scale, navigating])
  const hasSteps = (route?.steps?.length ?? 0) > 0

  // ---------------------------------------------------------------- voice announcements
  const said = useRef(new Set<string>())
  useEffect(() => { said.current.clear() }, [route?.id])
  useEffect(() => {
    if (!navigating || !route || !ss || !tr.good) return
    const s = said.current, speak = voice.speak
    if (ss.arrived) { if (!s.has('arrived')) { s.add('arrived'); speak('You have arrived at your destination.', true) } return }
    const n = ss.next
    if (n && hasSteps) {
      const base = `${route.id}:${n.index}`
      const d = ss.distToNext
      const phrase = n.maneuver === 'arrive' ? `Your destination is ${round10(d)} metres ahead.` : `In ${round10(d)} metres, ${spokenInstruction(n).replace(/\.$/, '')}.`
      if (d <= 60) { if (!s.has(base + ':near')) { s.add(base + ':near'); s.add(base + ':far'); speak(phrase) } }
      else if (d <= 160 && !s.has(base + ':far')) { s.add(base + ':far'); speak(phrase) }
    }
    for (const it of ahead) if (it.voice && !s.has(it.key)) { s.add(it.key); speak(it.voice) }
  }, [navigating, route, ss, tr.good, ahead, hasSteps, voice.speak])
  useEffect(() => {
    if (tr.deviated) { if (!said.current.has('dev')) { said.current.add('dev'); voice.speak('You have deviated from your planned route.', true) } } else said.current.delete('dev')
  }, [tr.deviated, voice.speak])

  // ---------------------------------------------------------------- switching / rerouting
  const switchTo = useCallback((a: NavAssessment, rid: string) => {
    setData(a); setRouteId(rid); setNote(null); setPicker(null); setFollow(true); setRecenterTick((t) => t + 1)
    setSp({ journey: a.journey_id, route: rid }, { replace: true })
    const lbl = a.routes.find((r) => r.id === rid)?.label
    speakRef.current(`Switched to ${lbl ?? 'the new route'}.`)
  }, [setSp])

  const [picker, setPicker] = useState<{ loading: boolean; result: NavAssessment | null; error: string | null } | null>(null)
  const [devErr, setDevErr] = useState<string | null>(null)
  const fixLL: LL | null = tr.fix ? [tr.fix.lat, tr.fix.lng] : null
  const evaluateFromHere = useCallback(() => {
    if (!data || !fixLL) return
    setPicker({ loading: true, result: null, error: null }); setDevErr(null)
    navApi.evaluate({ lat: fixLL[0], lng: fixLL[1] }, data.end, tr.fix?.simulated ? 'Simulated position' : 'Your position', data.end_name ?? undefined)
      .then((r) => setPicker({ loading: false, result: r, error: null }))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : 'Could not re-evaluate from your position.'
        setPicker({ loading: false, result: null, error: msg }); setDevErr(msg)
      })
  }, [data, fixLL?.[0], fixLL?.[1], tr.fix?.simulated]) // eslint-disable-line react-hooks/exhaustive-deps

  const acceptSuggestion = () => {
    const s = note?.suggestion
    if (!s || !data) return
    const target = data.routes.find((r) => r.id === s.to_route_id)
    if (!target) { setNote(null); return }
    switchTo(data, target.id)
  }

  const stopFollow = useCallback(() => setFollow(false), [])
  const startMode = (m: Mode) => { setFollow(true); setMode(m) }
  const exit = () => { try { window.speechSynthesis?.cancel() } catch { /* ignore */ } nav('/explore') }

  // ---------------------------------------------------------------- render guards
  const userPos: UserPos | null = tr.fix ? { pos: tr.snapped && tr.good ? tr.snapped : [tr.fix.lat, tr.fix.lng], accuracy: tr.fix.accuracy, heading: tr.heading, simulated: tr.fix.simulated, good: tr.good } : null
  const simulated = mode === 'sim'
  useNavMap({ route, poly, along, user: navigating ? userPos : null, navigating, follow, onUserMove: stopFollow, recenterTick, highlightSegs: note?.affected ?? [], nextLoc: hasSteps && ss?.next && ss.nextIdx > 0 ? ss.next.location : null })

  const desktop = useIsDesktop()
  const selection = useMap((x) => x.selection)
  const topRef = useRef<HTMLDivElement>(null), bottomRef = useRef<HTMLDivElement>(null)
  const ready = !!route && !!poly && !loading
  // the cards change height as guidance changes; the map centre has to follow
  useEffect(() => {
    if (!ready) return
    const measure = () => mapStore.set({ inset: desktop ? { left: PANEL_W + 12, right: 0, top: 20, bottom: 36 } : { left: 0, right: 0, top: (topRef.current?.offsetHeight ?? 0) + 12, bottom: (bottomRef.current?.offsetHeight ?? 0) + 14 } })
    const ro = new ResizeObserver(measure)
    if (topRef.current) ro.observe(topRef.current)
    if (bottomRef.current) ro.observe(bottomRef.current)
    measure()
    return () => ro.disconnect()
  }, [desktop, ready])

  if (loading) {
    return (
      <PlainShell><div className="mx-auto w-full max-w-md space-y-3  p-4 lg:pt-6"><Skel className="h-6 w-40" /><Skel className="h-40 w-full" /><Skel className="h-24 w-full" /></div></PlainShell>
    )
  }
  if (!journeyParam || loadErr || !data || !route || !poly) {
    const gone = loadErr?.status === 404
    return (
      <PlainShell>
        <div className="mx-auto w-full max-w-md space-y-4  p-4 lg:pt-6">
          {loadErr && !gone
            ? <ErrorBox title="Could not load this journey" message={loadErr.msg} onRetry={load} />
            : (
              <div className={`${cardCls} p-5`}>
                <RouteIcon size={22} className="text-brand-600" aria-hidden />
                <h1 className="mt-2 font-display text-xl font-bold text-ink">{gone ? 'This journey is no longer available' : 'No route selected yet'}</h1>
                <p className="mt-1 text-sm text-ink-soft">{gone ? 'The server no longer remembers this journey (it may have restarted). Plan the walk again to get a fresh assessment.' : 'Plan a walk first, then choose Navigate on the route you want to follow.'}</p>
              </div>
            )}
          <Link to="/explore" className={`${btnPrimary} w-full`}>Plan a walk</Link>
        </div>
      </PlainShell>
    )
  }

  const startName = data.start_name ?? 'Start'
  const endName = data.end_name ?? 'Destination'
  const rem = distParts(remaining)
  const progressPct = route.distance_m > 0 ? Math.min(100, (provAlong / route.distance_m) * 100) : 0
  const nextTurnD = ss?.next && ss.nextIdx > 0 ? ss.next.start_distance_m : null

  const status = (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link to="/explore" onClick={exit} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink shadow-sm hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500" aria-label="Back to routes"><ArrowLeft size={13} aria-hidden />Routes</Link>
      {simulated && <span className="rounded-full bg-uncertain px-2.5 py-1 text-[11px] font-bold tracking-wide text-white shadow-sm">SIMULATED GPS, not your real location</span>}
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold shadow-sm ${sock === 'live' ? 'border-clear/30 bg-clear-soft text-clear-strong' : 'border-uncertain/40 bg-uncertain-soft text-uncertain-strong'}`} role="status">
        {sock === 'live' ? <Radio size={12} aria-hidden /> : <WifiOff size={12} aria-hidden />}{sock === 'live' ? 'Live updates' : sock === 'idle' ? 'Updates off' : 'Reconnecting…'}
      </span>
      <span className="ml-auto" />
      {voice.supported
        ? <IconToggle on={voice.enabled} onClick={voice.toggle} labelOn="Voice guidance on. Turn off" labelOff="Voice guidance off. Turn on"><VoiceIcon on={voice.enabled} /></IconToggle>
        : <span className="rounded-full bg-unknown-soft px-2.5 py-1 text-[11px] font-semibold text-unknown-strong" title="This browser has no speech synthesis">Voice unavailable</span>}
    </div>
  )

  const recenter = !follow && navigating && (
    <button onClick={() => { setFollow(true); setRecenterTick((t) => t + 1) }} className={`${btnPrimary} pointer-events-auto !rounded-full !px-4 !py-2.5 shadow-float`}><Crosshair size={16} aria-hidden />Recenter</button>
  )

  return (
    <Shell>
      {simulated && <div className="pointer-events-none absolute inset-0 z-10 border-[5px] border-uncertain/80" aria-hidden />}
      <div style={desktop ? { width: PANEL_W } : undefined} className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-2 p-3 lg:bottom-auto lg:left-3 lg:right-auto lg:top-3 lg:max-h-[calc(100%-24px)] lg:justify-start lg:gap-3 lg:overflow-y-auto lg:rounded-[22px] lg:border lg:border-white/70 lg:bg-surface lg:shadow-float lg:pointer-events-auto">
        <div ref={topRef} className="pointer-events-auto space-y-2 lg:space-y-3">
          {status}
          {navigating && ss && <ManeuverCard step={ss.next} dist={ss.distToNext} road={ss.next?.road_name ?? ''} hasSteps={hasSteps} note={route.steps_note ?? (route.steps === undefined ? 'this server did not send step data' : null)} />}
          {tr.deviated && <DeviationBanner offM={tr.offRouteM} busy={!!picker?.loading} onReroute={evaluateFromHere} error={devErr} />}
          {navigating && !tr.good && tr.fix && (
            <div className="rounded-2xl border border-uncertain/40 bg-uncertain-soft p-2.5 text-sm text-uncertain-strong" role="status">
              <span className="font-semibold">GPS signal is weak (accuracy about {Math.round(tr.fix.accuracy)} m).</span> <span className="text-ink">Progress is paused until the fix improves.</span>
            </div>
          )}
          {note && <HazardUpdateCard note={note} onDismiss={() => setNote(null)} onAccept={acceptSuggestion} onKeep={() => setNote(null)} onAlternatives={evaluateFromHere} />}
          {navigating && !tr.deviated && <AheadCard items={ahead} />}
          {picker && (
            <AlternativePicker current={route} result={picker.result} loading={picker.loading} error={picker.error} fromLabel={simulated ? 'your simulated position' : 'your position'}
              onPick={switchTo} onClose={() => setPicker(null)} onRetry={evaluateFromHere} />
          )}
        </div>

        <div className="pointer-events-none flex flex-1 items-end justify-center lg:hidden">{recenter}</div>

        <div ref={bottomRef} className="pointer-events-auto lg:space-y-3">
          {!navigating ? (
            <StartCard route={route} a={data} permission={mode === 'gps' ? tr.permission : 'idle'} message={tr.message} startName={startName} endName={endName}
              onGps={() => { setMode('idle'); setTimeout(() => startMode('gps'), 0) }} onSim={() => startMode('sim')} />
          ) : (
            <div className={`${cardCls} p-3.5 lg:p-4`}>
              <div className="flex items-end justify-between gap-3">
                <div className="flex items-end gap-4">
                  <Numeral value={rem.value} unit={rem.unit} className="text-[34px] text-ink" />
                  <div className="pb-0.5 leading-tight"><p className="text-sm font-semibold text-ink tabular-nums">{fmtDuration(remainingS)}</p><p className="text-xs text-ink-soft">ETA {clock(eta)}</p></div>
                </div>
                <StatusPill status={route.status} short />
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-brand-100" role="progressbar" aria-label="Route progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPct)}>
                <div className="h-full rounded-full bg-clear transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${progressPct}%` }} />
              </div>
              <p className="mt-1.5 truncate text-xs text-ink-soft" title={`${route.label} to ${endName}`}>{route.label} to {endName}{route.source === 'demo-fallback' ? ' · demo route' : ''}</p>
              {simulated && <div className="mt-3"><SimBar sim={sim} canNextTurn={nextTurnD != null} onNextTurn={() => nextTurnD != null && sim.jumpTo(nextTurnD / scale - 170)} /></div>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={evaluateFromHere} className={`${btnGhost} flex-1`}><RouteIcon size={15} aria-hidden />Alternative route</button>
                <button onClick={exit} className={`${btnGhost} flex-1 !text-blocked-strong`}><X size={15} aria-hidden />Exit navigation</button>
              </div>
              {hasSteps && (
                <div className="mt-3 border-t border-line pt-2.5">
                  {!stepsOpen
                    ? <button onClick={() => setStepsOpen(true)} className="text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2">Show all {route.steps!.length} steps</button>
                    : <div className="max-h-[40vh] overflow-y-auto pr-1 lg:max-h-none"><StepList steps={route.steps!} nextIdx={ss?.nextIdx ?? -1} onClose={() => setStepsOpen(false)} /></div>}
                </div>
              )}
              <p className="mt-2 text-[11px] leading-snug text-ink-mute">Navigation may pause when the browser is in the background or the phone is locked.</p>
            </div>
          )}
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-8 left-1/2 z-20 hidden lg:block">{recenter}</div>
      {selection && selection.kind !== 'location' && (
        <div style={desktop ? { width: PANEL_W } : undefined} className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 h-[62%] overflow-hidden rounded-t-[26px] border border-line bg-white shadow-float lg:bottom-3 lg:left-3 lg:right-auto lg:top-3 lg:h-auto lg:rounded-[22px]"><DetailHost key={selection.id} selection={selection} /></div>
      )}
    </Shell>
  )
}

/** Full-bleed on a phone: the app header and tab bar step aside while a route is being followed. */
function Shell({ children }: { children: React.ReactNode }) {
  useEffect(() => { uiStore.set({ immersive: true }); return () => uiStore.set({ immersive: false }) }, [])
  return <>{children}</>
}

/** Empty, loading and error states use the normal section panel. */
function PlainShell({ children }: { children: React.ReactNode }) {
  return <Panel label="Navigation" peek={<p className="text-sm font-semibold">Live navigation</p>}><div className="h-full overflow-y-auto">{children}</div></Panel>
}
