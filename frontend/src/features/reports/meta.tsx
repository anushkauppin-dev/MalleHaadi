import { AlertOctagon, Bot, CircleHelp, Clock, Construction, Droplets, Footprints, HelpCircle, ShieldAlert, ShieldCheck, Sparkles, Route, TreeDeciduous, Waves, type LucideIcon } from 'lucide-react'
import type { Category, ReportStatus, Severity } from './types'
import { Pill } from '../shared/ui'

export const CATEGORIES: { id: Category; label: string; icon: LucideIcon }[] = [
  { id: 'waterlogging', label: 'Waterlogging', icon: Droplets },
  { id: 'flooding', label: 'Flooding', icon: Waves },
  { id: 'fallen_tree', label: 'Fallen tree', icon: TreeDeciduous },
  { id: 'damaged_footpath', label: 'Damaged footpath', icon: Footprints },
  { id: 'blocked_pedestrian_path', label: 'Blocked pedestrian path', icon: Construction },
  { id: 'open_manhole', label: 'Open manhole', icon: AlertOctagon },
  { id: 'underpass_obstruction', label: 'Underpass obstruction', icon: Route },
  { id: 'other', label: 'Other', icon: CircleHelp },
]
export const catLabel = (c: string) => (c === 'road_obstruction' ? 'Blocked pedestrian path' : CATEGORIES.find((x) => x.id === c)?.label ?? c.replace(/_/g, ' '))
export const SEVERITIES: Severity[] = ['low', 'medium', 'high']
export const SEV_COLOR: Record<Severity, string> = { low: '#8f5a08', medium: '#a8541a', high: '#d6452d' }

export const STATUS_META: Record<ReportStatus, { label: string; color: string; icon: LucideIcon; hint: string }> = {
  UNVERIFIED: { label: 'Unverified', color: '#6f8790', icon: HelpCircle, hint: 'No one has confirmed this report yet' },
  AI_ANALYZED: { label: 'AI analysed', color: '#1d5c97', icon: Sparkles, hint: 'Photo was analysed by a model. Not proof of authenticity.' },
  COMMUNITY_CORROBORATED: { label: 'Corroborated', color: '#0a7556', icon: ShieldCheck, hint: 'Confirmed by other community members' },
  DISPUTED: { label: 'Disputed', color: '#8f5a08', icon: ShieldAlert, hint: 'Community members dispute this report' },
  EXPIRED: { label: 'Expired', color: '#6b7d86', icon: Clock, hint: 'Older than 12 hours; no longer counted' },
}

export function StatusBadge({ status, fallback }: { status: ReportStatus; fallback?: boolean }) {
  const base = STATUS_META[status] ?? STATUS_META.UNVERIFIED
  const m = status === 'AI_ANALYZED' && fallback ? { ...base, label: 'Demo analysis', hint: 'Demo fallback analysis, not real AI' } : base
  const I = m.icon
  return <Pill color={m.color} title={m.hint}><I size={11} />{m.label}</Pill>
}

export function DemoBadge() { return <Pill color="#8f5a06" title="Seeded illustrative report, not from a real person"><Bot size={11} />Demo report</Pill> }
