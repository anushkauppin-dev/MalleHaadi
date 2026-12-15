import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Reveal } from './shared'

const Cloud = ({ w, style }: { w: number; style: React.CSSProperties }) => (
  <svg className="mh-final-cloud" width={w} viewBox="0 0 200 90" style={style} aria-hidden><g fill="#fff"><circle cx="60" cy="56" r="30" /><circle cx="100" cy="40" r="36" /><circle cx="142" cy="56" r="28" /><rect x="40" y="56" width="124" height="30" rx="15" /></g></svg>
)
export default function FinalCta() {
  return (
    <section className="mh-final" aria-labelledby="final-h">
      <Cloud w={260} style={{ left: '4%', top: '12%' }} /><Cloud w={200} style={{ right: '6%', top: '22%', animationDelay: '-8s' }} /><Cloud w={320} style={{ left: '38%', bottom: '-4%', opacity: 0.6 }} />
      <div className="mh-wrap">
        <Reveal><h2 id="final-h">Your next walk<br />starts smarter.</h2></Reveal>
        <Reveal delay={0.1}><p>Pick a destination and see which walking routes are worth taking today, and why.</p></Reveal>
        <Reveal delay={0.2}><Link to="/explore" className="mh-btn mh-btn-primary" style={{ fontSize: 17, padding: '18px 34px' }}>Start Navigating<ArrowRight size={19} className="mh-arrow" aria-hidden /></Link></Reveal>
      </div>
    </section>
  )
}
