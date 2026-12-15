import { AttributionControl, LngLatBounds, Map as MlMap, ScaleControl, setWorkerUrl } from 'maplibre-gl'
// bundled explicitly: MapLibre looks for its worker next to its own file, which does not exist after a production build
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildBaseStyle } from './baseStyle'
import { addIcons } from './icons'
import { bindInteraction } from './interaction'
import { addOverlays } from './overlays'
import { mapStore } from './store'
import { startSync } from './sync'

setWorkerUrl(workerUrl)

declare global { interface Window { __rrMap?: MlMap; __rrMapInstances?: number } }

/** One map for the whole app. It lives outside React: pages never own it, so navigation, StrictMode and re-renders cannot recreate it. */
let map: MlMap | null = null
let host: HTMLDivElement | null = null

export const getMap = () => map
/** resolves once overlays exist; null when WebGL is missing */
let readyResolve: (m: MlMap | null) => void
export const mapReady = new Promise<MlMap | null>((r) => { readyResolve = r })

function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') ?? c.getContext('webgl')) } catch { return false }
}

export function mountMap(into: HTMLElement): () => void {
  if (host) { into.appendChild(host); map?.resize(); return () => host?.remove() }
  if (!webglAvailable()) { mapStore.set({ status: 'unavailable' }); readyResolve(null); return () => {} }
  host = document.createElement('div')
  host.className = 'h-full w-full'
  into.appendChild(host)
  const s = mapStore.get()
  try {
    map = new MlMap({
      container: host, style: buildBaseStyle(), center: [77.594, 12.972], zoom: 11.6, pitch: s.mode === '2d' ? 0 : 50, bearing: 0,
      minZoom: 8.5, maxZoom: 19, maxPitch: 72, maxBounds: new LngLatBounds([76.9, 12.35], [78.3, 13.65]), attributionControl: false,
      pixelRatio: s.lowPower ? 1 : undefined, fadeDuration: 180, canvasContextAttributes: { antialias: !s.lowPower },
    })
  } catch {
    mapStore.set({ status: 'unavailable' }); readyResolve(null); host.remove(); host = null
    return () => {}
  }
  window.__rrMapInstances = (window.__rrMapInstances ?? 0) + 1
  if (import.meta.env.DEV || import.meta.env.VITE_E2E === '1') window.__rrMap = map   // test hook
  const m = map
  m.getCanvas().setAttribute('aria-label', 'Map of Bengaluru. Arrow keys pan, plus and minus zoom, shift with arrow keys rotates and tilts.')
  m.addControl(new AttributionControl({ compact: false, customAttribution: 'Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>' }), 'bottom-right')
  m.addControl(new ScaleControl({ maxWidth: 90 }), 'bottom-right')
  m.on('error', (e) => {
    const msg = String(e.error?.message ?? '')
    if (/Failed to fetch|NetworkError|AJAXError|Load failed/i.test(msg)) mapStore.set({ tileError: 'Map tiles are not loading. The tile server may be offline.' })
  })
  m.on('data', (e) => { if (e.dataType === 'source' && 'tile' in e && e.tile && mapStore.get().tileError) mapStore.set({ tileError: null }) })
  const start = async () => {
    await addIcons(m)
    addOverlays(m)
    startSync(m)
    bindInteraction(m)
    mapStore.set({ status: 'ready', zoom: m.getZoom(), bearing: m.getBearing() })
    readyResolve(m)
  }
  if (m.isStyleLoaded()) void start(); else m.once('style.load', () => void start())
  return () => host?.remove()
}

// a hot update here would leave two maps alive, so reload instead
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())
