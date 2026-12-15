import { Gauge, MapPinned, Route as RouteIcon, Waves } from 'lucide-react'
import { Reveal } from './shared'

const A = { width: 220, height: 150, viewBox: '0 0 220 150', 'aria-hidden': true } as const

const ArtRoute = () => (
  <svg {...A}>
    <rect x="22" y="22" width="40" height="30" rx="6" fill="#fff" /><rect x="150" y="94" width="46" height="34" rx="6" fill="#fff" /><rect x="90" y="30" width="30" height="22" rx="5" fill="#fff" opacity=".7" />
    <path d="M36 112C70 112 70 62 110 74S150 74 172 104" fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" opacity=".6" />
    <path d="M36 112C70 112 70 62 110 74S150 74 172 104" fill="none" stroke="#35B887" strokeWidth="6" strokeLinecap="round" className="mh-dash" />
    <circle cx="36" cy="112" r="9" fill="#35B887" stroke="#fff" strokeWidth="3" />
    <g className="mh-float"><path d="M172 104c-9-12-9-24 0-24s9 12 0 24z" fill="#FF806E" stroke="#fff" strokeWidth="2.5" transform="translate(0,-8)" /><circle cx="172" cy="88" r="3.4" fill="#fff" /></g>
    <g fill="#FFD166"><circle cx="190" cy="30" r="14" /></g>
  </svg>
)
const ArtCommunity = () => (
  <svg {...A}>
    <rect x="20" y="30" width="180" height="90" rx="14" fill="#fff" opacity=".7" />
    <path d="M20 90q40-30 80-6t100-12" fill="none" stroke="#fff" strokeWidth="10" />
    {[[60, 70, '#FF806E'], [118, 56, '#FFB000'], [160, 90, '#8E7BE0']].map(([x, y, c], i) => (
      <g key={i}><circle className="mh-pulse-ring" style={{ animationDelay: `${i * 0.7}s` }} cx={x as number} cy={y as number} r="9" fill={c as string} opacity=".5" /><circle cx={x as number} cy={y as number} r="8" fill={c as string} stroke="#fff" strokeWidth="3" /></g>
    ))}
    <g className="mh-float"><rect x="84" y="98" width="52" height="38" rx="8" fill="#102A36" /><circle cx="110" cy="117" r="11" fill="#62BDF5" stroke="#fff" strokeWidth="3" /><rect x="98" y="94" width="14" height="7" rx="2" fill="#102A36" /></g>
  </svg>
)
const ArtUnderpass = () => (
  <svg {...A}>
    <rect x="10" y="40" width="200" height="86" fill="#E9A27E" rx="8" />
    <rect x="10" y="30" width="200" height="14" fill="#F5F4EC" rx="4" />
    <path d="M62 126V86a48 48 0 0 1 96 0v40z" fill="#BFE6F2" />
    <clipPath id="up-c"><path d="M62 126V86a48 48 0 0 1 96 0v40z" /></clipPath>
    <g clipPath="url(#up-c)"><g className="mh-water"><path d="M40 108q17-8 35 0t35 0 35 0 35 0v40H40z" fill="#3DB5E8" /></g></g>
    <path d="M62 126V86a48 48 0 0 1 96 0v40" fill="none" stroke="#F5F4EC" strokeWidth="6" />
    <g className="mh-float"><path d="M110 66l-10 18h20z" fill="#FF806E" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" /><rect x="108.4" y="72" width="3.2" height="6" rx="1.4" fill="#fff" /></g>
  </svg>
)
const ArtConfidence = () => (
  <svg {...A}>
    <path d="M34 112a76 76 0 0 1 152 0" fill="none" stroke="#fff" strokeWidth="16" strokeLinecap="round" opacity=".7" />
    <path d="M34 112a76 76 0 0 1 152 0" fill="none" stroke="#FFD166" strokeWidth="16" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset="34" />
    <g style={{ transformOrigin: '110px 112px', animation: 'mh-needle 4s ease-in-out infinite alternate' }}><path d="M110 112L84 62" stroke="#102A36" strokeWidth="5" strokeLinecap="round" /></g>
    <circle cx="110" cy="112" r="9" fill="#102A36" /><circle cx="110" cy="112" r="3.4" fill="#fff" />
    <style>{`@keyframes mh-needle { from { transform: rotate(-12deg); } to { transform: rotate(22deg); } }`}</style>
  </svg>
)

const CARDS = [
  { Icon: RouteIcon, tag: 'Smart Routes', t: 'Walk the route that fits the weather', d: 'Eligible walking routes are compared side by side. Rain, history and reports are weighed in, and the reasons are shown.', bg: '#CFF3DF', Art: ArtRoute },
  { Icon: MapPinned, tag: 'Live Community Reports', t: 'Neighbours see what maps cannot', d: 'People photograph and report blocked or passable spots. Reports age out and others can confirm or dispute them.', bg: '#FFE1DA', Art: ArtCommunity },
  { Icon: Waves, tag: 'Underpass Intelligence', t: 'Know the places that collect water', d: 'Underpasses and flood-prone spots on the way are flagged with their history, as context. Not as proof of flooding now.', bg: '#CDEBFC', Art: ArtUnderpass },
  { Icon: Gauge, tag: 'Route Confidence', t: 'See how much is actually known', d: 'Each route says how much evidence stands behind it, and how much of it nobody has observed. Never a promise of safety.', bg: '#FFEFC2', Art: ArtConfidence },
] as const

export default function Features() {
  return (
    <section id="features" className="mh-section" aria-labelledby="features-h">
      <div className="mh-wrap">
        <div className="mh-center">
          <Reveal><p className="mh-eyebrow">What MalleHaadi does</p></Reveal>
          <Reveal delay={0.05}><h2 id="features-h" className="mh-h2">Four ways to walk with more certainty.</h2></Reveal>
          <Reveal delay={0.1}><p className="mh-lead">Built for the monsoon commute, the school run and the late walk home.</p></Reveal>
        </div>
        <div className="mh-cards">
          {CARDS.map((c, i) => (
            <Reveal key={c.tag} delay={i * 0.08}>
              <article className="mh-card" style={{ ['--bg' as string]: c.bg, height: '100%' }}>
                <div className="mh-card-art"><c.Art /></div>
                <span className="mh-card-tag">{c.tag}</span>
                <h3>{c.t}</h3>
                <p>{c.d}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
