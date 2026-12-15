import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react'
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom'
import { CloudRain, Droplets, FlaskConical, Megaphone, Map as MapIcon, Navigation, ServerCog, TrafficCone, UserRound, Waves, WifiOff, X, Ellipsis } from 'lucide-react'
import { useIsDesktop } from '../hooks/useMedia'
import { useHealth } from '../hooks/useHealth'
import { SocketProvider, useReportsFeed } from './SocketContext'
import MapCanvas from '../map/MapCanvas'
import MapChrome from '../workspace/MapChrome'
import { uiStore, useUi } from '../workspace/ui'
import { useMap } from '../map/store'
import { useMap3d } from '../map3d/store'

const NAV = [
  { to: '/explore', label: 'Explore', Icon: MapIcon, primary: true },
  { to: '/navigate', label: 'Live Navigation', short: 'Navigate', Icon: Navigation, primary: true },
  { to: '/weather', label: 'Weather', Icon: CloudRain, primary: true },
  { to: '/flood', label: 'Flood Intelligence', short: 'Flood', Icon: Waves, primary: false },
  { to: '/underpasses', label: 'Underpasses', short: 'Underpass', Icon: TrafficCone, primary: false },
  { to: '/reports', label: 'Community Reports', short: 'Reports', Icon: Megaphone, primary: true },
  { to: '/contributions', label: 'My Contributions', short: 'Mine', Icon: UserRound, primary: false },
  { to: '/simulator', label: 'What-if Simulator', short: 'Simulator', Icon: FlaskConical, primary: false },
]

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <Link to="/" aria-label="MalleHaadi home" className="flex items-center gap-2.5">
      <span style={{ width: size, height: size }} className="grid place-items-center rounded-xl bg-brand-700 text-white"><Droplets size={size * 0.52} strokeWidth={2.4} aria-hidden /></span>
      <span className="font-display text-[17px] font-bold tracking-tight text-ink lg:sr-only min-[1600px]:not-sr-only">MalleHaadi</span>
    </Link>
  )
}

function LiveIndicator() {
  const { status } = useReportsFeed()
  const live = status === 'live'
  return (
    <div className={`flex items-center gap-2 text-xs font-semibold ${live ? 'text-clear-strong' : 'text-uncertain-strong'}`} title={live ? 'Receiving live report updates over WebSocket' : 'Reconnecting to live updates'}>
      <span className="relative flex h-2 w-2">
        {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-clear opacity-60" />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${live ? 'bg-clear' : 'bg-uncertain'}`} />
      </span>
      <span className="min-[1600px]:hidden">{live ? 'Live' : status === 'connecting' ? '…' : 'Retry'}</span><span className="hidden min-[1600px]:inline">{live ? 'Live updates' : status === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
    </div>
  )
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-xs">
      <span className="text-ink-mute">{k}</span>
      <span className={`text-right font-semibold ${warn ? 'text-uncertain-strong' : 'text-ink'}`}>{v}</span>
    </div>
  )
}

function ApiStatus({ placement }: { placement: 'sidebar' | 'header' }) {
  const { health, error } = useHealth()
  const [open, setOpen] = useState(false)
  const demo = health?.vision_provider === 'demo-fallback'
  const [geo, geoError, rain] = useMap((s) => [s.geoStatus, s.geoError, s.rainfall] as const)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const label = error ? 'Offline' : !health ? 'Checking' : 'Data'
  const tone = error ? 'pill-blocked' : !health ? 'pill-unknown' : 'pill-clear'
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" className={`pill ${tone} cursor-pointer`} title="Data sources and health">
        {error ? <WifiOff size={12} aria-hidden /> : <ServerCog size={12} aria-hidden />}{label}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[1200]" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Data sources" className={`animate-slide-up card absolute z-[1300] w-72 p-3 shadow-float ${placement === 'sidebar' ? 'bottom-full left-0 mb-2' : 'right-0 top-full mt-2'}`}>
            <p className="eyebrow mb-1">Where data comes from</p>
            {error || !health ? <p className="text-xs text-blocked-strong">Cannot reach the MalleHaadi API.</p> : (
              <>
                <Row k="Routing" v={health.routing_provider === 'graphhopper' ? 'GraphHopper (local)' : health.routing_provider === 'ors' ? 'OpenRouteService' : health.routing_provider === 'osrm' ? 'OSRM public' : 'Unknown'} warn={geo ? !geo.graphhopper.ok : false} />
                <Row k="Road database" v={geo ? (geo.postgis.ok ? `${(geo.postgis.segments ?? 0).toLocaleString('en-IN')} road sections` : 'Not available') : geoError ? 'Not available' : 'Checking'} warn={!!geoError || geo?.postgis.ok === false} />
                <Row k="Rain forecast" v={!rain ? 'Not loaded' : rain.data_mode === 'unavailable' ? 'Not available' : `Open-Meteo, ${rain.data_mode}`} warn={!rain || rain.data_mode === 'unavailable'} />
                <Row k="Image analysis" v={health.vision_provider === 'anthropic' ? 'Anthropic vision' : 'Demo fallback, not real AI'} warn={demo} />
                <Row k="Geocoder" v={health.geocoder ?? 'Unknown'} />
                <Row k="Live clients" v={String(health.ws_clients ?? 0)} />
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

const Map3DExplorer = lazy(() => import('../map3d/Map3DExplorer'))

function MapFrame() {
  const x3 = useMap3d((s) => s.active)
  const bottom = useMap((s) => s.inset.bottom)
  const covered = useUi((s) => s.covered)
  const desktop = useIsDesktop()
  return <div className="absolute inset-0" inert={covered} aria-hidden={covered || undefined} style={{ '--map-bottom': desktop ? '4px' : `${Math.round(bottom)}px` } as CSSProperties}><MapCanvas /><MapChrome />{x3 && <Suspense fallback={null}><Map3DExplorer /></Suspense>}</div>
}

function Shell() {
  const loc = useLocation()
  const immersive = useUi((s) => s.immersive)
  const present = useMap3d((s) => s.presentation)
  const [more, setMore] = useState(false)
  useEffect(() => { setMore(false); uiStore.set({ layersOpen: false, snap: 'half' }) }, [loc.pathname])
  const primary = NAV.filter((n) => n.primary)
  const secondary = NAV.filter((n) => !n.primary)
  const moreActive = secondary.some((n) => loc.pathname.startsWith(n.to))
  return (
    <div className="flex h-full flex-col bg-surface text-ink lg:flex-row">
      {/* a narrow rail keeps the width for the map; full labels return on wide screens */}
      <nav aria-label="Primary" className={`z-40 hidden w-[92px] shrink-0 flex-col border-r border-line bg-white px-2 py-4 lg:flex min-[1600px]:w-[236px] min-[1600px]:px-3 ${present ? '!hidden' : ''}`}>
        <div className="flex justify-center pb-4 min-[1600px]:justify-start min-[1600px]:px-2"><Logo size={40} /></div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto [scrollbar-width:none]">
          {NAV.map(({ to, label, short, Icon }) => (
            <NavLink key={to} to={to} aria-label={label} title={label} className={({ isActive }) => `flex flex-col items-center gap-1 rounded-[14px] px-1 py-2 text-[11px] font-semibold leading-tight transition-colors min-[1600px]:flex-row min-[1600px]:gap-3 min-[1600px]:px-3 min-[1600px]:py-2.5 min-[1600px]:text-sm ${isActive ? 'bg-brand-700 text-white' : 'text-ink-soft hover:bg-brand-50 hover:text-ink'}`}>
              <Icon size={20} aria-hidden /><span className="min-[1600px]:hidden">{short ?? label}</span><span className="hidden min-[1600px]:inline">{label}</span>
            </NavLink>
          ))}
        </div>
        <div className="flex flex-col items-center gap-2.5 border-t border-line pt-3 min-[1600px]:items-start min-[1600px]:px-2"><LiveIndicator /><ApiStatus placement="sidebar" /></div>
      </nav>

      <header className={`z-40 flex h-12 shrink-0 items-center justify-between border-b border-line bg-white px-3 lg:hidden ${immersive ? '!hidden' : ''}`}>
        <Logo size={28} />
        <div className="flex items-center gap-3"><LiveIndicator /><ApiStatus placement="header" /></div>
      </header>

      {/* The map stays mounted for every section. Pages only render panels over it. */}
      <main className="relative isolate min-h-0 flex-1 overflow-hidden">
        <MapFrame />
        <div className={`pointer-events-none absolute inset-0 ${present ? 'invisible' : ''}`} inert={present}><Suspense fallback={null}><Outlet /></Suspense></div>
      </main>

      {more && (
        <div className="fixed inset-0 z-[1400] lg:hidden" role="dialog" aria-label="More pages">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setMore(false)} aria-hidden />
          <div className="animate-slide-up safe-b absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-4 shadow-float">
            <div className="mb-2 flex items-center justify-between"><p className="font-display text-base font-bold">More</p><button onClick={() => setMore(false)} aria-label="Close" className="btn btn-ghost !p-1.5"><X size={18} /></button></div>
            <div className="grid grid-cols-2 gap-2">
              {secondary.map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} className="card-flat flex items-center gap-2.5 px-3 py-3 text-sm font-semibold"><Icon size={18} className="text-brand-600" aria-hidden />{label}</NavLink>
              ))}
            </div>
          </div>
        </div>
      )}

      <nav aria-label="Primary" className={`safe-b z-30 grid shrink-0 grid-cols-5 border-t border-line bg-white lg:hidden ${immersive ? '!hidden' : ''}`}>
        {primary.map(({ to, label, short, Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? 'text-brand-700' : 'text-ink-mute'}`}>
            <Icon size={20} aria-hidden />{short ?? label}
          </NavLink>
        ))}
        <button onClick={() => setMore((m) => !m)} aria-expanded={more} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${moreActive || more ? 'text-brand-700' : 'text-ink-mute'}`}>
          <Ellipsis size={20} aria-hidden />More
        </button>
      </nav>
    </div>
  )
}

export default function AppShell() {
  return <SocketProvider><Shell /></SocketProvider>
}
