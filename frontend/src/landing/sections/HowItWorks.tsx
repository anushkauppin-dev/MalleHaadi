import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Footprints, GitCompareArrows, MapPin, Scale } from 'lucide-react'
import { Reveal, useMotionPrefs, useScroller } from './shared'

gsap.registerPlugin(ScrollTrigger)
const STEPS = [
  { Icon: MapPin, c: '#35B887', t: 'Choose your destination', d: 'Search a place in Bengaluru, tap the map, or start from where you are.' },
  { Icon: Scale, c: '#62BDF5', t: 'Weather and evidence are evaluated', d: 'Forecast rain, rain history, flood records and fresh neighbour reports are weighed. Each one for what it is worth.' },
  { Icon: GitCompareArrows, c: '#FFB000', t: 'Eligible walking routes are compared', d: 'Routes are scored side by side. If none can be recommended yet, MalleHaadi says so.' },
  { Icon: Footprints, c: '#FF806E', t: 'Navigate with live updates', d: 'Follow turn-by-turn steps. When a new report lands on your route, you hear about it.' },
] as const

export default function HowItWorks() {
  const scroller = useScroller()
  const { reduced } = useMotionPrefs()
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scroller?.current, box = root.current
    if (!el || !box) return
    const ctx = gsap.context(() => {
      box.querySelectorAll<SVGPathElement>('.mh-draw').forEach((p) => {
        if (reduced) return
        const vertical = p.classList.contains('v')
        gsap.fromTo(p, { strokeDashoffset: 1 }, { strokeDashoffset: 0, ease: 'none', scrollTrigger: { trigger: box, scroller: el, start: vertical ? 'top 70%' : 'top 75%', end: 'bottom 70%', scrub: 0.6 } })
      })
      if (!reduced) gsap.from(box.querySelectorAll('.mh-node'), { scale: 0, duration: 0.5, ease: 'back.out(2)', stagger: 0.25, scrollTrigger: { trigger: box, scroller: el, start: 'top 75%' } })
    }, box)
    return () => ctx.revert()
  }, [scroller, reduced])

  return (
    <section id="how" className="mh-section mh-how" aria-labelledby="how-h">
      <div className="mh-wrap">
        <div className="mh-center">
          <Reveal><p className="mh-eyebrow">How it works</p></Reveal>
          <Reveal delay={0.05}><h2 id="how-h" className="mh-h2">From a place name to a walkable decision.</h2></Reveal>
        </div>
        <div className="mh-flow" ref={root}>
          <svg className="mh-flow-svg" viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden>
            <path d="M125 31 C 250 31, 250 31, 375 31 S 500 31, 625 31 S 750 31, 875 31" fill="none" stroke="#E1ECEB" strokeWidth="6" strokeLinecap="round" />
            <path className="mh-draw" d="M125 31 C 250 31, 250 31, 375 31 S 500 31, 625 31 S 750 31, 875 31" fill="none" stroke="url(#flow-g)" strokeWidth="6" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={reduced ? 0 : 1} />
            <defs><linearGradient id="flow-g" x1="0" x2="1"><stop offset="0" stopColor="#35B887" /><stop offset=".35" stopColor="#62BDF5" /><stop offset=".7" stopColor="#FFB000" /><stop offset="1" stopColor="#FF806E" /></linearGradient></defs>
          </svg>
          <svg className="mh-flow-svg-v" viewBox="0 0 4 100" preserveAspectRatio="none" aria-hidden>
            <line x1="2" y1="0" x2="2" y2="100" stroke="#E1ECEB" strokeWidth="4" vectorEffect="non-scaling-stroke" />
            <line className="mh-draw v" x1="2" y1="0" x2="2" y2="100" stroke="#35B887" strokeWidth="4" vectorEffect="non-scaling-stroke" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={reduced ? 0 : 1} />
          </svg>
          <ol className="mh-flow-steps" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.t} delay={i * 0.1} className="mh-fstep">
                <div className="mh-node" style={{ ['--c' as string]: s.c }}>{i + 1}</div>
                <div className="mh-fstep-ic" style={{ ['--c' as string]: s.c }}><s.Icon size={24} aria-hidden /></div>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
