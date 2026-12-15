import { useEffect, useMemo, useState } from 'react'
import { api } from '../services/api'
import { fmtDist, fmtDur } from '../services/format'
import { STATUS_COLOR } from '../map/style'
import type { EvaluationResponse, RouteStatus } from '../types'
import { StatusBadge } from './Badges'

const W = 520, H = 360, PAD = 36
const ILLUSTRATIVE: [number, number][] = [[13.13, 77.57], [13.12, 77.575], [13.11, 77.56], [13.095, 77.565], [13.08, 77.55], [13.06, 77.56], [13.04, 77.545], [13.03, 77.54]]

/** Non-interactive route preview drawn as SVG. Uses a live evaluation when the API answers; otherwise labelled illustrative. */
export default function RoutePreview() {
  const [data, setData] = useState<EvaluationResponse | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const p = await api.places()
        const dest = p.places.find((x) => /yeshwanthpur/i.test(x.name)) ?? p.places[2]
        const r = await api.evaluate({ lat: p.origin_default.latitude, lng: p.origin_default.longitude }, { lat: dest.latitude, lng: dest.longitude }, p.origin_default.name, dest.name)
        if (alive) setData(r)
      } catch { if (alive) setFailed(true) }
    })()
    return () => { alive = false }
  }, [])

  const route = data ? (data.routes.find((r) => r.id === data.recommended_route_id) ?? data.routes[0]) : null
  const hasSeed = !!route && route.segments.some((sg) => sg.evidence.some((e) => /seed|demo/i.test(e.source)))
  const geo = useMemo(() => {
    const pts = route ? route.coordinates : ILLUSTRATIVE
    const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1])
    const minLa = Math.min(...lats), maxLa = Math.max(...lats), minLn = Math.min(...lngs), maxLn = Math.max(...lngs)
    const k = Math.cos(((minLa + maxLa) / 2) * Math.PI / 180)
    const sx = (W - 2 * PAD) / Math.max((maxLn - minLn) * k, 1e-6), sy = (H - 2 * PAD) / Math.max(maxLa - minLa, 1e-6)
    const s = Math.min(sx, sy)
    const ox = (W - (maxLn - minLn) * k * s) / 2, oy = (H - (maxLa - minLa) * s) / 2
    const pr = (p: [number, number]) => `${(ox + (p[1] - minLn) * k * s).toFixed(1)},${(oy + (maxLa - p[0]) * s).toFixed(1)}`
    return { pr, pts }
  }, [route])

  const segs: { c: string; pts: string }[] = route && route.segments.length
    ? route.segments.map((s) => ({ c: STATUS_COLOR[s.status], pts: s.coordinates.map(geo.pr).join(' ') }))
    : [{ c: route ? STATUS_COLOR[route.status as RouteStatus] : '#6fb5c4', pts: geo.pts.map(geo.pr).join(' ') }]
  const first = geo.pr(geo.pts[0]).split(','), last = geo.pr(geo.pts[geo.pts.length - 1]).split(',')

  return (
    <figure className="card overflow-hidden text-ink shadow-float" aria-label="Route preview">
      <div className="relative bg-brand-50">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Route drawn on a schematic canvas">
          <g stroke="#cfe9ee" strokeWidth="1">{Array.from({ length: 9 }, (_, i) => <line key={i} x1={0} y1={i * 45} x2={W} y2={i * 45 + 20} />)}{Array.from({ length: 12 }, (_, i) => <line key={`v${i}`} x1={i * 46} y1={0} x2={i * 46 - 30} y2={H} />)}</g>
          <polyline points={geo.pts.map(geo.pr).join(' ')} fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
          {segs.map((s, i) => <polyline key={i} points={s.pts} fill="none" stroke={s.c} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />)}
          <polyline points={geo.pts.map(geo.pr).join(' ')} fill="none" stroke="#fff" strokeWidth="1.8" strokeDasharray="1 7" strokeLinecap="round" />
          <circle cx={first[0]} cy={first[1]} r="9" fill="#0a4456" stroke="#fff" strokeWidth="3" />
          <rect x={Number(last[0]) - 9} y={Number(last[1]) - 9} width="18" height="18" rx="3" fill="#d6452d" stroke="#fff" strokeWidth="3" />
        </svg>
        <span className={`pill absolute left-3 top-3 ${route ? 'pill-clear' : 'pill-uncertain'}`}>{route ? 'Live evaluation from the API' : failed ? 'Illustrative, API unreachable' : 'Loading live route'}</span>
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        {route && data ? (
          <>
            <span className="font-semibold">{data.start_name ?? 'Start'} to {data.end_name ?? 'destination'}</span>
            <span className="num flex items-center gap-2 text-ink-soft">{fmtDist(route.distance_m)} · {fmtDur(route.duration_s)} walk <StatusBadge status={route.status} size="sm" /></span>
            {hasSeed && <span className="basis-full text-[11px] text-uncertain-strong">Status is based partly on seeded demo observations, not live ground truth.</span>}
          </>
        ) : <span className="text-ink-soft">{failed ? 'Shape is illustrative only. It is not a real route.' : 'Evaluating a sample walk…'}</span>}
      </figcaption>
    </figure>
  )
}
