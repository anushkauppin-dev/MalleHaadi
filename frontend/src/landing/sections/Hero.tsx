import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, CloudSun, Route, Users } from 'lucide-react'
import { goTo, useMotionPrefs, useScroller } from './shared'
const LandingMap = lazy(() => import('../map/LandingMap'))

const TRUST = [[CloudSun, 'Weather-aware routes'], [Users, 'Live community intelligence'], [Route, 'Smarter pedestrian navigation']] as const

export default function Hero() {
  const scroller = useScroller()
  const { reduced } = useMotionPrefs()

  const t = (d: number) => reduced ? {} : { initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, delay: d, ease: [0.2, 0.8, 0.2, 1] as const } }
  return (
    <header id="home" className="mh-hero">
      <Suspense fallback={null}><LandingMap variant="hero" reduced={reduced} label="An interactive map of central Bengaluru with a sample walking route drawn along real streets, a rain forecast panel and an underpass alert. Illustrative sample." /></Suspense>
      <div className="mh-wrap">
        <div className="mh-hero-copy">
          <motion.span className="mh-hero-eyebrow" {...t(0.1)}><i aria-hidden />BENGALURU'S INTELLIGENT WALKING COMPANION</motion.span>
          <motion.h1 {...t(0.25)}>Find your way.<br /><span className="mh-hl">Whatever</span> the <span className="mh-hl mh-hl-b">weather.</span></motion.h1>
          <motion.p className="mh-hero-sub" {...t(0.4)}>Weather-aware routes, community reports and Bengaluru's flood intelligence — bringing everything you need for a smarter walk into one place.</motion.p>
          <motion.div className="mh-hero-cta" {...t(0.55)}>
            <Link to="/explore" className="mh-btn mh-btn-primary">Start Exploring<ArrowRight size={18} className="mh-arrow" aria-hidden /></Link>
            <a href="#how" className="mh-btn mh-btn-ghost" onClick={(e) => { e.preventDefault(); goTo(scroller?.current ?? null, 'how') }}>Discover How It Works</a>
          </motion.div>
          <motion.ul className="mh-trust" {...t(0.7)}>
            {TRUST.map(([Icon, label]) => <li key={label}><Icon size={17} aria-hidden />{label}</li>)}
          </motion.ul>
        </div>
      </div>
      <div className="mh-scrollhint" aria-hidden><span />Scroll</div>
      <p className="mh-sample-tag">Illustrative sample route. Not live Bengaluru conditions. Map data © OpenStreetMap contributors.</p>
    </header>
  )
}
