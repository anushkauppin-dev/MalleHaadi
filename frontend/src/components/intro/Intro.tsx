import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, X } from 'lucide-react'

const KEY = 'rainroute.introSeen'
export function introSeen(): boolean { try { return sessionStorage.getItem(KEY) === '1' } catch { return false } }
const markSeen = () => { try { sessionStorage.setItem(KEY, '1') } catch { /* ignore */ } }
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Canvas rain: ~120 slanted streaks. Stops on unmount. */
function RainCanvas() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    let w = 0, h = 0, raf = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resize = () => { w = c.clientWidth; h = c.clientHeight; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0) }
    resize()
    window.addEventListener('resize', resize)
    const n = w < 600 ? 70 : 130
    const drops = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, l: 12 + Math.random() * 22, v: 9 + Math.random() * 11, a: 0.12 + Math.random() * 0.28 }))
    const tick = () => {
      ctx.clearRect(0, 0, w, h)
      ctx.lineWidth = 1
      for (const d of drops) {
        ctx.strokeStyle = `rgba(207,233,238,${d.a})`
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.l * 0.25, d.y + d.l); ctx.stroke()
        d.y += d.v; d.x -= d.v * 0.25
        if (d.y > h) { d.y = -d.l; d.x = Math.random() * (w + 80) }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />
}

export default function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const done = useRef(false)
  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    markSeen()
    setLeaving(true)
    setTimeout(onDone, 450)
  }, [onDone])

  useEffect(() => {
    if (reduced()) { markSeen(); onDone(); return }
    const t = setTimeout(finish, 4300)
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') finish() }
    window.addEventListener('keydown', k)
    return () => { clearTimeout(t); window.removeEventListener('keydown', k) }
  }, [finish, onDone])

  if (reduced()) return null
  return (
    <div role="dialog" aria-label="MalleHaadi introduction" className={`fixed inset-0 z-[3000] overflow-hidden transition-opacity duration-[450ms] ${leaving ? 'opacity-0' : 'opacity-100'}`}
      style={{ background: 'radial-gradient(120% 90% at 20% 0%, #0e5568 0%, #083645 45%, #041d26 100%)' }}>
      <RainCanvas />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs><filter id="glow"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
        <g opacity=".16" stroke="#a3d3dd" fill="none" strokeWidth="1">
          <path d="M0 520 C 200 470, 320 560, 520 500 S 860 380, 1200 430" /><path d="M120 0 C 160 180, 90 300, 200 700" /><path d="M700 0 C 640 200, 760 330, 690 700" /><path d="M0 250 C 300 280, 500 160, 1200 220" />
        </g>
        <path pathLength="1" className="intro-draw" filter="url(#glow)" d="M120 560 C 220 520, 250 430, 360 420 S 520 500, 600 430 S 700 270, 800 300 S 960 380, 1060 210" fill="none" stroke="#2bd4a0" strokeWidth="6" strokeLinecap="round" />
        <circle className="intro-pop" style={{ animationDelay: '.3s' }} cx="120" cy="560" r="11" fill="#fff" stroke="#2bd4a0" strokeWidth="5" />
        <rect className="intro-pop" style={{ animationDelay: '2.2s' }} x="1048" y="198" width="24" height="24" rx="4" fill="#ff7a5c" stroke="#fff" strokeWidth="3" />
        <g className="intro-pop" style={{ animationDelay: '1.5s' }}><circle cx="600" cy="430" r="22" fill="none" stroke="#60a5fa" strokeWidth="3" /><circle cx="600" cy="430" r="7" fill="#60a5fa" /></g>
      </svg>

      <button onClick={finish} className="absolute right-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur hover:bg-white/20">
        Skip <X size={13} aria-hidden /><span className="sr-only">intro (Esc)</span>
      </button>

      <div className="relative z-[1] flex h-full flex-col items-center justify-center px-6 text-center" style={{ background: 'radial-gradient(60% 38% at 50% 50%, rgba(4,29,38,.82), rgba(4,29,38,0) 100%)' }}>
        <h1 className="intro-reveal font-display text-[clamp(34px,7vw,76px)] font-extrabold uppercase text-white">MalleHaadi</h1>
        <p className="intro-rise mt-5 font-display text-[clamp(17px,2.6vw,28px)] font-semibold text-white" style={{ animationDelay: '2.1s', textShadow: '0 1px 12px rgba(4,29,38,.9)' }}>Navigate beyond the weather.</p>
        <p className="intro-rise mt-2 max-w-md text-[clamp(15px,1.7vw,18px)] font-medium" style={{ animationDelay: '2.6s', color: '#e6f4f7', textShadow: '0 1px 10px rgba(4,29,38,.9)' }}>Know what's ahead. Choose a better way.</p>
        <button onClick={finish} className="intro-rise btn btn-light mt-8 !rounded-full !px-6 !py-3" style={{ animationDelay: '3.1s' }}>Explore MalleHaadi <ArrowRight size={16} aria-hidden /></button>
      </div>
    </div>
  )
}
