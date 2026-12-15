import { Box, Maximize2, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react'
import { useIsDesktop } from '../hooks/useMedia'
import { useMap } from '../map/store'
import { PANEL_W } from '../workspace/Panel'
import { map3dActions, useMap3d } from './store'

interface Props { onPlay: () => void; onPause: () => void; onReset: () => void; onNudge: (deg: number) => void; onExit: () => void; hidden?: boolean }

const btn = 'inline-flex h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13px] font-semibold transition-colors hover:bg-brand-50 disabled:opacity-40'

/** Play 360° Tour, Pause, Reset View and Exit 3D, plus a way into presentation mode. Everything here is a plain button, so it works by keyboard and touch. */
export default function TourControls({ onPlay, onPause, onReset, onNudge, onExit, hidden }: Props) {
  const desktop = useIsDesktop()
  const [playing, ready] = useMap3d((s) => [s.playing, s.info.phase === 'ready'] as const)
  const bottom = useMap((s) => s.inset.bottom)
  const pos = { left: desktop ? PANEL_W + 24 : 8, right: desktop ? 72 : 8, bottom: desktop ? 36 : Math.max(12, bottom + 10) }
  return (
    <div className={`pointer-events-none absolute z-[16] flex justify-center transition-opacity duration-300 ${hidden ? 'opacity-0' : ''}`} style={pos}>
      <div role="toolbar" aria-label="3D tour controls" className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-[16px] border border-white/70 bg-white p-1.5 shadow-float" inert={hidden}>
        {playing
          ? <button type="button" onClick={onPause} className={`${btn} bg-brand-700 text-white hover:!bg-brand-600`}><Pause size={16} aria-hidden />Pause</button>
          : <button type="button" onClick={onPlay} disabled={!ready} className={`${btn} bg-brand-700 text-white hover:!bg-brand-600`}><Play size={16} aria-hidden />{ready ? 'Play 360° Tour' : 'Flying there…'}</button>}
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
        <button type="button" onClick={() => onNudge(-30)} aria-label="Rotate left 30 degrees" title="Rotate left" className={`${btn} !px-2.5`}><RotateCcw size={16} aria-hidden /></button>
        <button type="button" onClick={() => onNudge(30)} aria-label="Rotate right 30 degrees" title="Rotate right" className={`${btn} !px-2.5`}><RotateCw size={16} aria-hidden /></button>
        <button type="button" onClick={onReset} className={btn}><Box size={16} aria-hidden /><span className="hidden sm:inline">Reset View</span><span className="sm:hidden">Reset</span></button>
        <button type="button" onClick={() => map3dActions.setPresentation(true)} aria-label="Presentation mode" title="Presentation mode" className={`${btn} !px-2.5`}><Maximize2 size={16} aria-hidden /></button>
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
        <button type="button" onClick={onExit} className={`${btn} text-ink`}><X size={16} aria-hidden />Exit 3D</button>
      </div>
    </div>
  )
}
