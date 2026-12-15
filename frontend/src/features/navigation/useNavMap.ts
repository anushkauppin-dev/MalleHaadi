import { useEffect, useMemo } from 'react'
import type { GeoJSONSource } from 'maplibre-gl'
import type { Feature } from 'geojson'
import { fitTo, follow as followTo } from '../../map/camera'
import { mapReady } from '../../map/instance'
import { mapStore } from '../../map/store'
import type { LonLat, Pin } from '../../map/types'
import type { EvaluatedRoute } from '../../types'
import { walkRoute } from '../explore/overlay'
import { splitAt, type LL, type Poly } from './geo'
import type { NavRoute } from './types'

export interface UserPos { pos: LL; accuracy: number; heading: number | null; simulated: boolean; good: boolean }
interface Args { route: NavRoute | null; poly: Poly | null; along: number; user: UserPos | null; navigating: boolean; follow: boolean; onUserMove: () => void; recenterTick: number; highlightSegs: number[]; nextLoc: LL | null }
const flip = (p: LL): LonLat => [p[1], p[0]]
const setSource = (id: string, features: Feature[]) => void mapReady.then((m) => (m?.getSource(id) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features }))

/** GPS accuracy as a real ground circle, in metres */
function circle([lat, lng]: LL, r: number): LonLat[] {
  const dy = r / 111320, dx = dy / Math.cos((lat * Math.PI) / 180)
  return Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return [lng + dx * Math.cos(a), lat + dy * Math.sin(a)] as LonLat })
}

/** Draws live navigation on the shared map: route, travelled part, position, next turn, and follow mode. */
export function useNavMap({ route, poly, along, user, navigating, follow, onUserMove, recenterTick, highlightSegs, nextLoc }: Args) {
  const hl = highlightSegs.join()
  const overlay = useMemo(() => {
    if (!route) return null
    const r = walkRoute(route as unknown as EvaluatedRoute)
    return { key: `nav|${route.id}`, routes: [r], selectedId: r.id, highlightPartIds: route.segments.filter((s) => highlightSegs.includes(s.index)).map((s) => s.id) }
  }, [route, hl]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { mapStore.set({ routes: overlay }) }, [overlay])

  useEffect(() => {
    const done = poly && along > 1 ? splitAt(poly, along)[0] : []
    setSource('nav-done', done.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: done.map(flip) } }] : [])
  }, [poly, along])
  const acc = user && !user.simulated && user.accuracy > 0 ? user.accuracy : 0
  useEffect(() => {
    setSource('accuracy', acc && user ? [{ type: 'Feature', properties: { color: user.good ? '#2f80c9' : '#d98a1b' }, geometry: { type: 'Polygon', coordinates: [circle(user.pos, acc)] } }] : [])
  }, [acc, user?.pos[0], user?.pos[1], user?.good]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { setSource('nav-done', []); setSource('accuracy', []) }, [])

  const lat = user?.pos[0], lng = user?.pos[1], heading = user?.good ? user.heading : null
  useEffect(() => {
    if (!poly || poly.pts.length < 2) return
    const ll = (p: LL) => ({ lat: p[0], lng: p[1] })
    const pins: Pin[] = [{ id: 'start', at: ll(poly.pts[0]), kind: 'start', label: 'Start' }, { id: 'end', at: ll(poly.pts[poly.pts.length - 1]), kind: 'end', label: 'Destination' }]
    if (navigating && nextLoc) pins.push({ id: 'turn', at: ll(nextLoc), kind: 'turn', label: 'Next turn' })
    if (lat != null && lng != null && user) pins.push({ id: 'user', at: { lat, lng }, kind: user.simulated ? 'userSim' : 'user', heading, label: user.simulated ? 'Simulated position' : 'Your position' })
    mapStore.set({ pins })
  }, [poly, navigating, nextLoc?.[0], nextLoc?.[1], lat, lng, heading, user?.simulated]) // eslint-disable-line react-hooks/exhaustive-deps

  // overview before the walk starts
  useEffect(() => { if (!navigating && poly && poly.pts.length > 1) { const t = setTimeout(() => void fitTo(poly.pts.map(flip), { maxZoom: 16 }), 60); return () => clearTimeout(t) } }, [route?.id, navigating]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (navigating && follow && lat != null && lng != null) void followTo([lng, lat], heading) }, [navigating, follow, lat, lng, recenterTick]) // eslint-disable-line react-hooks/exhaustive-deps
  // moving the map by hand stops following. Camera moves made by the app carry no originalEvent.
  useEffect(() => {
    let off = () => {}, dead = false
    void mapReady.then((m) => {
      if (!m || dead) return
      const h = (e: { originalEvent?: unknown }) => { if (e.originalEvent) onUserMove() }
      m.on('dragstart', h); m.on('zoomstart', h); m.on('rotatestart', h)
      off = () => { m.off('dragstart', h); m.off('zoomstart', h); m.off('rotatestart', h) }
    })
    return () => { dead = true; off() }
  }, [onUserMove])
}
