import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CloudRain, Flag, MapPin, TriangleAlert, Users, X, type LucideIcon } from 'lucide-react'
import { AttributionControl, Map as MlMap, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
// bundled explicitly: MapLibre looks for its worker next to its own file, which does not exist after a production build
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import gsap from 'gsap'
import { along, bounds, circle, cumulative, fractionNear } from './geo'
import { landingStyle, tintBuildings } from './landingStyle'
import MapPanels from './MapPanels'
import { HISTORY_SITES, ROUTE_A, ROUTE_B, UNDERPASS, type LL } from './routeData'
import { hasWebGL } from '../webgl'

setWorkerUrl(workerUrl)

export type MapVariant = 'hero' | 'problem' | 'intelligence'
export interface IntelLayers { history: boolean; community: boolean; underpass: boolean; weather: boolean }

const EMERALD = '#0FA77B', TURQ = '#2BC4C0', CORAL = '#F0644E', SKY = '#3B9DD8', RAIN = '#4FA9E6', VIOLET = '#8E7BE0', AMBER = '#E0A800'
// Do not let a slow frame (software rendering, background tab) make GSAP skip animation time.
gsap.ticker.lagSmoothing(0)

const A = ROUTE_A.coords, B = ROUTE_B.coords
const CUM_A = cumulative(A)
const FLOOD_AT = fractionNear(A, CUM_A, UNDERPASS)
const RAIN_CELL = circle([77.5895, 12.9774], 520)
const COMMUNITY: LL[] = [[77.5871, 12.9751], [77.5838, 12.9728], [77.5898, 12.9778]]
// the sample hazard report sits next to the route, not on top of it
const REPORT_AT: LL = [77.5874, 12.9757]
const mix = (a: string, b: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b)
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`
}

interface Mk { id: string; Icon: LucideIcon; color: string; at: LL; title: string; lines: string[]; below?: boolean; on: (c: Ctx) => boolean; delay: number }
interface Ctx { variant: MapVariant; step: number; layers: IntelLayers }
const MARKERS: Mk[] = [
  { id: 'start', Icon: MapPin, color: '#12A36E', at: A[0], title: 'Start', lines: ['The sample origin of this illustrated trip.'], on: () => true, delay: 2.4 },
  { id: 'end', Icon: Flag, color: CORAL, at: A[A.length - 1], title: 'Destination', lines: ['The sample destination. MalleHaadi compares the eligible routes to here.'], below: true, on: () => true, delay: 2.6 },
  { id: 'weather', Icon: CloudRain, color: RAIN, at: [77.5878, 12.9780], title: 'Moderate rain', lines: ['Rain probability: 75%', 'A forecast covers a grid cell several kilometres wide. It is not rain measured on your street.'], on: (c) => c.variant === 'hero' || (c.variant === 'problem' && c.step >= 1) || (c.variant === 'intelligence' && c.layers.weather), delay: 3.0 },
  { id: 'underpass', Icon: TriangleAlert, color: CORAL, at: UNDERPASS, title: 'Underpass alert', lines: ['KR Circle underpass is on record as flood-prone', 'Sample alert: a recent obstruction report. History is context, not proof of flooding now.'], below: true, on: (c) => c.variant === 'hero' || (c.variant === 'problem' && c.step >= 2) || (c.variant === 'intelligence' && c.layers.underpass), delay: 3.3 },
  { id: 'community', Icon: Users, color: AMBER, at: REPORT_AT, title: 'Community report', lines: ['Water accumulation reported', 'Unverified until other people agree, and it expires with time.'], on: (c) => c.variant === 'hero' || (c.variant === 'problem' && c.step >= 2), delay: 3.6 },
]

/** Fraction-based gradient: draws the line up to `p`, tinting a stretch around the underpass as `flood` rises. */
function gradient(p: number, c0: string, c1: string, flood = 0, at = 0): unknown {
  const clear = 'rgba(0,0,0,0)'
  const stops: [number, string][] = []
  // full coral within 0.07 of the underpass (about 80 m), easing back to the route colour by 0.13
  const w = (t: number) => { const d = Math.abs(t - at); return d <= 0.07 ? 1 : d >= 0.13 ? 0 : 1 - (d - 0.07) / 0.06 }
  const col = (t: number) => (flood > 0.01 && w(t) > 0 ? mix(mix(c0, c1, t), CORAL, flood * w(t)) : mix(c0, c1, t))
  const N = 80
  for (let i = 0; i <= N; i++) { const t = i / N; if (t <= p) stops.push([t, col(t)]) }
  if (p >= 0.999) return ['interpolate', ['linear'], ['line-progress'], ...stops.flatMap(([t, c]) => [t === 0 ? 0 : t, c])]
  if (p <= 0.004) return ['interpolate', ['linear'], ['line-progress'], 0, clear, 1, clear]
  const last = stops[stops.length - 1] ?? [0, col(0)]
  return ['interpolate', ['linear'], ['line-progress'], ...stops.slice(0, -1).flatMap(([t, c]) => [t, c]), last[0], last[1], Math.min(0.9995, Math.max(last[0] + 0.0005, p)), clear, 1, clear]
}

const fc = (features: unknown[] = []) => ({ type: 'FeatureCollection', features }) as never
const line = (c: LL[]) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })
const poly = (r: LL[], props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [r] } })
const pt = (c: LL, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } })
const small = () => innerWidth < 768

interface Props { variant: MapVariant; reduced: boolean; step?: number; layers?: IntelLayers; className?: string; label: string; onFail?: () => void }

/** A real MapLibre map (OpenStreetMap data through the same tile server as the product) with one illustrated sample trip on top.
 *  The route follows real road geometry. Nothing on it is live: panels and markers say so. */
export default function LandingMap({ variant, reduced, step = 0, layers = { history: true, community: true, underpass: true, weather: true }, className, label, onFail }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const prog = useRef<HTMLElement | null>(null)
  const story = useRef({ draw: reduced ? 1 : 0, rain: variant === 'hero' || variant === 'intelligence' ? 1 : 0, flood: variant === 'hero' ? 0.0 : 0, detour: 0 })
  const live = useRef({ step, layers })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const els = useMemo(() => Object.fromEntries(MARKERS.map((m) => { const e = document.createElement('div'); e.className = 'mh-gm'; return [m.id, e] })) as Record<string, HTMLDivElement>, [])
  live.current = { step, layers }
  const ctx: Ctx = { variant, step, layers }
  const eff = (variant === 'hero' ? 99 : step)

  useEffect(() => {
    if (!hasWebGL()) { setFailed(true); onFail?.(); return }
    const el = host.current!
    const lite = small()
    let m: MlMap
    try {
      m = new MlMap({
        container: el, style: landingStyle(), center: [77.5895, 12.9738], zoom: 13.6, pitch: 0, bearing: 0, minZoom: 11, maxZoom: 18,
        attributionControl: false, pixelRatio: lite ? 1 : undefined, fadeDuration: 150, canvasContextAttributes: { antialias: !lite },
        interactive: !lite, scrollZoom: false, doubleClickZoom: false, keyboard: false, dragRotate: false, touchZoomRotate: false, touchPitch: false,
      })
    } catch { setFailed(true); onFail?.(); return }
    mapRef.current = m
    if (import.meta.env.DEV) { const w = window as unknown as { __mhMaps?: Record<string, MlMap> }; (w.__mhMaps ??= {})[variant] = m }
    m.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const dead = setTimeout(() => { if (!m.loaded()) { setFailed(true); onFail?.() } }, 14000)
    m.on('error', (e) => { if (/Failed to fetch|NetworkError|AJAXError|Load failed/i.test(String(e.error?.message ?? '')) && !m.loaded()) { /* tiles may still arrive; the timer decides */ } })

    let inView = true, raf = 0, stopped = false
    const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting }, { rootMargin: '80px' })
    io.observe(wrap.current!)
    let userMoved = false
    m.on('dragstart', () => { userMoved = true })

    const fit = (pitch: number, bearing: number, duration: number, pts: LL[] = [...A, ...(variant === 'hero' ? [] : [])], pad?: number) => {
      const [sw, ne] = bounds(pts)
      const w = el.clientWidth, h = el.clientHeight
      const px = pad ?? Math.round(Math.min(w, h) * 0.13)
      // full-bleed hero: keep the route in the free part of the screen, clear of the copy (left) or headline (top on phones)
      const hero = variant === 'hero'
      const padding = hero && w > 900 ? { top: 130, bottom: 110, left: Math.round(w * 0.46), right: Math.min(300, Math.round(w * 0.22)) }
        : hero ? { top: Math.round(h * 0.68), bottom: 100, left: 24, right: 120 }
        : { top: px + 12, bottom: px + 10, left: px, right: px }
      m.fitBounds([sw, ne], { padding, pitch, bearing, duration, maxZoom: 16.4, easing: (t) => 1 - Math.pow(1 - t, 3) })
    }
    const pitch = lite ? 0 : variant === 'hero' ? 42 : 34
    const bearing = lite ? 0 : variant === 'hero' ? -16 : -10

    m.once('load', () => {
      if (stopped) return
      clearTimeout(dead)
      if (lite) for (const id of ['buildings-3d-mapped', 'buildings-3d-uniform']) m.getLayer(id) && m.setLayoutProperty(id, 'visibility', 'none')
      tintBuildings(m)
      const before = m.getStyle().layers.find((l) => l.type === 'symbol')?.id
      const add = (l: Record<string, unknown>) => m.addLayer(l as never, before)
      m.addSource('hist', { type: 'geojson', data: fc(HISTORY_SITES.map((s) => poly(circle(s.at, 230), { name: s.name }))) })
      m.addSource('hist-pts', { type: 'geojson', data: fc(HISTORY_SITES.map((s) => pt(s.at, { name: s.name }))) })
      m.addSource('rain', { type: 'geojson', data: fc([poly(RAIN_CELL)]) })
      m.addSource('community', { type: 'geojson', data: fc(COMMUNITY.map((c) => pt(c))) })
      m.addSource('a', { type: 'geojson', lineMetrics: true, data: fc([line(A)]) })
      m.addSource('b', { type: 'geojson', lineMetrics: true, data: fc([line(B)]) })
      m.addSource('pulse', { type: 'geojson', data: fc([pt(A[0])]) })
      add({ id: 'rain-fill', type: 'fill', source: 'rain', paint: { 'fill-color': RAIN, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 900 } } })
      add({ id: 'rain-line', type: 'line', source: 'rain', paint: { 'line-color': RAIN, 'line-width': 1.4, 'line-dasharray': [3, 3], 'line-opacity': 0 } })
      add({ id: 'hist-fill', type: 'fill', source: 'hist', paint: { 'fill-color': VIOLET, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 700 } } })
      add({ id: 'hist-line', type: 'line', source: 'hist', paint: { 'line-color': VIOLET, 'line-width': 1.6, 'line-opacity': 0, 'line-opacity-transition': { duration: 700 } } })
      add({ id: 'comm-ring', type: 'circle', source: 'community', paint: { 'circle-radius': 14, 'circle-color': AMBER, 'circle-opacity': 0, 'circle-stroke-color': AMBER, 'circle-stroke-width': 1.6, 'circle-stroke-opacity': 0 } })
      add({ id: 'comm-dot', type: 'circle', source: 'community', paint: { 'circle-radius': 5, 'circle-color': AMBER, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2, 'circle-opacity': 0, 'circle-stroke-opacity': 0, 'circle-opacity-transition': { duration: 500 }, 'circle-stroke-opacity-transition': { duration: 500 } } })
      const width = ['interpolate', ['linear'], ['zoom'], 12, 3, 15, 6, 17, 10]
      for (const [id, color] of [['b', SKY], ['a', EMERALD]] as const) {
        add({ id: `${id}-case`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 15, 10, 17, 15], 'line-opacity': 0 } })
        add({ id: `${id}-line`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': width, 'line-color': color, 'line-gradient': gradient(0, color, color) } })
      }
      add({ id: 'pulse-halo', type: 'circle', source: 'pulse', paint: { 'circle-radius': 10, 'circle-color': TURQ, 'circle-opacity': 0, 'circle-blur': 0.5 } })
      add({ id: 'pulse-dot', type: 'circle', source: 'pulse', paint: { 'circle-radius': 5.5, 'circle-color': '#FFFFFF', 'circle-stroke-color': EMERALD, 'circle-stroke-width': 2.5, 'circle-opacity': 0, 'circle-stroke-opacity': 0 } })
      m.addLayer({ id: 'hist-label', type: 'symbol', source: 'hist-pts', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 11.5, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#5B49B5', 'text-halo-color': '#fff', 'text-halo-width': 1.6, 'text-opacity': 0, 'text-opacity-transition': { duration: 700 } } } as never)

      // ---------- apply the story / layers to the map (called from GSAP ticks and prop changes) ----------
      const st = story.current
      const paintRoutes = () => {
        const ctxNow = live.current
        const flood = variant === 'problem' ? st.flood : variant === 'hero' ? 1 : 0
        const aOn = 1
        if (m.getLayer('a-line')) {
          m.setPaintProperty('a-line', 'line-gradient', gradient(st.draw * aOn, TURQ, EMERALD, variant === 'hero' ? 0.0 : flood, FLOOD_AT) as never)
          m.setPaintProperty('a-case', 'line-opacity', st.draw > 0.01 ? 0.92 : 0)
        }
        const bP = variant === 'problem' ? st.detour : 0
        m.setPaintProperty('b-line', 'line-gradient', gradient(bP, '#5BC0EB', SKY) as never)
        m.setPaintProperty('b-case', 'line-opacity', bP > 0.01 ? 0.9 : 0)
        void ctxNow
      }
      const paintLayers = () => {
        const L = live.current.layers, v = variant
        const rainOn = v === 'hero' ? 1 : v === 'problem' ? story.current.rain : L.weather ? 1 : 0
        m.setPaintProperty('rain-fill', 'fill-opacity', 0.2 * rainOn); m.setPaintProperty('rain-line', 'line-opacity', 0.7 * rainOn)
        const hist = v === 'intelligence' && L.history ? 1 : 0
        m.setPaintProperty('hist-fill', 'fill-opacity', 0.24 * hist); m.setPaintProperty('hist-line', 'line-opacity', 0.85 * hist); m.setPaintProperty('hist-label', 'text-opacity', hist)
        const comm = v === 'intelligence' && L.community ? 1 : 0
        m.setPaintProperty('comm-dot', 'circle-opacity', comm); m.setPaintProperty('comm-dot', 'circle-stroke-opacity', comm)
      }
      paintLayers(); paintRoutes()
      ;(m as unknown as { __mh: unknown }).__mh = { paintLayers, paintRoutes }

      // ---------- entrance ----------
      const finalView = () => fit(pitch, bearing, 0)
      if (reduced) { st.draw = 1; finalView(); paintRoutes(); setReady(true) }
      else {
        fit(0, 0, 0); m.setZoom(m.getZoom() - 0.8)
        setReady(true)
        fit(pitch, bearing, variant === 'hero' ? 2800 : 1400)
        if (variant === 'hero') gsap.to(st, { draw: 1, duration: 2.8, delay: 1.1, ease: 'power2.inOut', onUpdate: paintRoutes })
        else { st.draw = 1; paintRoutes() }
      }

      // ---------- pulse, drift (hero only), community rings ----------
      const t0 = performance.now()
      let last = 0
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame)
        if (!inView || document.hidden || now - last < 33) return
        last = now
        const t = (now - t0) / 1000
        if (!reduced && st.draw > 0.98) {
          const k = (t * 0.075) % 1.25                    // a pulse every ~16 s, brief pause at the end
          const pk = Math.min(1, k)
          if (variant !== 'problem' || live.current.step < 99) {
            const p = along(A, CUM_A, pk)
            ;(m.getSource('pulse') as GeoJSONSource).setData(fc([pt(p)]))
            const vis = k < 1 ? 1 : 0
            m.setPaintProperty('pulse-dot', 'circle-opacity', vis); m.setPaintProperty('pulse-dot', 'circle-stroke-opacity', vis)
            m.setPaintProperty('pulse-halo', 'circle-opacity', vis * (0.25 + 0.15 * Math.sin(t * 4))); m.setPaintProperty('pulse-halo', 'circle-radius', 11 + 3 * Math.sin(t * 4))
            if (prog.current) prog.current.style.setProperty('--p', String(pk))
            if (prog.current) prog.current.dataset.km = `${((pk * ROUTE_A.distance_m) / 1000).toFixed(1)}`
          }
          if (variant === 'intelligence' && live.current.layers.community) {
            const ph = (t % 2.4) / 2.4
            m.setPaintProperty('comm-ring', 'circle-radius', 7 + 14 * ph); m.setPaintProperty('comm-ring', 'circle-stroke-opacity', 0.8 * (1 - ph)); m.setPaintProperty('comm-ring', 'circle-opacity', 0.12 * (1 - ph))
          }
        }
        if (variant === 'hero' && !reduced && !lite && !userMoved && st.draw > 0.98 && !m.isMoving()) {
          m.jumpTo({ bearing: bearing + 3 * Math.sin(t / 7), pitch: pitch + 1.6 * Math.sin(t / 9 + 1) })
        }
      }
      raf = requestAnimationFrame(frame)
    })

    // hover on the route: a thicker line and a pointer, nothing that moves the camera
    const over = () => { if (!lite) m.getCanvas().style.cursor = 'pointer'; m.setPaintProperty('a-line', 'line-width', ['interpolate', ['linear'], ['zoom'], 12, 4, 15, 8, 17, 12]) }
    const out = () => { m.getCanvas().style.cursor = ''; m.setPaintProperty('a-line', 'line-width', ['interpolate', ['linear'], ['zoom'], 12, 3, 15, 6, 17, 10]) }
    m.on('mouseenter', 'a-line', over); m.on('mouseleave', 'a-line', out)

    const markers = MARKERS.map((mk) => new Marker({ element: els[mk.id], anchor: 'center' }).setLngLat(mk.at).addTo(m))
    const onResize = () => { if (!userMoved && !m.isMoving()) fit(pitch, bearing, 0) }
    const ro = new ResizeObserver(onResize)
    ro.observe(el)
    return () => { stopped = true; clearTimeout(dead); cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); gsap.killTweensOf(story.current); markers.forEach((x) => x.remove()); m.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant, reduced])

  // scroll story (problem): tween the story values and move the camera
  useEffect(() => {
    const m = mapRef.current as (MlMap & { __mh?: { paintLayers: () => void; paintRoutes: () => void } }) | null
    if (!m || !ready || variant !== 'problem' || !m.__mh) return
    const st = story.current
    const to = { rain: step >= 1 ? 1 : 0, flood: step >= 2 ? 1 : 0, detour: step >= 3 ? 1 : 0 }
    const run = (k: 'rain' | 'flood' | 'detour') => gsap.to(st, { [k]: to[k], duration: reduced ? 0 : 1.1, ease: 'power2.inOut', overwrite: 'auto', onUpdate: () => { m.__mh!.paintLayers(); m.__mh!.paintRoutes() } })
    run('rain'); run('flood'); run('detour')
    if (!reduced && !small()) {
      const [sw, ne] = step === 2 ? bounds([[UNDERPASS[0] - 0.0022, UNDERPASS[1] - 0.0016], [UNDERPASS[0] + 0.0022, UNDERPASS[1] + 0.0016]]) : step === 3 ? bounds([...A, ...B]) : bounds(A)
      const w = host.current?.clientWidth ?? 600, pad = Math.round(w * 0.1)
      m.fitBounds([sw, ne], { padding: pad + 10, pitch: step === 2 ? 46 : 34, bearing: step === 2 ? -22 : -10, duration: 1600, maxZoom: 17 })
    }
  }, [step, ready, variant, reduced])

  // intelligence layers
  useEffect(() => {
    const m = mapRef.current as (MlMap & { __mh?: { paintLayers: () => void } }) | null
    if (m?.__mh) m.__mh.paintLayers()
  }, [layers, ready])

  // sequential marker entrance + visibility
  useEffect(() => {
    for (const mk of MARKERS) {
      const e = els[mk.id]
      const on = mk.on(ctx)
      e.style.setProperty('--d', `${reduced || variant !== 'hero' ? 0 : mk.delay + 0.2}s`)
      e.dataset.on = ready && on ? '1' : '0'
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step, layers, variant, reduced])

  if (failed) return <Unavailable variant={variant} className={className} />
  return (
    <div ref={wrap} className={`mh-map ${className ?? ''}`} data-variant={variant} data-ready={ready ? '1' : '0'}>
      <div ref={host} className="mh-map-gl" role="img" aria-label={label} />
      <div className="mh-map-vignette" aria-hidden />
      {MARKERS.map((mk) => createPortal(
        <MarkerBody mk={mk} open={open === mk.id} onToggle={() => setOpen(open === mk.id ? null : mk.id)} />, els[mk.id], mk.id))}
      <MapPanels variant={variant} step={eff} ready={ready} reduced={reduced} progRef={(e) => { prog.current = e }} />
      <style>{`.mh-gm[data-on='0']{display:none}`}</style>
    </div>
  )
}

function MarkerBody({ mk, open, onToggle }: { mk: Mk; open: boolean; onToggle: () => void }) {
  const Icon = mk.Icon
  return (
    <div className="mh-marker" style={{ ['--c' as string]: mk.color }}>
      <span className="mh-marker-pulse" aria-hidden />
      <button type="button" className="mh-marker-btn" aria-label={`${mk.title}. Sample marker`} aria-expanded={open} onClick={onToggle}>
        <Icon size={15} strokeWidth={2.4} aria-hidden />
      </button>
      <span className="mh-marker-tip" aria-hidden>{mk.title}</span>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label={mk.title} className={`mh-panel ${mk.below ? 'mh-panel-below' : ''}`}
            initial={{ opacity: 0, y: mk.below ? -8 : 8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}>
            <button type="button" className="mh-panel-x" aria-label="Close" onClick={onToggle}><X size={14} aria-hidden /></button>
            <p className="mh-panel-title"><span style={{ background: mk.color }} className="mh-dot" aria-hidden />{mk.title}</p>
            {mk.lines.map((l, i) => <p key={i} className={i === 0 && mk.lines.length > 1 ? 'mh-panel-lead' : 'mh-panel-body'}>{l}</p>)}
            <p className="mh-panel-sample">Illustrative sample, not live data</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Shown when WebGL or the map tiles are not available. Plain, honest, and the page still works. */
function Unavailable({ variant, className }: { variant: MapVariant; className?: string }): ReactNode {
  return (
    <div className={`mh-map mh-map-off ${className ?? ''}`} data-variant={variant} role="img" aria-label="The map preview is unavailable">
      <div className="mh-map-off-in"><MapPin size={22} aria-hidden /><b>Map preview unavailable</b><span>This browser cannot draw the map, or the map tiles could not be loaded. Everything else on the page still works.</span></div>
    </div>
  )
}
