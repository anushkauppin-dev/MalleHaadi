import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'

export function Panel({ title, subtitle, right, children, className = '', step }: { title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; step?: number }) {
  return (
    <section className={`rounded-2xl border border-line bg-white shadow-card ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-2 px-5 pt-5">
          <div className="flex min-w-0 items-start gap-3">
            {step && <StepBadge n={step} />}
            <div className="min-w-0">
              {title && <h2 className="font-display text-base font-semibold tracking-tight text-ink">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
            </div>
          </div>
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function StepBadge({ n, done, todo }: { n: number | string; done?: boolean; todo?: boolean }) {
  return <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${todo ? 'bg-brand-100 text-brand-700' : done ? 'bg-clear text-white' : 'bg-brand-800 text-white'}`}>{n}</span>
}

export function Sk({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-brand-100/70 ${className}`} aria-hidden />
}

export function ErrorState({ message, onRetry, title = 'Could not load data' }: { message: string; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-2xl border border-blocked/30 bg-blocked-soft p-4 text-sm">
      <div className="flex items-center gap-2 font-semibold text-blocked-strong"><AlertTriangle size={16} />{title}</div>
      <p className="text-ink-soft">{message}</p>
      {onRetry && <button onClick={onRetry} className={btnCls + ' mt-1 !py-1.5 text-xs'}><RefreshCw size={13} />Try again</button>}
    </div>
  )
}

export function Empty({ title, hint, icon }: { title: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-white px-4 py-8 text-center">
      <div className="text-ink-mute">{icon ?? <Inbox size={22} />}</div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {hint && <p className="max-w-sm text-sm text-ink-soft">{hint}</p>}
    </div>
  )
}

export function Banner({ tone, icon, children }: { tone: 'warn' | 'info' | 'violet' | 'bad' | 'good'; icon?: ReactNode; children: ReactNode }) {
  const t = {
    warn: 'border-uncertain/40 bg-uncertain-soft text-uncertain-strong',
    info: 'border-rain/30 bg-rain-soft text-rain-strong',
    violet: 'border-hist/30 bg-hist-soft text-hist-strong',
    bad: 'border-blocked/40 bg-blocked-soft text-blocked-strong',
    good: 'border-clear/40 bg-clear-soft text-clear-strong',
  }[tone]
  return <div className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${t}`}>{icon && <span className="mt-0.5 shrink-0">{icon}</span>}<div>{children}</div></div>
}

export function Pill({ children, color = '#475860', title }: { children: ReactNode; color?: string; title?: string }) {
  return <span title={title} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={{ color, borderColor: color + '40', background: color + '17' }}>{children}</span>
}

export const inputCls = 'w-full rounded-xl border border-line bg-field px-3.5 py-2.5 text-[15px] text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200'
export const btnCls = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink transition hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
export const btnPrimary = 'inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
