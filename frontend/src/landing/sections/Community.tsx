import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Camera, Check, ImagePlus, MapPin, ThumbsUp } from 'lucide-react'
import { Reveal, useMotionPrefs } from './shared'

const FLOW = [
  { Icon: MapPin, c: '#FFD166', t: 'Spot something on your walk', d: 'Water across the path, a blocked underpass, or a path that is fine.' },
  { Icon: Camera, c: '#62BDF5', t: 'Take a photo', d: 'A quick photo shows what you see. Location comes from where you are.' },
  { Icon: ImagePlus, c: '#FF806E', t: 'Submit the report', d: 'The report appears for nearby walkers, marked as not yet verified.' },
  { Icon: ThumbsUp, c: '#35D5CE', t: 'Neighbours confirm or dispute', d: 'Agreement builds trust. Reports age out, so old information fades.' },
] as const

function Screen({ i }: { i: number }) {
  return (
    <div className="mh-screen" aria-hidden>
      <div className="mh-screen-top"><MapPin size={16} color="#FF806E" />Near Hebbal flyover<span style={{ marginLeft: 'auto', fontSize: 10, fontWeight: 700, color: '#7a8c94' }}>SAMPLE</span></div>
      <AnimatePresence mode="wait">
        <motion.div key={i} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }} style={{ padding: '4px 14px' }}>
          {i === 0 && (<div><div style={{ height: 190, borderRadius: 20, background: 'linear-gradient(135deg,#BFE9F7,#DDF3E6)', position: 'relative', overflow: 'hidden' }}>
            <svg viewBox="0 0 240 190" width="100%" height="100%"><path d="M-10 120q60-40 120-6t140-18" stroke="#fff" strokeWidth="22" fill="none" /><path d="M-10 120q60-40 120-6t140-18" stroke="#3A4D5C" strokeWidth="2" strokeDasharray="6 8" fill="none" /><ellipse cx="116" cy="118" rx="44" ry="13" fill="#3DB5E8" opacity=".85" /></svg>
            <span className="mh-pill" style={{ position: 'absolute', left: 10, top: 10, fontSize: 11 }}>Water on the path</span></div>
            <p style={{ margin: '12px 2px 0', fontSize: 13, fontWeight: 600 }}>You are here. Report what you see.</p></div>)}
          {i === 1 && (<div style={{ height: 250, borderRadius: 22, background: '#102A36', position: 'relative', display: 'grid', placeItems: 'center' }}>
            <div style={{ position: 'absolute', inset: 14, border: '2px solid rgba(255,255,255,.4)', borderRadius: 14 }} /><div style={{ width: 60, height: 60, borderRadius: '50%', border: '4px solid #fff', display: 'grid', placeItems: 'center' }}><div style={{ width: 44, height: 44, borderRadius: '50%', background: '#fff' }} /></div></div>)}
          {i === 2 && (<div><div style={{ height: 110, borderRadius: 18, background: 'linear-gradient(135deg,#9CD3EE,#5FB0DA)', display: 'grid', placeItems: 'center', color: '#fff' }}><Camera size={34} /></div>
            <div style={{ margin: '12px 0 8px', padding: '10px 12px', borderRadius: 14, background: '#fff', fontSize: 13, fontWeight: 600 }}>Water across the path</div>
            <div style={{ padding: '12px', borderRadius: 14, background: '#102A36', color: '#fff', textAlign: 'center', fontWeight: 700, fontSize: 14 }}>Send report</div></div>)}
          {i === 3 && (<div style={{ display: 'grid', gap: 10 }}>
            <div style={{ padding: 14, borderRadius: 18, background: '#fff', boxShadow: '0 10px 20px -14px rgba(16,42,54,.5)' }}><b style={{ fontSize: 13 }}>Water across the path</b><div style={{ fontSize: 11.5, color: '#7a8c94', margin: '2px 0 10px' }}>Not yet verified · 4 min ago</div>
              <div style={{ display: 'flex', gap: 8 }}><span className="mh-pill" style={{ background: '#D7F4E8' }}><Check size={13} />2 confirm</span><span className="mh-pill" style={{ background: '#FFE1DA' }}>0 dispute</span></div></div>
            <div style={{ padding: 12, borderRadius: 16, background: 'rgba(53,213,206,.2)', fontSize: 12.5, lineHeight: 1.45 }}>Sample screen. In the real app, people confirm or dispute a report, and old reports expire.</div></div>)}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

export default function Community() {
  const { reduced } = useMotionPrefs()
  const [i, setI] = useState(0)
  const [hold, setHold] = useState(false)
  useEffect(() => {
    if (reduced || hold) return
    const t = setInterval(() => setI((x) => (x + 1) % FLOW.length), 3200)
    return () => clearInterval(t)
  }, [reduced, hold])
  return (
    <section id="community" className="mh-section mh-comm" aria-labelledby="comm-h">
      <div className="mh-wrap mh-comm-grid">
        <div>
          <Reveal><p className="mh-eyebrow">Community</p></Reveal>
          <Reveal delay={0.05}><h2 id="comm-h" className="mh-h2">Every observation makes the city smarter.</h2></Reveal>
          <Reveal delay={0.1}><p className="mh-lead">Forecasts cannot see a single street. The people walking it can. MalleHaadi turns what neighbours notice into something the next walker can use.</p></Reveal>
          <ul className="mh-flow-list" aria-label="How a community report works">
            {FLOW.map((f, n) => (
              <li key={f.t} data-on={n === i} style={{ ['--c' as string]: f.c }} onMouseEnter={() => { setHold(true); setI(n) }} onMouseLeave={() => setHold(false)}>
                <span className="ic" aria-hidden><f.Icon size={21} /></span><span><b>{f.t}</b><span className="d">{f.d}</span></span>
              </li>
            ))}
          </ul>
          <Reveal><Link to="/reports" className="mh-btn mh-btn-sun">Explore the Community<ArrowRight size={18} className="mh-arrow" aria-hidden /></Link></Reveal>
          <p className="mh-comm-note">Reports are not verified automatically. A report counts for more once other people agree, and it fades with time.</p>
        </div>
        <Reveal><div className="mh-phone"><Screen i={i} /></div></Reveal>
      </div>
    </section>
  )
}
