import { createContext, useContext, type ReactNode, type RefObject } from 'react'
import { motion } from 'framer-motion'

export const ScrollerContext = createContext<RefObject<HTMLDivElement | null> | null>(null)
export const MotionContext = createContext({ reduced: false, webgl: true })
export const useScroller = () => useContext(ScrollerContext)
export const useMotionPrefs = () => useContext(MotionContext)

/** Fades and lifts content into view the first time it enters the page's own scroller. */
export function Reveal({ children, delay = 0, y = 28, className, as = 'div' }: { children: ReactNode; delay?: number; y?: number; className?: string; as?: 'div' | 'li' | 'p' }) {
  const scroller = useScroller()
  const { reduced } = useMotionPrefs()
  const M = motion[as] as typeof motion.div
  if (reduced) return <M className={className}>{children}</M>
  return (
    <M className={className} initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.25, root: scroller ?? undefined }} transition={{ duration: 0.7, delay, ease: [0.2, 0.8, 0.2, 1] }}>
      {children}
    </M>
  )
}

/** The MalleHaadi mark: a rain cloud whose underside is a route line ending in a pin. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs><linearGradient id="mhg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#62BDF5" /><stop offset="1" stopColor="#35D5CE" /></linearGradient></defs>
      <rect width="40" height="40" rx="13" fill="url(#mhg)" />
      <path d="M13.5 22.5a5 5 0 0 1 .6-9.95 6.4 6.4 0 0 1 12.3 1.5 4.2 4.2 0 0 1-.5 8.45z" fill="#fff" />
      <path d="M11 30c4 0 4-3.5 8-3.5s4 3 8.5 3" fill="none" stroke="#102A36" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="0.1 4.6" />
      <path d="M11 30c4 0 4-3.5 8-3.5s4 3 8.5 3" fill="none" stroke="#102A36" strokeWidth="2.4" strokeLinecap="round" opacity=".0" />
      <circle cx="29.5" cy="29.5" r="3.1" fill="#FF806E" stroke="#fff" strokeWidth="1.6" />
    </svg>
  )
}

export function goTo(scroller: HTMLElement | null, id: string) {
  const el = document.getElementById(id)
  if (!el || !scroller) return
  const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12
  scroller.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

import { useEffect, useState } from 'react'
/** True once the element has come within `margin` of the scroller's viewport. Used to mount the heavier 3D canvases lazily. */
export function useNear(ref: RefObject<HTMLElement | null>, margin = '600px') {
  const scroller = useScroller()
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { root: scroller?.current ?? null, rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, scroller, margin, near])
  return near
}
