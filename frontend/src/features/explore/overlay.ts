import { useEffect } from 'react'
import { fitTo } from '../../map/camera'
import { HAZARD_BANDS, hazardColor } from '../../map/registry'
import { STATUS_COLOR } from '../../map/style'
import { mapStore } from '../../map/store'
import type { LonLat, OverlayRoute, PartPattern, Pin, RouteOverlay } from '../../map/types'
import type { EvaluatedRoute, RouteStatus } from '../../types'
import type { NavEdge, NavRoute } from '../../types/geo'
import { useTrip } from './trip'

const PATTERN: Record<RouteStatus, PartPattern> = { CLEAR: 'solid', BLOCKED: 'block', UNCERTAIN: 'dash', UNKNOWN: 'dots' }
const flip = (c: [number, number][]): LonLat[] => c.map(([la, ln]) => [ln, la])

export const walkRoute = (r: EvaluatedRoute): OverlayRoute => ({
  id: r.id, label: r.label, line: flip(r.coordinates), color: STATUS_COLOR[r.status],
  parts: r.segments.map((s) => ({ id: s.id, line: flip(s.coordinates), color: STATUS_COLOR[s.status], pattern: PATTERN[s.status], label: `${r.label}, section ${s.index + 1}: ${s.status.toLowerCase()}` })),
})
export const hazardText = (h: number | null) => (h == null ? 'hazard unknown' : `hazard index ${h.toFixed(2)}`)
export const driveRoute = (r: NavRoute, ghost = false): OverlayRoute => ({
  id: r.id, label: r.label, line: r.geometry.coordinates as LonLat[], color: '#0a4456', ghost,
  parts: r.edges.map((e, i) => ({ id: String(i), line: e.geometry.coordinates as LonLat[], color: hazardColor(e.hazard), pattern: r.blocked_edge_ids.includes(e.segment_id) ? 'block' : e.hazard == null ? 'dots' : 'solid', label: `${e.name ?? 'Unnamed road'}: ${hazardText(e.hazard)}` })),
})

/** Consecutive edges in the same hazard band, for the strip on a route card. `worst` is the edge to open. */
export function hazardRuns(edges: NavEdge[]) {
  const band = (h: number | null) => (h == null ? -1 : HAZARD_BANDS.filter((b) => h >= b.min).length - 1)
  const out: { band: number; m: number; color: string; worst: NavEdge }[] = []
  for (const e of edges) {
    const b = band(e.hazard), last = out[out.length - 1]
    if (last && last.band === b) { last.m += e.used_m; if ((e.hazard ?? -1) > (last.worst.hazard ?? -1)) last.worst = e } else out.push({ band: b, m: e.used_m, color: hazardColor(e.hazard), worst: e })
  }
  return out
}

/** Puts routes and trip pins on the shared map and frames them once per `key`. */
export function useRouteOverlay(overlay: RouteOverlay | null, { hold = false, focus }: { hold?: boolean; focus?: LonLat[] | null } = {}) {
  const [origin, destination] = useTrip((s) => [s.origin, s.destination] as const)
  useEffect(() => { mapStore.set({ routes: overlay }) }, [overlay])
  useEffect(() => {
    const pins: Pin[] = []
    if (origin) pins.push({ id: 'start', at: origin, kind: 'start', label: `Start: ${origin.name}` })
    if (destination) pins.push({ id: 'end', at: destination, kind: 'end', label: `Destination: ${destination.name}` })
    mapStore.set({ pins })
  }, [origin, destination])
  const key = overlay?.key ?? ''
  useEffect(() => {
    if (hold) return
    if (focus?.length) void fitTo(focus, { maxZoom: 15.2, duration: 1600 })
    else if (overlay?.routes.length) void fitTo([...overlay.routes.flatMap((r) => r.line), ...(origin ? [[origin.lng, origin.lat] as LonLat] : []), ...(destination ? [[destination.lng, destination.lat] as LonLat] : [])], { maxZoom: 15.5 })  // a walk can stop short of the pin: frame the pins too
    else if (origin && destination) void fitTo([[origin.lng, origin.lat], [destination.lng, destination.lat]], { maxZoom: 15 })
  }, [key, origin, destination, hold]) // eslint-disable-line react-hooks/exhaustive-deps
}
