import { Link } from 'react-router-dom'
import { Logo, goTo, useScroller } from './shared'

export default function Footer() {
  const scroller = useScroller()
  const go = (id: string) => (e: React.MouseEvent) => { e.preventDefault(); goTo(scroller?.current ?? null, id) }
  return (
    <footer className="mh-footer">
      <div className="mh-wrap">
        <div className="mh-foot-grid">
          <div>
            <a href="#home" className="mh-brand" onClick={go('home')} style={{ padding: 0 }}><Logo />MalleHaadi</a>
            <p style={{ margin: '14px 0 0', maxWidth: '36ch', lineHeight: 1.6, fontSize: 14 }}>Find your way, whatever the weather. A walking companion for Bengaluru.</p>
          </div>
          <div><h4>Product</h4><a href="#features" onClick={go('features')}>Features</a><a href="#how" onClick={go('how')}>How it works</a><a href="#intelligence" onClick={go('intelligence')}>Intelligence</a></div>
          <div><h4>App</h4><Link to="/explore">Explore routes</Link><Link to="/weather">Weather</Link><Link to="/flood">Flood map</Link><Link to="/underpasses">Underpasses</Link></div>
          <div><h4>Community</h4><a href="#community" onClick={go('community')}>Overview</a><Link to="/reports">Reports</Link><Link to="/contributions">My contributions</Link></div>
        </div>
        <div className="mh-disclaim">
          <p style={{ margin: 0 }}><b style={{ color: '#fff' }}>What MalleHaadi is not.</b> It is a decision aid, not a guarantee. It does not promise that any route is safe or passable, it does not treat past flooding as proof of flooding today, its forecasts cover a grid cell and not a single street, and community reports are not verified unless others agree.</p>
          <p style={{ margin: 0 }}>All 3D models, markers and figures on this page are illustrative samples. Live data lives in the app.</p>
          <p style={{ margin: 0 }}>© MalleHaadi. Made for Bengaluru's monsoons.</p>
        </div>
      </div>
    </footer>
  )
}
