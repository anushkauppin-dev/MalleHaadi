import { LngLatBounds } from 'maplibre-gl'
import { getMap, mapReady } from './instance'
import { prefersReducedMotion } from './motion'
import { mapStore } from './store'
import type { CameraMode, LonLat } from './types'

export const PITCH: Record<CameraMode, number> = { '2d': 0, '3d': 50, terrain: 62 }
const dur = (ms: number) => (prefersReducedMotion() ? 0 : ms)
const ease = (t: number) => 1 - Math.pow(1 - t, 3)

/** Offset that centres a point in the part of the map not covered by panels. */
const offset = (): [number, number] => { const i = mapStore.get().inset; return [(i.left - i.right) / 2, (i.top - i.bottom) / 2] }

/** Keeps a tilt the user chose, but finishes one that another camera move would otherwise cut short. */
const pitchFor = (current: number) => { const s = mapStore.get(); return s.pick || s.mode === '2d' ? 0 : current < 25 ? PITCH[s.mode] : current }

export async function flyTo(at: LonLat, zoom?: number) {
  const m = await mapReady
  if (!m) return
  const z = zoom ?? Math.max(m.getZoom(), 15.2)
  if (prefersReducedMotion()) { m.jumpTo({ center: at, zoom: z, pitch: pitchFor(m.getPitch()) }); m.panBy([-offset()[0], -offset()[1]], { duration: 0 }); return }
  m.flyTo({ center: at, zoom: z, pitch: pitchFor(m.getPitch()), offset: offset(), speed: 1.5, curve: 1.35, maxDuration: 2200, easing: ease })
}

export async function fitTo(points: LonLat[], opts: { maxZoom?: number; duration?: number } = {}) {
  const m = await mapReady
  if (!m || !points.length) return
  const b = new LngLatBounds(points[0], points[0])
  points.forEach((p) => b.extend(p))
  const i = mapStore.get().inset
  const { clientWidth: w, clientHeight: h } = m.getContainer()
  // a panel that leaves almost no map must not push the fit into an impossible box
  const pad = { left: i.left + 48, right: i.right + 48, top: i.top + 40, bottom: i.bottom + 36 }
  const kx = Math.min(1, (w - 90) / (pad.left + pad.right)), ky = Math.min(1, (h - 90) / (pad.top + pad.bottom))
  const padding = { left: pad.left * kx, right: pad.right * kx, top: pad.top * ky, bottom: pad.bottom * ky }
  const fit = (maxZoom: number, duration: number, left: number) => {
    m.fitBounds(b, { padding, maxZoom, duration, pitch: pitchFor(m.getPitch()), bearing: m.getBearing(), easing: ease })
    // fitBounds sizes the box as if the camera were flat; a tilted camera magnifies the near edge, so check where the points really landed
    if (left > 0) m.once('moveend', () => {
      const xs = points.map((p) => m.project(p))
      const need = Math.max((Math.max(...xs.map((q) => q.x)) - Math.min(...xs.map((q) => q.x))) / Math.max(1, w - padding.left - padding.right),
        (Math.max(...xs.map((q) => q.y)) - Math.min(...xs.map((q) => q.y))) / Math.max(1, h - padding.top - padding.bottom))
      const out = xs.some((q) => q.x < padding.left - 2 || q.x > w - padding.right + 2 || q.y < padding.top - 2 || q.y > h - padding.bottom + 2)
      if (out) fit(Math.min(maxZoom, m.getZoom()) - Math.log2(Math.max(need, 1)) - 0.08, 0, left - 1)
    })
  }
  fit(opts.maxZoom ?? 16, dur(opts.duration ?? 1100), 2)
}

export async function tilt(pitch: number) { const m = await mapReady; m?.easeTo({ pitch, duration: dur(650), easing: ease }) }
export const zoomBy = (d: number) => { const m = getMap(); m?.easeTo({ zoom: m.getZoom() + d, duration: dur(260) }) }
export const resetNorth = () => getMap()?.easeTo({ bearing: 0, duration: dur(500), easing: ease })
export async function follow(at: LonLat, bearing: number | null) {
  const m = await mapReady
  m?.easeTo({ center: at, offset: offset(), zoom: Math.max(m.getZoom(), 16.8), ...(bearing == null || mapStore.get().mode === '2d' ? {} : { bearing }), duration: dur(600), easing: (t) => t })
}
