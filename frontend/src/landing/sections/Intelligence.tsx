import { lazy, Suspense, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CloudRain, History, TriangleAlert, Users } from 'lucide-react'
import { Reveal, useMotionPrefs, useNear } from './shared'

const LandingMap = lazy(() => import('../map/LandingMap'))
type LayerState = { history: boolean; community: boolean; underpass: boolean; weather: boolean }

const LAYERS = [
  { k: 'history', Icon: History, c: '#8E7BE0', t: 'Historical flood vulnerability', d: 'Places with past waterlogging on record. Long-term context that does not change by the hour.' },
  { k: 'community', Icon: Users, c: '#E0A800', t: 'Current community reports', d: 'Fresh, short-lived observations from people on the ground. They age out and can be disputed.' },
  { k: 'underpass', Icon: TriangleAlert, c: '#FF806E', t: 'Underpasses', d: 'Underpasses on the sample route, flagged as places that tend to collect water.' },
  { k: 'weather', Icon: CloudRain, c: '#62BDF5', t: 'Weather', d: 'Forecast rain over a grid cell. Several kilometres wide, never street-level.' },
] as const

export default function Intelligence() {
  const { reduced } = useMotionPrefs()
  const stage = useRef<HTMLDivElement>(null)
  const near = useNear(stage, '900px')
  const [on, setOn] = useState<LayerState>({ history: true, community: true, underpass: true, weather: true })
  const toggle = (k: keyof LayerState) => setOn({ ...on, [k]: !on[k] })
  return (
    <section id="intelligence" className="mh-section mh-intel" aria-labelledby="intel-h">
      <div className="mh-wrap">
        <div className="mh-center">
          <Reveal><p className="mh-eyebrow">Bengaluru intelligence</p></Reveal>
          <Reveal delay={0.05}><h2 id="intel-h" className="mh-h2">History says where. Reports say when.</h2></Reveal>
          <Reveal delay={0.1}><p className="mh-lead">Past flooding shows where water tends to collect. Reports show what people are seeing right now. MalleHaadi keeps the two apart, and never lets history stand in for today's conditions.</p></Reveal>
        </div>
        <div className="mh-intel-grid">
          <Reveal>
            <ul className="mh-chips" aria-label="Map layers">
              {LAYERS.map((l) => (
                <li key={l.k}>
                  <button type="button" className="mh-chip" aria-pressed={on[l.k]} onClick={() => toggle(l.k)} style={{ ['--c' as string]: l.c }}>
                    <span className="mh-chip-ic" aria-hidden><l.Icon size={18} /></span>
                    <span><b>{l.t}</b><small>{l.d}</small></span>
                    <span className="mh-switch" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <p className="mh-intel-note"><b>How to read it.</b> Violet areas are places that flooded before. They stay put. Amber rings are things people reported lately. They pulse, then fade. A violet area with no ring is a place to watch, not a place that is flooded.</p>
          </Reveal>
          <div className="mh-intel-stage" ref={stage}>
            {near && <Suspense fallback={null}><LandingMap variant="intelligence" reduced={reduced} layers={on} label="A map of central Bengaluru with toggleable layers: violet zones for documented historical flood sites, amber rings for sample community reports, an underpass marker and a rain cell. Illustrative sample." /></Suspense>}
            <div className="mh-banner"><span>Sample visualisation. Not live Bengaluru data.</span><Link to="/flood">Open the real flood map<ArrowUpRight size={14} aria-hidden /></Link></div>
            <div className="mh-legend" aria-hidden>
              <span className="mh-pill" style={{ ['--c' as string]: '#8E7BE0' }}><i />Historical, steady</span>
              <span className="mh-pill" style={{ ['--c' as string]: '#FFB000' }}><i />Reported now, fades</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
