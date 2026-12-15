import { AlertTriangle, Ban, CheckCircle2, CircleHelp, CloudRain, FlaskConical } from 'lucide-react'
import type { Provider, RainLevel, ReportStatus, RouteStatus } from '../types'
import { STATUS_LABEL } from '../services/format'

export const STATUS_META: Record<RouteStatus, { label: string; pill: string; Icon: typeof Ban; hint: string }> = {
  CLEAR: { label: 'Clear', pill: 'pill-clear', Icon: CheckCircle2, hint: 'Recent ground reports show the path passable' },
  BLOCKED: { label: 'Blocked', pill: 'pill-blocked', Icon: Ban, hint: 'Credible fresh hazard on the route' },
  UNCERTAIN: { label: 'Uncertain', pill: 'pill-uncertain', Icon: AlertTriangle, hint: 'Unconfirmed or conflicting evidence' },
  UNKNOWN: { label: 'Unknown', pill: 'pill-unknown', Icon: CircleHelp, hint: 'No recent ground observations' },
}

/** Status is conveyed by icon + text + colour (and a matching line pattern on the map). */
export function StatusBadge({ status, size = 'md' }: { status: RouteStatus; size?: 'sm' | 'md' }) {
  const m = STATUS_META[status]
  return (
    <span title={m.hint} className={`pill ${m.pill} ${size === 'sm' ? '!px-2 !py-0.5 !text-[11px]' : ''}`}>
      <m.Icon size={size === 'sm' ? 11 : 13} aria-hidden /> {m.label}
    </span>
  )
}

const RS_PILL: Record<ReportStatus, string> = {
  UNVERIFIED: 'pill-unknown', AI_ANALYZED: 'pill-rain', COMMUNITY_CORROBORATED: 'pill-clear', DISPUTED: 'pill-blocked', EXPIRED: 'pill-unknown',
}
export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  return <span className={`pill ${RS_PILL[status]} !text-[11px] !py-0.5`}>{STATUS_LABEL[status]}</span>
}

export function DemoBadge({ label = 'Seeded demo data' }: { label?: string }) {
  return <span className="pill pill-uncertain !text-[11px] !py-0.5"><FlaskConical size={11} aria-hidden />{label}</span>
}
export function FallbackBadge({ label }: { label: string }) {
  return <span className="pill pill-uncertain !text-[11px] !py-0.5"><FlaskConical size={11} aria-hidden />{label}</span>
}

export const PROVIDER_LABEL: Record<Provider, string> = { graphhopper: 'GraphHopper (OpenStreetMap roads)', ors: 'OpenRouteService (live)', osrm: 'OSRM (live)', 'demo-fallback': 'Demo fallback route' }
export function ProviderBadge({ provider, short }: { provider: Provider; short?: boolean }) {
  if (provider === 'demo-fallback') return <FallbackBadge label={short ? 'Demo fallback route' : 'Demo fallback route, not a real path'} />
  return <span className="pill !text-[11px] !py-0.5">{short ? ({ graphhopper: 'GraphHopper', ors: 'ORS', osrm: 'OSRM' }[provider] ?? provider) : PROVIDER_LABEL[provider] ?? provider}</span>
}

export function RainBadge({ level }: { level: RainLevel }) {
  return <span className="pill pill-rain !text-[11px] !py-0.5"><CloudRain size={11} aria-hidden />{level === 'unknown' ? 'Rain unknown' : level === 'none' ? 'No rain expected' : `${level} rain expected`}</span>
}
