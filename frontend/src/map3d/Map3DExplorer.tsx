import { useEffect, useRef, useState } from 'react'
import { Marker } from 'maplibre-gl'
import { Info } from 'lucide-react'
import { TERRAIN_EXAGGERATION } from '../map/baseStyle'
import { mapReady } from '../map/instance'
import { prefersReducedMotion } from '../map/motion'
import { useIsDesktop } from '../hooks/useMedia'
import { useMap } from '../map/store'
import { PANEL_W } from '../workspace/Panel'
import { uiStore } from '../workspace/ui'
import { mountBuildingLayer } from './BuildingLayer3D'
import { enterFocus, padding, resetView } from './LocationFocusController'
import { OrbitCameraController } from './OrbitCameraController'
import PresentationMode, { usePresentationIdle } from './PresentationMode'
import { map3dActions, map3dStore, useMap3d } from './store'
import { checkTerrain } from './TerrainLayer3D'
import TourControls from './TourControls'

const DEG_PER_SEC = 6

/** The 3D exploration mode. Mounted only while active; everything it changes is undone when it unmounts. */
export default function Map3DExplorer() {
  const target = useMap3d((s) => s.target)
  const presentation = useMap3d((s) => s.presentation)
  const orbit = useRef<OrbitCameraController | null>(null)
  const idle = usePresentationIdle(presentation)
  const at = target?.at[0] === undefined ? null : target.at
  const key = at ? `${at[0].toFixed(5)},${at[1].toFixed(5)}` : ''

  useEffect(() => {
    if (!at) return
    let dead = false
    const undo: (() => void)[] = []
    void mapReady.then((m) => {
      if (dead || !m) { if (!m) map3dActions.exit(); return }
      const reduced = prefersReducedMotion()
      const ctl = new OrbitCameraController(m, {
        target: () => map3dStore.get().target?.at ?? at, padding: () => padding(map3dStore.get().presentation), degPerSec: DEG_PER_SEC, reduced,
        loop: () => map3dStore.get().presentation,
        onPause: () => map3dActions.setPlaying(false), onComplete: () => map3dActions.setPlaying(false),
      })
      orbit.current = ctl
      undo.push(() => { ctl.dispose(); orbit.current = null })
      undo.push(mountBuildingLayer(m, at))
      undo.push(checkTerrain(m, at))
      // a small label on the place itself
      const el = document.createElement('div')
      el.className = 'pointer-events-none rounded-full bg-white px-2.5 py-1 text-[12px] font-bold text-ink shadow-float ring-2 ring-brand-500'
      el.textContent = map3dStore.get().target?.name ?? 'Selected place'
      const mk = new Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat(at).addTo(m)
      undo.push(() => mk.remove())
      // the elevation probe and tile loads can need a moment; the first-arrival hook starts nothing by itself (the viewer presses Play)
      undo.push(enterFocus(m, at, () => { /* arrived: info.phase is set by the controller */ }))
    })
    return () => { dead = true; undo.reverse().forEach((f) => f()); uiStore.set({ immersive: false }) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // presentation: hide the shell's panels, enter fullscreen when allowed, and start the orbit
  useEffect(() => {
    if (!at) return
    const m = orbit.current
    if (presentation) {
      uiStore.set({ immersive: true })
      void document.documentElement.requestFullscreen?.().catch(() => {})
      mapReady.then((mm) => { if (mm && at) mm.easeTo({ padding: padding(true), duration: prefersReducedMotion() ? 0 : 600 }) })
      if (!prefersReducedMotion() && map3dStore.get().info.phase === 'ready') { m?.start(); map3dActions.setPlaying(true) }
    } else {
      uiStore.set({ immersive: false })
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [presentation]) // eslint-disable-line react-hooks/exhaustive-deps

  // leaving browser fullscreen by Escape also leaves presentation
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement && map3dStore.get().presentation) map3dActions.setPresentation(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && map3dStore.get().presentation) map3dActions.setPresentation(false) }
    document.addEventListener('fullscreenchange', f); window.addEventListener('keydown', k)
    return () => { document.removeEventListener('fullscreenchange', f); window.removeEventListener('keydown', k) }
  }, [])

  if (!target) return null
  const play = () => { orbit.current?.start(); map3dActions.setPlaying(true) }
  const pause = () => { orbit.current?.pause(); map3dActions.setPlaying(false) }
  const nudge = (d: number) => { pause(); void mapReady.then((m) => m?.easeTo({ bearing: m.getBearing() + d, center: target.at, padding: padding(presentation), duration: prefersReducedMotion() ? 0 : 450 })) }
  const reset = () => { pause(); void mapReady.then((m) => m && resetView(m, target.at, presentation)) }
  return (
    <>
      {presentation && <PresentationMode name={target.name} idle={idle} />}
      <TourControls onPlay={play} onPause={pause} onReset={reset} onNudge={nudge} onExit={map3dActions.exit} hidden={presentation && idle} />
      {!presentation && <DataNote />}
    </>
  )
}

/** What the picture is made of, said plainly. */
function DataNote() {
  const info = useMap3d((s) => s.info)
  const blocks = useMap3d((s) => s.blocks)
  const desktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  const [mode, low] = useMap((s) => [s.mode, s.lowPower] as const)
  const { buildings, mapped } = info
  const lines: string[] = []
  if (info.phase === 'flying') lines.push('Flying to the place…')
  else {
    if (buildings === 0) lines.push('No building outlines in the map data here. Showing the map without buildings.')
    else if (buildings != null) lines.push(mapped ? `About ${buildings} buildings in view. ${mapped} have a mapped height and are drawn as volumes; the rest are flat outlines.` : `About ${buildings} buildings in view. None has a mapped height, so they are flat outlines.`)
    lines.push(info.terrain === 'on' ? `Terrain: ground about ${info.groundM} m, height stretched ${TERRAIN_EXAGGERATION}x.` : info.terrain === 'none' ? 'No terrain data here. Showing a flat map.' : 'Checking terrain…')
    lines.push(info.area === 'campus' ? `Green area: the ${info.areaKind} boundary in OpenStreetMap.` : info.area === 'approx' ? 'Dashed ring: approximate area only. No campus boundary in the map data.' : 'Looking for a campus boundary…')
  }
  if (info.notice) lines.push(info.notice)
  return (
    <div className="pointer-events-none absolute z-[14] w-[min(330px,calc(100%-24px))]" style={{ left: desktop ? PANEL_W + 24 : 12, top: desktop ? 72 : 112 }}>
      {!desktop && !open && (
        <button type="button" onClick={() => setOpen(true)} className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-white/70 bg-white/95 px-3 text-[12px] font-semibold shadow-float" aria-expanded={false}><Info size={13} aria-hidden />3D from map data{buildings != null && mapped != null ? `: ${mapped} of ~${buildings} heights mapped` : ''}</button>
      )}
      {(desktop || open) && <div className="pointer-events-auto rounded-[14px] border border-white/70 bg-white/95 p-3 text-[12px] leading-snug text-ink-soft shadow-float backdrop-blur">
        <p className="mb-1 flex items-center gap-1.5 font-display text-[12.5px] font-bold text-ink"><Info size={13} aria-hidden />3D from map data</p>
        <ul className="space-y-1">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="mt-1.5 text-[11px]">OpenStreetMap buildings, not a digital twin. Many heights are missing.</p>
        {info.phase === 'ready' && (buildings ?? 0) > 0 && (
          <label className="mt-2 flex cursor-pointer items-start gap-2 text-[11.5px]"><input type="checkbox" checked={blocks} onChange={(e) => map3dActions.setBlocks(e.target.checked)} className="mt-0.5" /><span>Show estimated blocks for buildings without a height (a guess, not real heights)</span></label>
        )}
        {mode !== 'terrain' && !low && <p className="mt-1 text-[11px]">View is no longer Terrain, so ground height is flat.</p>}
        {!desktop && <button type="button" onClick={() => setOpen(false)} className="mt-2 text-[12px] font-semibold text-brand-700 underline">Hide</button>}
      </div>}
    </div>
  )
}
