import type { ReactNode } from 'react'
import { ExternalLink, RefreshCw, TriangleAlert } from 'lucide-react'

export function Sect({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return <section className="border-t border-line/80 py-3.5 first:border-0"><div className="mb-1.5 flex items-center justify-between gap-2"><h3 className="text-[13px] font-bold text-ink">{title}</h3>{right}</div><div className="text-[13px] leading-relaxed text-ink-soft">{children}</div></section>
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">{rows.filter(([, v]) => v !== undefined).map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-mute">{k}</dt><dd className="min-w-0 break-words font-medium text-ink">{v ?? 'Unknown'}</dd></div>)}</dl>
}
/** A big value with its own label and meaning, so hazard, confidence and time are never merged into one number. */
export function Metric({ label, value, sub, color, muted }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; muted?: boolean }) {
  return (
    <div className="min-w-0 rounded-[14px] bg-field px-3 py-2.5">
      <p className="text-[11.5px] font-medium text-ink-soft">{label}</p>
      <p className={`font-display tnum mt-0.5 flex items-center gap-1.5 text-[19px] font-bold leading-tight ${muted ? 'text-ink-mute' : 'text-ink'}`}>{color && <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white" style={{ background: color }} aria-hidden />}{value}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-snug text-ink-mute">{sub}</p>}
    </div>
  )
}
export function Failed({ what, error, onRetry }: { what: string; error: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-[14px] border border-blocked/30 bg-blocked-soft p-3.5 text-[13px]">
      <p className="flex items-center gap-2 font-semibold text-blocked-strong"><TriangleAlert size={15} aria-hidden />{what}</p><p className="mt-1 text-ink-soft">{error}</p>
      {onRetry && <button type="button" onClick={onRetry} className="btn mt-2.5 !px-3 !py-1.5 !text-[12.5px]"><RefreshCw size={13} aria-hidden />Try again</button>}
    </div>
  )
}
export const Loading = () => <div className="space-y-3 py-1" aria-busy="true" aria-label="Loading details"><div className="skeleton h-6 w-44" /><div className="grid grid-cols-2 gap-2"><div className="skeleton h-16" /><div className="skeleton h-16" /></div><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-4/5" /><div className="skeleton h-24 w-full" /></div>
export const Ext = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 text-[12.5px]">{children}<ExternalLink size={12} aria-hidden /></a>
