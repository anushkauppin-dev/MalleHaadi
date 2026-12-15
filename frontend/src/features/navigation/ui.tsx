import type { ReactNode } from 'react'
import { AlertTriangle, ArrowUp, CornerDownLeft, CornerDownRight, CornerUpLeft, CornerUpRight, Flag, MoveUpLeft, MoveUpRight, RefreshCw, RotateCw, Undo2 } from 'lucide-react'
import type { Step } from './types'

export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
export const btnGhost = 'inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
export const btnSmall = '!px-3 !py-1.5 !text-[13px]'
export const inputCls = 'w-full rounded-xl border border-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-mute focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-200'
export const cardCls = 'rounded-2xl border border-line bg-card shadow-card'

const PILL: Record<string, string> = {
  CLEAR: 'bg-clear-soft text-clear-strong',
  BLOCKED: 'bg-blocked-soft text-blocked-strong',
  UNCERTAIN: 'bg-uncertain-soft text-uncertain-strong',
  UNKNOWN: 'bg-unknown-soft text-unknown-strong',
}
const PILL_DOT: Record<string, string> = { CLEAR: 'bg-clear', BLOCKED: 'bg-blocked', UNCERTAIN: 'bg-uncertain', UNKNOWN: 'bg-unknown' }
const PILL_LABEL: Record<string, string> = { CLEAR: 'Clear', BLOCKED: 'Waterlogged or blocked', UNCERTAIN: 'Uncertain', UNKNOWN: 'Not reported yet' }
export function StatusPill({ status, short }: { status: string; short?: boolean }) {
  const label = short && status === 'BLOCKED' ? 'Blocked' : PILL_LABEL[status] ?? status
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL[status] ?? PILL.UNKNOWN}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${PILL_DOT[status] ?? PILL_DOT.UNKNOWN}`} aria-hidden />{label}
    </span>
  )
}

export function Spinner({ className = '' }: { className?: string }) {
  return <RefreshCw size={14} className={`animate-spin motion-reduce:animate-none ${className}`} aria-hidden />
}

export function Skel({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-brand-100/70 motion-reduce:animate-none ${className}`} />
}

export function ErrorBox({ title, message, onRetry, children }: { title: string; message: string; onRetry?: () => void; children?: ReactNode }) {
  return (
    <div role="alert" className="rounded-2xl border border-blocked/30 bg-blocked-soft p-4 text-sm text-blocked-strong">
      <div className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden />{title}</div>
      <p className="mt-1">{message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {onRetry && <button onClick={onRetry} className={`${btnGhost} ${btnSmall}`}><RefreshCw size={13} aria-hidden />Try again</button>}
        {children}
      </div>
    </div>
  )
}

export function ManeuverIcon({ step, size = 28 }: { step: Pick<Step, 'maneuver' | 'modifier'> | null; size?: number }) {
  const p = { size, strokeWidth: 2.4, 'aria-hidden': true as const }
  if (!step) return <ArrowUp {...p} />
  const { maneuver: m, modifier: mod } = step
  if (m === 'arrive') return <Flag {...p} />
  if (m === 'roundabout' || m === 'rotary' || m === 'roundabout turn' || m === 'exit roundabout') return <RotateCw {...p} />
  switch (mod) {
    case 'left': return <CornerUpLeft {...p} />
    case 'right': return <CornerUpRight {...p} />
    case 'slight left': return <MoveUpLeft {...p} />
    case 'slight right': return <MoveUpRight {...p} />
    case 'sharp left': return <CornerDownLeft {...p} />
    case 'sharp right': return <CornerDownRight {...p} />
    case 'uturn': return <Undo2 {...p} />
    default: return <ArrowUp {...p} />
  }
}
