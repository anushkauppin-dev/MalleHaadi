import type { ReactNode } from 'react'
import { Crosshair, FlaskConical, Minus, Navigation2, Plus, TriangleAlert, WifiOff } from 'lucide-react'
import { resetNorth, zoomBy } from '../map/camera'
import { TERRAIN_EXAGGERATION } from '../map/baseStyle'
import { reloadFeatures } from '../map/data'
import { mapActions, useMap } from '../map/store'
import { useMap3d } from '../map3d/store'
import type { CameraMode } from '../map/types'
import { useIsDesktop } from '../hooks/useMedia'
import LayerManager from './LayerManager'
import { PANEL_W } from './Panel'
import SearchBox from './SearchBox'
import Timeline from './Timeline'
import Toaster from './toasts'
import { useUi } from './ui'

const MODES: { id: CameraMode; label: string; hint: string }[] = [
  { id: '2d', label: '2D', hint: 'Flat map, best for placing points' }, { id: '3d', label: '3D', hint: 'Tilted view with buildings' },
  { id: 'terrain', label: 'Terrain', hint: `Land shape, height stretched ${TERRAIN_EXAGGERATION}x` },
]
function ModeSwitch({ vertical }: { vertical?: boolean }) {
  const [mode, low] = useMap((s) => [s.mode, s.lowPower] as const)
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = MODES[(i + d + MODES.length) % MODES.length]
    if (low && n.id !== '2d') return
    mapActions.setMode(n.id);
    ((e.currentTarget.parentElement?.children[(i + d + MODES.length) % MODES.length]) as HTMLElement | undefined)?.focus()
  }
  return (
    <div role="radiogroup" aria-label="Map view" className={`flex rounded-[14px] border border-white/70 bg-white p-1 shadow-float ${vertical ? 'flex-col' : ''}`}>
      {MODES.map((m, i) => (
        <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} tabIndex={mode === m.id ? 0 : -1} title={low && m.id !== '2d' ? 'Off in low power mode' : m.hint} disabled={low && m.id !== '2d'}
          onClick={() => mapActions.setMode(m.id)} onKeyDown={(e) => move(e, i)}
          className={`rounded-[10px] font-semibold transition-colors disabled:opacity-40 ${vertical ? 'h-8 w-10 text-[11px]' : 'h-9 px-3.5 text-[13px]'} ${mode === m.id ? 'bg-brand-700 text-white' : 'text-ink-soft hover:bg-brand-50 hover:text-ink'}`}>{vertical && m.id === 'terrain' ? 'Terr.' : m.label}</button>
      ))}
    </div>
  )
}

function Notice({ tone, icon, children }: { tone: 'bad' | 'warn' | 'info'; icon: ReactNode; children: ReactNode }) {
  const c = { bad: 'border-blocked/40 text-blocked-strong', warn: 'border-uncertain/50 text-uncertain-strong', info: 'border-brand-300 text-brand-700' }[tone]
  return <div role="status" className={`pointer-events-auto flex items-start gap-2 rounded-[14px] border bg-white px-3 py-2 text-[12.5px] font-medium shadow-float ${c}`}><span className="mt-px shrink-0">{icon}</span><div className="min-w-0">{children}</div></div>
}

/** Frame, stripes and banner that make a simulated map impossible to mistake for the real one. */
function SimulationFrame() {
  const [sim, seg] = useMap((s) => [s.sim, s.time.segment] as const)
  const desktop = useIsDesktop()
  if (!sim || seg !== 'simulation') return null
  return (
    <>
      <div className="rr-sim-frame pointer-events-none absolute inset-0 z-10" aria-hidden />
      <div className="pointer-events-none absolute top-0 z-10 flex justify-center" style={{ left: desktop ? PANEL_W + 12 : 0, right: 0 }}>
        <p className="flex items-center gap-2 rounded-b-[14px] bg-uncertain-strong px-4 py-1.5 text-[12px] font-bold tracking-wide text-white shadow-float" role="status"><FlaskConical size={13} aria-hidden />{sim.stage === 'after' ? 'SIMULATED: not real conditions' : 'Simulation ready: showing the real route first'}</p>
      </div>
    </>
  )
}

/** Everything floating above the map that is not the section panel. */
export default function MapChrome() {
  const desktop = useIsDesktop()
  const immersive = useUi((s) => s.immersive)
  const x3 = useMap3d((s) => s.active)
  const [status, tileError, dataError, truncated, bearing, mode, pick, simOn, inset] = useMap((s) => [s.status, s.tileError, s.data.error, s.data.truncated, s.bearing, s.mode, s.pick, !!s.sim && s.time.segment === 'simulation', s.inset] as const)
  if (status === 'unavailable') {
    return (
      <div className="absolute inset-0 grid place-items-center p-6 lg:pl-[430px]">
        <div className="card max-w-sm p-5" role="alert"><p className="font-display text-base font-bold">This browser cannot draw the map</p><p className="mt-1.5 text-[13.5px] text-ink-soft">The map needs WebGL, which is switched off or not supported here.</p><p className="mt-2 text-[13.5px] text-ink-soft"><b className="text-ink">To fix it:</b> in your browser settings, search for "graphics acceleration" or "hardware acceleration", turn it on, then restart the browser.</p><p className="mt-2 text-[13.5px] text-ink-soft">The panels still work without the map.</p></div>
      </div>
    )
  }
  const left = desktop ? PANEL_W + 24 : 12
  return (
    <>
      <SimulationFrame />
      {/* top row */}
      <div className={`pointer-events-none absolute right-3 z-[15] flex flex-col gap-2 ${simOn ? 'top-11' : 'top-3'}`} style={{ left }}>
        {!immersive && (
          <div className="pointer-events-none flex items-start gap-2">
            <div className="pointer-events-auto min-w-0 max-w-[360px] flex-1"><SearchBox /></div>
            <div className="pointer-events-auto ml-auto flex shrink-0 items-start gap-2">{desktop && <ModeSwitch />}<div className="relative"><LayerManager /></div></div>
          </div>
        )}
        {desktop && mode === 'terrain' && <p className="self-end rounded-[10px] bg-white/90 px-2.5 py-1 text-[11.5px] font-medium text-ink-soft shadow-card">Height stretched {TERRAIN_EXAGGERATION}x to show gentle slopes</p>}
        {!desktop && !immersive && !pick && !x3 && <Timeline />}
        <div className="flex flex-col items-start gap-2 lg:items-center">
          <Toaster />
          {pick && <Notice tone="info" icon={<Crosshair size={15} />}>{pick.label} <button type="button" className="link ml-1" onClick={() => mapActions.pick(null)}>Cancel</button></Notice>}
          {tileError && <Notice tone="bad" icon={<WifiOff size={15} />}>{tileError}</Notice>}
          {dataError && <Notice tone="warn" icon={<TriangleAlert size={15} />}>Underpasses, incidents and reports could not be loaded: {dataError} <button type="button" className="link ml-1" onClick={() => void reloadFeatures()}>Try again</button></Notice>}
          {truncated.length > 0 && <Notice tone="warn" icon={<TriangleAlert size={15} />}>Too many {truncated.join(' and ')} to show at this zoom. Zoom in to see all of them.</Notice>}
        </div>
      </div>
      {/* right column */}
      <div className="pointer-events-auto absolute right-3 z-[14] flex flex-col items-end gap-2 transition-[bottom] duration-300" style={{ bottom: desktop ? 44 : inset.bottom + 34 }}>
        {!desktop && !immersive && mode === 'terrain' && <p className="rounded-[10px] bg-white/90 px-2 py-1 text-[11px] font-medium text-ink-soft shadow-card">Height {TERRAIN_EXAGGERATION}x</p>}{!desktop && !immersive && <ModeSwitch vertical />}
        {Math.abs(bearing) > 0 && <button type="button" onClick={resetNorth} aria-label={`Reset map to north. Now rotated ${Math.round(bearing)} degrees`} className="map-btn w-11"><Navigation2 size={18} style={{ transform: `rotate(${-bearing}deg)` }} className="fill-blocked text-blocked" aria-hidden /></button>}
        {desktop && <div className="flex flex-col overflow-hidden rounded-[14px] border border-white/70 bg-white shadow-float"><button type="button" onClick={() => zoomBy(1)} aria-label="Zoom in" className="grid h-10 w-11 place-items-center hover:bg-brand-50"><Plus size={18} /></button><span className="mx-2 h-px bg-line" /><button type="button" onClick={() => zoomBy(-1)} aria-label="Zoom out" className="grid h-10 w-11 place-items-center hover:bg-brand-50"><Minus size={18} /></button></div>}
      </div>
      {desktop && !immersive && !x3 && <div className="pointer-events-none absolute bottom-9 z-[13] flex justify-center" style={{ left, right: 72 }}><div className="w-full max-w-[560px]"><Timeline /></div></div>}
    </>
  )
}
