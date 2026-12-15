import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { createStore, useStore } from '../map/createStore'

type Tone = 'worse' | 'better' | 'neutral'
interface Toast { id: number; message: string; tone: Tone; action?: { label: string; run: () => void } }
const store = createStore<{ list: Toast[] }>({ list: [] })
const dismiss = (id: number) => store.set((s) => ({ list: s.list.filter((t) => t.id !== id) }))
export const toast = (message: string, tone: Tone = 'neutral', action?: Toast['action']) => store.set((s) => ({ list: [...s.list.slice(-1), { id: Date.now() + Math.random(), message, tone, action }] }))

const LOOK = { worse: ['border-blocked/40 text-blocked-strong', AlertTriangle], better: ['border-clear/40 text-clear-strong', CheckCircle2], neutral: ['border-brand-300 text-brand-600', Info] } as const
function Item({ t }: { t: Toast }) {
  useEffect(() => { const i = setTimeout(() => dismiss(t.id), 8000); return () => clearTimeout(i) }, [t.id])
  const [cls, Icon] = LOOK[t.tone]
  return (
    <div className={`animate-slide-up pointer-events-auto flex max-w-md items-start gap-2.5 rounded-[14px] border bg-white px-3.5 py-2.5 text-[13px] shadow-float ${cls}`}>
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden /><p className="flex-1 text-ink">{t.message}{t.action && <button type="button" className="link ml-2" onClick={() => { t.action!.run(); dismiss(t.id) }}>{t.action.label}</button>}</p>
      <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-ink-mute hover:text-ink"><X size={15} /></button>
    </div>
  )
}
export default function Toaster() {
  const list = useStore(store, (s) => s.list)
  return <div role="status" aria-live="polite" className="flex flex-col items-start gap-2 lg:items-center">{list.map((t) => <Item key={t.id} t={t} />)}</div>
}
