import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Flag, MapPinned } from 'lucide-react'
import { StatusBadge } from '../components/Badges'
import { RouteCardSkeleton } from '../components/Skeletons'
import { useReportsFeed } from '../components/SocketContext'
import DriveResults from '../features/explore/DriveResults'
import { driveRoute, useRouteOverlay, walkRoute } from '../features/explore/overlay'
import { coordName, setTrip, useTrip } from '../features/explore/trip'
import TripForm from '../features/explore/TripForm'
import { useDriveRoute } from '../features/explore/useDriveRoute'
import WalkResults from '../features/explore/WalkResults'
import WalkSegment from '../features/explore/WalkSegment'
import { useRouteEvaluation } from '../hooks/useRouteEvaluation'
import { flyTo } from '../map/camera'
import { mapActions, useMap } from '../map/store'
import type { LonLat, RouteOverlay } from '../map/types'
import { CATEGORY_LABEL, fmtDist, fmtDur } from '../services/format'
import type { Endpoint, EvaluatedRoute, Report, Segment } from '../types'
import { Failed } from '../workspace/details/parts'
import Panel, { PanelBody, useSection } from '../workspace/Panel'
import { toast } from '../workspace/toasts'

/** ?from=lat,lng&to=lat,lng&fromName=&toName= sets the trip; ?report=id&lat=&lng= opens a report. */
function useDeepLink() {
  const [qs] = useSearchParams()
  const report = qs.get('report')
  useEffect(() => {
    const read = (k: string, n: string): Endpoint | null => { const v = qs.get(k)?.split(',').map(Number); return v?.length === 2 && v.every(Number.isFinite) ? { lat: v[0], lng: v[1], name: qs.get(n) ?? coordName(v[0], v[1]) } : null }
    const origin = read('from', 'fromName'), destination = read('to', 'toName')
    if (origin) setTrip({ origin })
    if (destination) setTrip({ destination })
    if (!report) return
    const lat = Number(qs.get('lat')), lng = Number(qs.get('lng'))
    const at: LonLat | undefined = qs.get('lat') && Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : undefined
    mapActions.select({ kind: 'report', id: report, at })
    if (at) void flyTo(at)
  }, [qs, report])
  return !!report
}

/**
 * Walking and driving share one panel but use different engines on purpose:
 * walking asks /routes/evaluate (ground evidence, live updates, turn-by-turn), driving asks /nav/route (hazard index per road).
 */
export default function ExplorePage() {
  useSection('explore', 'Explore')
  const linked = useDeepLink()
  const navigate = useNavigate()
  const feed = useReportsFeed()
  const { origin, destination, profile, objective } = useTrip((s) => s)
  const foot = profile === 'foot'
  const ev = useRouteEvaluation(foot ? origin : null, foot ? destination : null)
  const drive = useDriveRoute(!foot, origin, destination, 'car', objective)
  const selection = useMap((s) => s.selection)
  const [picked, setPicked] = useState<string | null>(null)
  const walk = foot ? ev.data : null, car = foot ? null : drive.data
  const ids = (walk ?? car)?.routes.map((r) => r.id) ?? []
  const selectedId = picked && ids.includes(picked) ? picked : walk?.recommended_route_id ?? car?.recommended_id ?? ids[0] ?? null

  useEffect(() => { if (walk) try { localStorage.setItem('rainroute.lastJourney', JSON.stringify(walk)) } catch { /* storage full or private mode */ } }, [walk])
  useEffect(() => { setPicked(null) }, [origin, destination, profile, objective])

  const openSegment = (r: EvaluatedRoute, s: Segment) => {
    const mid = s.coordinates[Math.floor(s.coordinates.length / 2)]
    setPicked(r.id); mapActions.select({ kind: 'routePart', routeId: r.id, id: s.id, at: mid ? [mid[1], mid[0]] : undefined })
  }
  const tripKey = `${profile}|${origin?.lat},${origin?.lng}|${destination?.lat},${destination?.lng}|${foot ? '' : objective}`
  const affected = ev.notice?.changes[0]
  const overlay = useMemo<RouteOverlay | null>(() => {
    if (walk) {
      const hit = walk.routes.find((r) => r.id === affected?.route_id)?.segments.filter((s) => affected!.affected_segment_indices.includes(s.index)).map((s) => s.id)
      return { key: tripKey, routes: walk.routes.map(walkRoute), selectedId, highlightPartIds: hit, onRoute: setPicked, onPart: (rid, pid) => { const r = walk.routes.find((x) => x.id === rid), s = r?.segments.find((x) => x.id === pid); if (r && s) openSegment(r, s) } }
    }
    if (car) return {
      key: tripKey, routes: car.routes.map((r) => driveRoute(r)), selectedId, onRoute: setPicked,
      onPart: (rid, pid) => { const e = car.routes.find((x) => x.id === rid)?.edges[Number(pid)]; if (e) mapActions.select({ kind: 'segment', id: e.segment_id, name: e.name, at: e.geometry.coordinates[0] as LonLat }) },
    }
    return null
  }, [walk, car, selectedId, affected, tripKey])
  useRouteOverlay(overlay, { hold: linked && !overlay })

  // live changes
  const [changed, setChanged] = useState<string[]>([])
  useEffect(() => {
    if (!ev.diff) return
    toast(ev.diff.message, ev.diff.tone); setChanged(ev.diff.changedIds)
    const t = setTimeout(() => setChanged([]), 5000)
    return () => clearTimeout(t)
  }, [ev.diff])
  const evRef = useRef(ev); evRef.current = ev
  useEffect(() => feed.subscribe((e) => {
    const r = e.data?.report as Report | undefined
    if (e.event === 'report.created' && r) toast(`New ${(CATEGORY_LABEL[r.category] ?? 'report').toLowerCase()} report${r.observation === 'passable' ? ' (passable)' : ''}${r.area ? ` near ${r.area}` : ''}.`, r.observation === 'passable' ? 'neutral' : 'worse', { label: 'Show', run: () => { mapActions.select({ kind: 'report', id: r.id, at: [r.longitude, r.latitude] }); void flyTo([r.longitude, r.latitude]) } })
    // the journey socket normally delivers changes; ask again only when it is down
    if ((e.event === 'route.alert' || e.event === 'state.reset') && evRef.current.socket !== 'live') evRef.current.refresh()
  }, () => evRef.current.refresh()), [feed])

  const start = (r: EvaluatedRoute) => {
    if (!walk) return
    try { localStorage.setItem('rainroute.activeRoute', JSON.stringify({ journey_id: walk.journey_id, route_id: r.id })) } catch { /* ignore */ }
    navigate(`/navigate?journey=${encodeURIComponent(walk.journey_id)}&route=${encodeURIComponent(r.id)}`)
  }
  const reportHref = origin ? `/reports?lat=${origin.lat.toFixed(6)}&lng=${origin.lng.toFixed(6)}` : '/reports'

  // what the detail view offers in this section
  let actions: React.ReactNode = null
  if (selection?.kind === 'routePart') {
    const r = walk?.routes.find((x) => x.id === selection.routeId), s = r?.segments.find((x) => x.id === selection.id)
    actions = r && s ? <WalkSegment route={r} segment={s} /> : <p className="text-[13px] text-ink-soft">This section belongs to a route that has since been replaced.</p>
  } else if (selection?.at && selection.kind !== 'raincell') {
    const at = selection.at
    const name = selection.kind === 'place' || (selection.kind === 'segment' && selection.name) ? selection.name! : coordName(at[1], at[0])
    const set = (k: 'origin' | 'destination') => () => { setTrip({ [k]: { lat: at[1], lng: at[0], name } }); mapActions.select(null) }
    actions = <div className="mb-3.5 flex gap-2"><button type="button" className="btn flex-1 !py-2" onClick={set('origin')}><span className="h-2.5 w-2.5 rounded-full bg-brand-700" aria-hidden />Start here</button><button type="button" className="btn btn-primary flex-1 !py-2" onClick={set('destination')}><span className="h-2.5 w-2.5 rounded-[3px] bg-blocked ring-1 ring-white" aria-hidden />Go here</button></div>
  }

  const q = foot ? ev : drive
  const sw = walk?.routes.find((r) => r.id === selectedId), sc = car?.routes.find((r) => r.id === selectedId)
  const top = sw ?? sc
  const peek = top ? <p className="flex items-center gap-2 truncate text-sm font-semibold">{sw && <StatusBadge status={sw.status} size="sm" />}{top.label}<span className="tnum font-normal text-ink-soft">{fmtDur(top.duration_s)}, {fmtDist(top.distance_m)}</span></p> : <p className="text-sm font-semibold">Plan a trip</p>

  return (
    <Panel label="Trip planner" peek={peek} detailActions={actions}>
      <PanelBody title={foot ? 'Where are you walking?' : 'Where are you driving?'} header={<TripForm />}>
        {!origin || !destination ? (
          <div className="px-6 py-10 text-center"><MapPinned size={24} className="mx-auto mb-2 text-brand-600" aria-hidden /><p className="font-display text-base font-bold">{destination ? 'Choose a start' : 'Choose a destination'}</p><p className="mx-auto mt-1 max-w-[30ch] text-[13px] leading-relaxed text-ink-soft">Search, or tap the map. You can also tap any road, underpass or report to see what is known about it.</p><a href="/reports" onClick={(e) => { e.preventDefault(); navigate(reportHref) }} className="btn mt-4"><Flag size={15} className="text-report" aria-hidden />Report conditions</a></div>
        ) : q.loading && !q.data ? <div className="p-4"><RouteCardSkeleton /></div>
        : q.error && !q.data ? <div className="p-4"><Failed what="Could not find routes" error={q.error} onRetry={foot ? ev.retry : drive.reload} /></div>
        : walk ? <WalkResults data={walk} selectedId={selectedId} activeSegmentId={selection?.kind === 'routePart' ? selection.id : null} changedIds={changed} notice={ev.notice} reportHref={reportHref} onSelect={setPicked} onSegment={openSegment} onStart={start} onAccept={(id) => { setPicked(id); ev.clearNotice(); toast('Switched route. You can switch back at any time.') }} onDismiss={ev.clearNotice} onUnderpass={(id) => mapActions.select({ kind: 'underpass', id })} />
        : car ? <DriveResults data={car} selectedId={selectedId} onSelect={setPicked} loading={drive.loading} /> : null}
      </PanelBody>
    </Panel>
  )
}
