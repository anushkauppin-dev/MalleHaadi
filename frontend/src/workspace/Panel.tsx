import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronUp } from 'lucide-react'
import { useIsDesktop } from '../hooks/useMedia'
import { mapActions, mapStore, useMap } from '../map/store'
import type { Section } from '../map/types'
import DetailHost from './details/DetailHost'
import { setSnap, uiStore, useUi, type Snap } from './ui'

const H: Record<Snap, number> = { peek: 0.14, half: 0.47, full: 0.92 }
export const PANEL_W = 400

/** Declares which section owns the map. Runs in the layout phase so it precedes the page's own map updates. */
export function useSection(section: Section, title: string) {
  useLayoutEffect(() => { mapActions.enterSection(section); document.title = `${title} · MalleHaadi` }, [section, title])
}

interface Props { label: string; peek: ReactNode; children: ReactNode; detailActions?: ReactNode; /** replaces the whole panel instead of a detail view */ noDetails?: boolean }

/** The one panel of the workspace. Desktop: floating card on the left. Mobile: bottom sheet over a full-bleed map.
 *  Feature details slide over the page content, which stays mounted so nothing typed is lost. */
export default function Panel({ label, peek, children, detailActions, noDetails }: Props) {
  const desktop = useIsDesktop()
  const snap = useUi((s) => s.snap)
  const selection = useMap((s) => s.selection)
  const pick = useMap((s) => s.pick)
  const tall = useMap((s) => s.time.segment === 'forecast')
  const [drag, setDrag] = useState<number | null>(null)
  const start = useRef<{ y: number; h: number } | null>(null)
  const box = useRef<HTMLElement>(null)
  const detail = !noDetails && !!selection

  useEffect(() => { if (selection && uiStore.get().snap === 'peek') setSnap('half') }, [selection])
  useEffect(() => { if (pick && !pick.keepPanel && !desktop) setSnap('peek') }, [pick, desktop])
  useEffect(() => {
    const inset = desktop ? { left: PANEL_W + 12, right: 0, top: 60, bottom: tall ? 250 : 130 } : { left: 0, right: 0, top: 100, bottom: (box.current?.parentElement?.clientHeight ?? 700) * Math.min(H[snap], H.half) }
    mapStore.set({ inset })
    return () => mapStore.set({ inset: { left: 0, right: 0, top: 60, bottom: 60 } })
  }, [desktop, snap, tall])

  const body = (
    <>
      <div className={detail ? 'hidden' : 'h-full'}>{children}</div>
      {detail && <DetailHost key={`${selection.kind}:${selection.id}`} selection={selection} actions={detailActions} />}
    </>
  )
  if (desktop) {
    return <section ref={box} aria-label={label} style={{ width: PANEL_W }} className="pointer-events-auto absolute bottom-3 left-3 top-3 z-20 overflow-hidden rounded-[22px] border border-white/70 bg-white shadow-float">{body}</section>
  }
  const parentH = () => box.current?.parentElement?.clientHeight ?? 700
  const end = () => {
    if (!start.current) return
    const cur = drag ?? start.current.h
    const tapped = Math.abs(cur - start.current.h) < 6
    start.current = null; setDrag(null)
    if (tapped) { setSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half'); return }
    const r = cur / parentH()
    setSnap((Object.keys(H) as Snap[]).reduce((a, b) => (Math.abs(H[a] - r) < Math.abs(H[b] - r) ? a : b)))
  }
  return (
    <section ref={box} aria-label={label} style={{ height: drag != null ? `${drag}px` : `${H[snap] * 100}%`, transition: drag != null ? 'none' : 'height .3s cubic-bezier(.2,.8,.2,1)' }}
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden rounded-t-[26px] border border-line bg-white shadow-float">
      <div role="button" tabIndex={0} aria-expanded={snap !== 'peek'} aria-label={snap === 'peek' ? 'Expand panel' : snap === 'half' ? 'Expand panel to full height' : 'Shrink panel'}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); start.current = { y: e.clientY, h: H[snap] * parentH() }; setDrag(start.current.h) }}
        onPointerMove={(e) => { if (start.current) setDrag(Math.max(parentH() * 0.1, Math.min(parentH() * 0.94, start.current.h + start.current.y - e.clientY))) }}
        onPointerUp={end} onPointerCancel={end}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSnap(snap === 'full' ? 'half' : snap === 'half' ? 'full' : 'half') } }}
        className="shrink-0 cursor-grab touch-none px-4 pb-1.5 pt-2.5 active:cursor-grabbing">
        <span className="mx-auto block h-1.5 w-11 rounded-full bg-line" />
        {snap === 'peek' && <div className="mt-2.5 flex items-center justify-between gap-3"><div className="min-w-0 flex-1">{peek}</div><ChevronUp size={18} className="shrink-0 text-ink-mute" aria-hidden /></div>}
      </div>
      <div className={`min-h-0 flex-1 overflow-hidden ${snap === 'peek' && drag == null ? 'invisible' : ''}`}>{body}</div>
    </section>
  )
}

/** Standard inner layout. The header stays put on desktop; in the short mobile sheet it scrolls away with the rest. */
export function PanelBody({ eyebrow, title, intro, header, children }: { eyebrow?: string; title: string; intro?: ReactNode; header?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-surface lg:flex lg:flex-col lg:overflow-hidden">
      <header className="border-b bg-white lg:shrink-0 border-line px-4 pb-3.5 pt-2 lg:pt-4">
        {eyebrow && <p className="eyebrow mb-0.5">{eyebrow}</p>}
        <h1 className="font-display text-[21px] font-extrabold leading-tight">{title}</h1>
        {intro && <p className="mt-1 text-[13px] leading-snug text-ink-soft">{intro}</p>}
        {header}
      </header>
      <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">{children}</div>
    </div>
  )
}

/** Page that does not need the map: covers it, the map stays alive underneath. */
export function CoverPage({ children }: { children: ReactNode }) {
  // the map and its controls sit under this page: keep them out of the tab order and the accessibility tree
  useLayoutEffect(() => { uiStore.set({ covered: true }); return () => uiStore.set({ covered: false }) }, [])
  return <div className="pointer-events-auto absolute inset-0 z-30 bg-surface">{children}</div>
}
