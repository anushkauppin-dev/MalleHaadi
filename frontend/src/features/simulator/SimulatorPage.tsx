import { useEffect, useMemo, useRef, useState } from 'react'
import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { ApiError, isAbort } from '../../services/api'
import { geoApi } from '../../services/geoApi'
import { fmtDist, fmtDur } from '../../services/format'
import { fitTo } from '../../map/camera'
import { prefersReducedMotion } from '../../map/motion'
import { mapActions, useMap } from '../../map/store'
import type { LonLat, RouteOverlay } from '../../map/types'
import Panel, { PanelBody, useSection } from '../../workspace/Panel'
import { Failed } from '../../workspace/details/parts'
import { driveRoute, useRouteOverlay } from '../explore/overlay'
import { useTrip } from '../explore/trip'
import TripForm from '../explore/TripForm'
import { useDriveRoute } from '../explore/useDriveRoute'
import MapEventActions from './MapEventActions'
import ScenarioBuilder from './ScenarioBuilder'
import SimResultView from './SimResultView'
import { simStore, useSim } from './simStore'

type Check = { ok: boolean; text: string } | null

export default function SimulatorPage() {
  useSection('simulator', 'What-if simulator')
  const { origin, destination, profile, objective } = useTrip((s) => s)
  const [result, resultTrip] = useSim((s) => [s.result, s.tripKey] as const)
  const [segment, stage, selection] = useMap((s) => [s.time.segment, s.sim?.stage ?? null, s.selection] as const)
  const base = useDriveRoute(true, origin, destination, profile, objective)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [check, setCheck] = useState<Check>(null)
  const [resetting, setResetting] = useState(false)
  const ctl = useRef<AbortController | null>(null)

  // a result belongs to one trip; another trip starts from real conditions
  const r = result && resultTrip === base.key ? result : null
  useEffect(() => { if (result && base.key && resultTrip !== base.key) { simStore.set({ result: null, tripKey: null }); mapActions.setSim(null) } }, [base.key, result, resultTrip])
  // the overlay exists only while this page is open, so no other section can show simulated roads by accident
  useEffect(() => { const s = simStore.get(); if (s.result && s.tripKey === base.key) mapActions.setSim({ result: s.result, stage: 'after' }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { ctl.current?.abort(); mapActions.setSim(null) }, [])

  const shown = r && segment === 'simulation' ? stage : null
  const overlay = useMemo<RouteOverlay | null>(() => {
    const open = (rs: { id: string; edges: { segment_id: string; name: string | null; geometry: { coordinates: number[][] } }[] }[]) => (rid: string, pid: string) => { const e = rs.find((x) => x.id === rid)?.edges[Number(pid)]; if (e) mapActions.select({ kind: 'segment', id: e.segment_id, name: e.name, at: e.geometry.coordinates[0] as LonLat }) }
    if (r && shown === 'after') {
      const before = { ...driveRoute(r.baseline, true), id: 'before', label: 'Usual route, real conditions' }
      if (!r.after) return { key: `${r.run_id}|after`, routes: [before], selectedId: null }
      const after = { ...r.after, id: 'after' }
      return { key: `${r.run_id}|after`, routes: r.route_changed ? [before, driveRoute(after)] : [driveRoute(after)], selectedId: 'after', onPart: open([after]) }
    }
    const b = r?.baseline ?? base.data?.routes.find((x) => x.id === base.data!.recommended_id) ?? base.data?.routes[0]
    return b ? { key: `${base.key}|before`, routes: [driveRoute(b)], selectedId: b.id, onPart: open([b]) } : null
  }, [r, shown, base.data, base.key])
  // after a reroute, frame the part that differs: closed roads and the detour around them
  const focus = useMemo<LonLat[] | null>(() => {
    if (!r?.route_changed || !r.after || shown !== 'after') return null
    const was = new Set(r.baseline.edges.map((e) => e.segment_id)), now = new Set(r.after.edges.map((e) => e.segment_id))
    return [...r.after.edges.filter((e) => !was.has(e.segment_id)), ...r.baseline.edges.filter((e) => !now.has(e.segment_id))].flatMap((e) => e.geometry.coordinates as LonLat[])
  }, [r, shown])
  useRouteOverlay(overlay, { focus })

  const run = async () => {
    if (!origin || !destination || !base.key) return
    ctl.current?.abort(); ctl.current = new AbortController()
    const tripKey = base.key
    setRunning(true); setError(null); setCheck(null)
    try {
      const res = await geoApi.simRun({ start: { lat: origin.lat, lng: origin.lng }, end: { lat: destination.lat, lng: destination.lng }, profile, objective, events: simStore.get().drafts.map((d) => d.event) }, ctl.current.signal)
      simStore.set({ result: res, tripKey })
      mapActions.select(null)
      // show the real route for a moment, then let the map respond
      if (prefersReducedMotion()) mapActions.setSim({ result: res, stage: 'after' })
      else { mapActions.setSim({ result: res, stage: 'before' }); setTimeout(() => { if (simStore.get().result === res) mapActions.setSim({ result: res, stage: 'after' }) }, 900) }
    } catch (e) {
      if (!isAbort(e)) setError(e instanceof ApiError || e instanceof Error ? e.message : 'The simulation could not run.')
    } finally { setRunning(false) }
  }
  const reset = async () => {
    if (!result) return
    setResetting(true)
    const before = result.state_hash_before
    simStore.set({ result: null, tripKey: null, drafts: [], presetId: null }); mapActions.setSim(null)
    try {
      const now = (await geoApi.stateHash()).hash
      setCheck(now === before ? { ok: true, text: 'Back to real conditions. We compared the real data before and after the run, and it is identical.' } : { ok: false, text: 'Back to real conditions. The real data has changed since the run, for example because someone filed a report. The simulation itself saves nothing.' })
    } catch { setCheck({ ok: false, text: 'The simulation is cleared from the map. We could not reach the server to confirm that the real data is unchanged.' }) }
    setResetting(false)
  }
  const setStage = (s: 'before' | 'after') => { if (r) mapActions.setSim({ result: r, stage: s }) }
  const b = base.data?.routes.find((x) => x.id === base.data!.recommended_id) ?? base.data?.routes[0]
  const name = `${origin?.name ?? 'Start'} to ${destination?.name ?? 'destination'}`

  return (
    <Panel label="What-if simulator" peek={<p className="truncate text-sm font-semibold">{r ? r.explanation.summary : 'What-if simulator'}</p>} detailActions={selection && <MapEventActions selection={selection} locked={!!r} />}>
      {r ? (
        <PanelBody key="result" eyebrow="What-if simulator" title={name}>
          <SimResultView key={r.run_id} r={r} stage={stage ?? 'after'} onStage={setStage} onReset={() => void reset()} resetting={resetting} onWhole={() => void fitTo([r.baseline, ...(r.after ? [r.after] : [])].flatMap((x) => x.geometry.coordinates as LonLat[]))} onEdit={() => { simStore.set({ result: null, tripKey: null }); mapActions.setSim(null) }} />
        </PanelBody>
      ) : (
        <PanelBody key="build" title="What if it floods?" intro="Change the conditions on a trip and see how the route responds." header={<TripForm allObjectives />}>
          {check && <p role="status" className={`mx-4 mt-4 flex items-start gap-2 rounded-[14px] px-3 py-2.5 text-[13px] leading-relaxed ${check.ok ? 'bg-clear-soft text-clear-strong' : 'bg-uncertain-soft text-uncertain-strong'}`}>{check.ok ? <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden /> : <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />}{check.text}</p>}
          {base.error && !base.data ? <div className="px-4 pt-4"><Failed what="Could not plan the trip" error={base.error} onRetry={base.reload} /></div>
            : b && <p className="tnum px-4 pt-4 text-[13px] text-ink-soft">In real conditions: <b className="text-ink">{fmtDur(b.duration_s)}, {fmtDist(b.distance_m)}</b>, highest hazard {b.risk_exposure.max_hazard?.toFixed(2) ?? 'unknown'}.</p>}
          <ScenarioBuilder ready={!!base.data} running={running} error={error} onRun={() => void run()} />
        </PanelBody>
      )}
    </Panel>
  )
}
