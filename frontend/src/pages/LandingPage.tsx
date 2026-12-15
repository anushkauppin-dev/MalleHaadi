import { useEffect, useMemo, useRef } from 'react'
import '../landing/landing.css'
import { hasWebGL, useReducedMotion } from '../landing/webgl'
import Community from '../landing/sections/Community'
import Features from '../landing/sections/Features'
import FinalCta from '../landing/sections/FinalCta'
import Footer from '../landing/sections/Footer'
import Hero from '../landing/sections/Hero'
import HowItWorks from '../landing/sections/HowItWorks'
import Intelligence from '../landing/sections/Intelligence'
import Navbar from '../landing/sections/Navbar'
import Problem from '../landing/sections/Problem'
import { MotionContext, ScrollerContext } from '../landing/sections/shared'

export default function LandingPage() {
  const scroller = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const prefs = useMemo(() => ({ reduced, webgl: hasWebGL() }), [reduced])
  useEffect(() => { const prev = document.title; document.title = 'MalleHaadi: find your way, whatever the weather'; return () => { document.title = prev } }, [])
  return (
    <ScrollerContext.Provider value={scroller}>
      <MotionContext.Provider value={prefs}>
        <div ref={scroller} className="mh-root">
          <a href="#problem" className="mh-skip" onClick={(e) => { e.preventDefault(); document.getElementById('problem')?.scrollIntoView() }}>Skip to content</a>
          <Navbar />
          <main>
            <Hero />
            <Problem />
            <Features />
            <HowItWorks />
            <Intelligence />
            <Community />
            <FinalCta />
          </main>
          <Footer />
        </div>
      </MotionContext.Provider>
    </ScrollerContext.Provider>
  )
}
