import { AnimatePresence, motion } from 'framer-motion'
import { CloudRain, Footprints, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { ROUTE_A, ROUTE_B } from './routeData'
import type { MapVariant } from './LandingMap'

const fmtKm = (m: number) => `${(m / 1000).toFixed(1)} km`
const fmtMin = (s: number) => `${Math.round(s / 60)} min`
const BARS = [20, 38, 62, 80, 70, 42]            // sample hourly rain intensity (illustrative)

function Card({ className = '', delay = 0, children, label }: { className?: string; delay?: number; children: ReactNode; label: string }) {
  return (
    <motion.aside className={`mh-ui ${className}`} aria-label={label} initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, transition: { duration: 0.15 } }} transition={{ duration: 0.55, delay, ease: [0.2, 0.8, 0.2, 1] }}>
      {children}
    </motion.aside>
  )
}
const Sample = () => <span className="mh-ui-chip">Sample</span>

/** Compact product-style panels over the map. Every figure here is an illustration (or comes from the stored sample route) and says so. */
export default function MapPanels({ variant, step, ready, reduced, progRef }: { variant: MapVariant; step: number; ready: boolean; reduced: boolean; progRef: (el: HTMLElement | null) => void }) {
  const hero = variant === 'hero', problem = variant === 'problem'
  if (!ready || variant === 'intelligence') return null
  const D = (d: number) => (reduced ? 0 : d)
  return (
    <div className="mh-ui-layer">
      <AnimatePresence>
        {(hero || (problem && step >= 1)) && (
          <Card key="rain" className="mh-ui-tl" delay={D(hero ? 3.4 : 0.1)} label="Sample rain forecast">
            <div className="mh-ui-head"><span className="mh-ui-ic" style={{ background: '#E4F2FC', color: '#2478B8' }}><CloudRain size={15} aria-hidden /></span><b>Rain forecast</b><Sample /></div>
            <p className="mh-ui-big">Moderate<small> · 75% chance</small></p>
            <div className="mh-ui-bars" aria-hidden>{BARS.map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 0.06}s` }} />)}</div>
            <p className="mh-ui-foot">Next 6 h · area forecast, not your street</p>
          </Card>
        )}
        {(hero || (problem && step === 2)) && (
          <Card key="alert" className={hero ? 'mh-ui-tr' : 'mh-ui-tl mh-ui-low'} delay={D(hero ? 3.7 : 0.15)} label="Sample underpass alert">
            <div className="mh-ui-head"><span className="mh-ui-ic" style={{ background: '#FDE6E1', color: '#C23A25' }}><TriangleAlert size={15} aria-hidden /></span><b>Underpass alert</b><Sample /></div>
            <p className="mh-ui-line">KR Circle underpass is on record as flood-prone. A sample report says it may be obstructed.</p>
          </Card>
        )}
        {problem && step >= 3 && (
          <Card key="compare" className="mh-ui-bl" delay={D(0.15)} label="Sample route comparison">
            <div className="mh-ui-head"><span className="mh-ui-ic" style={{ background: '#E2F4EE', color: '#0B7C5A' }}><Footprints size={15} aria-hidden /></span><b>Two routes</b><Sample /></div>
            <p className="mh-ui-row"><i style={{ background: '#0FA77B' }} />Route A<span>{fmtKm(ROUTE_A.distance_m)} · {fmtMin(ROUTE_A.duration_s)}</span></p>
            <p className="mh-ui-line">Passes one documented underpass.</p>
            <p className="mh-ui-row"><i style={{ background: '#3B9DD8' }} />Route B<span>{fmtKm(ROUTE_B.distance_m)} · {fmtMin(ROUTE_B.duration_s)}</span></p>
            <p className="mh-ui-line">Avoids it, {fmtMin(ROUTE_B.duration_s - ROUTE_A.duration_s)} longer.</p>
          </Card>
        )}
        {hero && (
          <Card key="evidence" className="mh-ui-br" delay={D(4.0)} label="Sample route evidence">
            <div className="mh-ui-head"><span className="mh-ui-ic" style={{ background: '#E2F4EE', color: '#0B7C5A' }}><ShieldAlert size={15} aria-hidden /></span><b>Route evidence</b><Sample /></div>
            <p className="mh-ui-row">Route A<span>{fmtKm(ROUTE_A.distance_m)} · {fmtMin(ROUTE_A.duration_s)}</span></p>
            <ul className="mh-ui-ev">
              <li data-k="ok">Rain forecast checked</li>
              <li data-k="warn">1 documented underpass</li>
              <li data-k="none">No recent reports: limited live evidence</li>
            </ul>
          </Card>
        )}
      </AnimatePresence>
      {(hero || problem) && (
        <div className="mh-prog" ref={progRef} data-km={reduced ? (ROUTE_A.distance_m / 1000).toFixed(1) : '0.0'} style={reduced ? { ['--p' as string]: 1 } : undefined} aria-hidden><span>Sample walk</span><i><b /></i></div>
      )}
    </div>
  )
}
