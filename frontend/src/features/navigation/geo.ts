export type LL = [number, number]
const R = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180

export function haversine(a: LL, b: LL): number {
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1])
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}
export function bearing(a: LL, b: LL): number {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]))
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]))
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

export interface Poly { pts: LL[]; cum: number[]; total: number }
export function buildPoly(pts: LL[]): Poly {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]))
  return { pts, cum, total: cum[cum.length - 1] ?? 0 }
}

export interface Proj { idx: number; point: LL; dist: number; along: number }

/** Nearest point on segments [lo..hi] (segment i = pts[i]..pts[i+1]) using a local equirectangular projection. */
export function project(poly: Poly, p: LL, lo = 0, hi = poly.pts.length - 2): Proj | null {
  const n = poly.pts.length
  if (n < 2) return null
  lo = Math.max(0, lo); hi = Math.min(n - 2, hi)
  const kx = 111320 * Math.cos(rad(p[0])), ky = 110540
  let best: Proj | null = null
  for (let i = lo; i <= hi; i++) {
    const a = poly.pts[i], b = poly.pts[i + 1]
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky
    const bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    const cx = ax + t * dx, cy = ay + t * dy
    const dist = Math.hypot(cx, cy)
    if (!best || dist < best.dist) {
      best = { idx: i, dist, point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], along: poly.cum[i] + t * (poly.cum[i + 1] - poly.cum[i]) }
    }
  }
  return best
}

/** Index of the segment containing distance d along the polyline (metres). */
export function segIndexAt(poly: Poly, d: number): number {
  const n = poly.pts.length
  if (d <= 0) return 0
  let lo = 0, hi = n - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (poly.cum[mid] <= d) lo = mid; else hi = mid - 1
  }
  return Math.max(0, Math.min(n - 2, lo))
}

export function pointAt(poly: Poly, d: number): { point: LL; bearing: number } {
  const n = poly.pts.length
  if (n === 0) return { point: [0, 0], bearing: 0 }
  if (n === 1) return { point: poly.pts[0], bearing: 0 }
  const i = segIndexAt(poly, Math.max(0, Math.min(poly.total, d)))
  const a = poly.pts[i], b = poly.pts[i + 1]
  const seg = poly.cum[i + 1] - poly.cum[i]
  const t = seg > 0 ? Math.max(0, Math.min(1, (d - poly.cum[i]) / seg)) : 0
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: bearing(a, b) }
}

/** Shift a point sideways (to the left of heading) by metres. */
export function offsetLeft(p: LL, headingDeg: number, metres: number): LL {
  const th = rad(headingDeg - 90)
  return [p[0] + (Math.cos(th) * metres) / 110540, p[1] + (Math.sin(th) * metres) / (111320 * Math.cos(rad(p[0])))]
}

/** Split a polyline at distance `along` into [completed, remaining]. */
export function splitAt(poly: Poly, along: number): [LL[], LL[]] {
  if (poly.pts.length < 2) return [[], poly.pts]
  const i = segIndexAt(poly, along)
  const { point } = pointAt(poly, along)
  return [[...poly.pts.slice(0, i + 1), point], [point, ...poly.pts.slice(i + 1)]]
}

export function fmtDist(m: number): string {
  if (!isFinite(m)) return '-'
  if (m < 1000) return `${Math.max(0, Math.round(m / 10) * 10 || Math.round(m))} m`
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`
}
export function distParts(m: number): { value: string; unit: string } {
  if (m < 1000) return { value: String(Math.round(m / 10) * 10 || Math.round(m)), unit: 'm' }
  return { value: (m / 1000).toFixed(m < 10000 ? 2 : 1), unit: 'km' }
}
export function fmtDuration(s: number): string {
  const m = Math.max(0, Math.round(s / 60))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return `${h} h ${String(m % 60).padStart(2, '0')} min`
}
export function clock(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
export function ageText(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = Date.parse(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z')
  if (!isFinite(t)) return ''
  const m = Math.max(0, Math.round((Date.now() - t) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}
