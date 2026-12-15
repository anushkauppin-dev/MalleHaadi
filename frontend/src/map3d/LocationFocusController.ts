import type { Map as MlMap } from 'maplibre-gl'
import { prefersReducedMotion } from '../map/motion'
import { mapActions, mapStore } from '../map/store'
import type { CameraMode, LonLat } from '../map/types'
import { setSnap, uiStore, type Snap } from '../workspace/ui'
import type { Padding } from './OrbitCameraController'
import { map3dActions } from './store'

/** The view the explorer starts from and Reset View returns to: close, tilted, a little off north so depth reads. */
export const HOME = { zoom: 16.7, pitch: 60, bearing: -25 }
const ZERO: Padding = { left: 0, right: 0, top: 0, bottom: 0 }

interface Snapshot { mode: CameraMode; lowPower: boolean; buildingsOn: boolean; snap: Snap; immersive: boolean; zoom: number; pitch: number; bearing: number }

/** Padding that keeps the selection centred in the part of the map the panels leave free. */
export const padding = (presentation: boolean): Padding => {
  if (presentation) return ZERO
  const i = mapStore.get().inset
  return { left: i.left, right: i.right, top: i.top, bottom: i.bottom }
}

/** Remembers the normal map, switches on terrain and buildings, and flies to the target. The returned function puts everything back. */
export function enterFocus(m: MlMap, at: LonLat, onArrive: () => void): () => void {
  const s = mapStore.get(), ui = uiStore.get()
  const snap: Snapshot = { mode: s.mode, lowPower: s.lowPower, buildingsOn: s.layers.buildings.on, snap: ui.snap, immersive: ui.immersive, zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() }
  if (s.lowPower) { mapActions.setLowPower(false); map3dActions.info({ notice: 'Low power mode is off while you explore in 3D. It comes back when you exit.' }) }
  mapActions.setLayer('buildings', { on: true })
  mapActions.setMode('terrain')
  setSnap('peek')

  const reduced = prefersReducedMotion()
  let cancelled = false
  const arrived = () => {
    if (cancelled) return
    const c = m.getCenter()
    if (m.isMoving() || Math.abs(c.lng - at[0]) > 2e-4 || Math.abs(c.lat - at[1]) > 2e-4) return
    m.off('moveend', arrived)
    map3dActions.info({ phase: 'ready' }); onArrive()
  }
  // the mode change starts its own pitch ease; start the fly one frame later so ours wins
  const t = window.setTimeout(() => {
    if (cancelled) return
    m.on('moveend', arrived)
    const opts = { center: at, ...HOME, padding: padding(false) }
    if (reduced) { m.jumpTo(opts); window.setTimeout(arrived, 0) }
    else m.flyTo({ ...opts, speed: 1.1, curve: 1.5, maxDuration: 4200, essential: false })
  }, 60)

  return () => {
    cancelled = true; window.clearTimeout(t); m.off('moveend', arrived)
    const cur = mapStore.get()
    if (!snap.buildingsOn) mapActions.setLayer('buildings', { on: false })
    if (snap.lowPower && !cur.lowPower) mapActions.setLowPower(true)
    mapActions.setMode(snap.mode)
    uiStore.set({ snap: snap.snap, immersive: snap.immersive })
    // keep the place centred (it is still selected) but bring back the camera the viewer had
    m.easeTo({ center: at, zoom: snap.zoom, pitch: snap.lowPower ? 0 : snap.pitch, bearing: snap.bearing, padding: ZERO, duration: reduced ? 0 : 1300 })
  }
}

/** Back to the starting view of the tour. */
export function resetView(m: MlMap, at: LonLat, presentation: boolean) {
  const reduced = prefersReducedMotion()
  const o = { center: at, ...HOME, padding: padding(presentation) }
  if (reduced) m.jumpTo(o); else m.easeTo({ ...o, duration: 1400 })
}
