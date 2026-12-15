import { useEffect, useState } from 'react'
import { Minimize2 } from 'lucide-react'
import { map3dActions, useMap3d } from './store'

/** Full-screen showing: panels are hidden by the shell, a small label stays, controls fade away until the pointer moves. */
export function usePresentationIdle(on: boolean) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    if (!on) { setIdle(false); return }
    let t = window.setTimeout(() => setIdle(true), 3500)
    const wake = () => { setIdle(false); clearTimeout(t); t = window.setTimeout(() => setIdle(true), 3500) }
    for (const e of ['pointermove', 'pointerdown', 'keydown', 'touchstart'] as const) window.addEventListener(e, wake, { passive: true })
    return () => { clearTimeout(t); for (const e of ['pointermove', 'pointerdown', 'keydown', 'touchstart'] as const) window.removeEventListener(e, wake) }
  }, [on])
  return idle
}

export default function PresentationMode({ name, idle }: { name: string; idle: boolean }) {
  const area = useMap3d((s) => s.info.area)
  return (
    <>
      <div className="pointer-events-none absolute left-4 top-4 z-[17] max-w-[70%] rounded-[14px] bg-white/92 px-3.5 py-2 shadow-float backdrop-blur">
        <p className="font-display text-[15px] font-bold leading-tight">{name}</p>
        <p className="text-[11px] text-ink-soft">{area === 'campus' ? 'Campus area highlighted from map data' : 'OpenStreetMap data'}</p>
      </div>
      <button type="button" onClick={() => map3dActions.setPresentation(false)} className={`absolute right-4 top-4 z-[17] inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-white/92 px-3.5 text-[13px] font-semibold shadow-float backdrop-blur transition-opacity hover:bg-white ${idle ? 'opacity-0 focus-visible:opacity-100' : ''}`}>
        <Minimize2 size={15} aria-hidden />Exit presentation
      </button>
    </>
  )
}
