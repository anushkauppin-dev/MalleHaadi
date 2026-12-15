import type { LL } from './routeData'

const R = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180
export const dist = (a: LL, b: LL) => {
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Cumulative length (m) at each vertex. */
export function cumulative(line: LL[]): number[] {
  const out = [0]
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + dist(line[i - 1], line[i]))
  return out
}

/** Point at fraction t (0..1) of the line length: the pulse and the progress marker follow the real geometry. */
export function along(line: LL[], cum: number[], t: number): LL {
  const target = Math.max(0, Math.min(1, t)) * cum[cum.length - 1]
  let i = 1
  while (i < cum.length - 1 && cum[i] < target) i++
  const seg = cum[i] - cum[i - 1] || 1, k = (target - cum[i - 1]) / seg
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * k, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * k]
}

/** Fraction of the line at which the vertex closest to `p` lies. */
export function fractionNear(line: LL[], cum: number[], p: LL): number {
  let best = 0, bd = Infinity
  line.forEach((v, i) => { const d = dist(v, p); if (d < bd) { bd = d; best = i } })
  return cum[best] / cum[cum.length - 1]
}

/** A geographic circle (radius in metres) as a polygon ring. */
export function circle(c: LL, r: number, n = 48): LL[] {
  const out: LL[] = []
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    out.push([c[0] + (r * Math.cos(a)) / (111320 * Math.cos(rad(c[1]))), c[1] + (r * Math.sin(a)) / 110574])
  }
  return out
}

export function bounds(...lines: LL[][]): [LL, LL] {
  const all = lines.flat()
  return [[Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))], [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))]]
}
