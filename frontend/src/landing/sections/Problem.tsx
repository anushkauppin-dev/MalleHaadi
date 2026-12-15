import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { CloudRain, Footprints, Route as RouteIcon, TriangleAlert } from 'lucide-react'
import { Reveal, useMotionPrefs, useNear, useScroller } from './shared'

gsap.registerPlugin(ScrollTrigger)
const LandingMap = lazy(() => import('../map/LandingMap'))

const STEPS = [
  { Icon: Footprints, c: '#35B887', t: 'A normal route', d: 'On a dry day, the shortest walk is usually the right one. Nothing to think about.', cap: 'Normal route' },
  { Icon: CloudRain, c: '#62BDF5', t: 'A rain-affected route', d: 'Rain arrives over part of the city. A forecast says rain is likely in an area. It cannot say a particular street is flooded.', cap: 'Rain over part of the city' },
  { Icon: TriangleAlert, c: '#FF806E', t: 'An obstructed underpass', d: 'Underpasses collect water. A recent neighbour report can say one is blocked, and the route that goes through it needs a second look.', cap: 'Sample: an underpass report' },
  { Icon: RouteIcon, c: '#E0A800', t: 'Another route to compare', d: 'MalleHaadi lays the other eligible walking routes next to it, with the evidence behind each one, so the choice is yours.', cap: 'Sample: an alternative' },
] as const


export default function Problem() {
  const scroller = useScroller()
  const { reduced } = useMotionPrefs()
  const root = useRef<HTMLElement>(null)
  const near = useNear(root, '900px')
  const [step, setStep] = useState(reduced ? 3 : 0)

  // the scroll position picks the story step; the map animates between steps
  useEffect(() => {
    if (reduced) return
    const el = scroller?.current, sec = root.current
    if (!el || !sec) return
    let last = -1
    const st = ScrollTrigger.create({
      trigger: sec, scroller: el, start: 'top top', end: 'bottom bottom',
      onUpdate: ({ progress: p }) => {
        const i = p < 0.12 ? 0 : p < 0.38 ? 1 : p < 0.64 ? 2 : 3
        if (i !== last) { last = i; setStep(i) }
      },
    })
    return () => st.kill()
  }, [scroller, reduced])

  return (
    <section ref={root} className="mh-problem" id="problem" aria-labelledby="problem-h" style={reduced ? { height: 'auto', padding: '90px 0' } : undefined}>
      <div className="mh-problem-pin" style={reduced ? { position: 'relative', height: 'auto' } : undefined}>
        <div className="mh-problem-copy">
          <Reveal><p className="mh-eyebrow">The problem</p></Reveal>
          <Reveal delay={0.05}><h2 id="problem-h" className="mh-h2">Rain changes the way a city moves.</h2></Reveal>
          <Reveal delay={0.1}><p className="mh-lead">A route that is fine at noon can be a poor choice after a downpour. Where water collects in Bengaluru is partly known, partly reported, and rarely on your map.</p></Reveal>
          <div className="mh-steps" role="list">
            {STEPS.map((s, i) => (
              <div key={s.t} role="listitem" className="mh-step" data-on={reduced ? true : i === step} style={{ ['--c' as string]: s.c }}>
                <span className="mh-step-ic" aria-hidden><s.Icon size={21} /></span>
                <div><h3>{s.t}</h3><p>{s.d}</p></div>
              </div>
            ))}
          </div>
        </div>
        <div className="mh-problem-stage">
          {near && <Suspense fallback={null}><LandingMap variant="problem" reduced={reduced} step={step} label="A map of central Bengaluru showing a sample walking route, rain arriving over part of the city, an underpass alert, and a second route that avoids the underpass. Illustrative sample." /></Suspense>}
          <div className="mh-stage-cap" aria-hidden>
            <span className="mh-pill" style={{ ['--c' as string]: STEPS[step].c }}><i />{STEPS[step].cap}</span>
            <span className="mh-pill">Illustrative sample</span>
          </div>
        </div>
      </div>
    </section>
  )
}
