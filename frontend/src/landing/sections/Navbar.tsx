import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Menu, X } from 'lucide-react'
import { Logo, goTo, useScroller } from './shared'

const LINKS = [['home', 'Home'], ['features', 'Features'], ['how', 'How It Works'], ['intelligence', 'Bengaluru Intelligence'], ['community', 'Community']] as const

export default function Navbar() {
  const scroller = useScroller()
  const [active, setActive] = useState('home')
  const [solid, setSolid] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const el = scroller?.current
    if (!el) return
    const onScroll = () => {
      setSolid(el.scrollTop > 40)
      const mid = el.getBoundingClientRect().top + el.clientHeight * 0.35
      let cur = 'home'
      for (const [id] of LINKS) { const s = document.getElementById(id); if (s && s.getBoundingClientRect().top <= mid) cur = id }
      setActive(cur)
    }
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [scroller])

  const go = (id: string) => (e: React.MouseEvent) => { e.preventDefault(); setOpen(false); goTo(scroller?.current ?? null, id) }
  return (
    <>
      <nav className="mh-nav" data-solid={solid} aria-label="Main">
        <a href="#home" className="mh-brand" onClick={go('home')} aria-label="MalleHaadi, back to top"><Logo />MalleHaadi</a>
        <div className="mh-links">
          {LINKS.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={active === id} onClick={go(id)}>{label}</a>)}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Link to="/explore" className="mh-btn mh-btn-primary mh-nav-cta">Get Started<ArrowRight size={16} className="mh-arrow" aria-hidden /></Link>
          <button type="button" className="mh-burger" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div className="mh-mobile" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 400, damping: 32 }}>
            {LINKS.map(([id, label]) => <a key={id} href={`#${id}`} onClick={go(id)}>{label}</a>)}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
