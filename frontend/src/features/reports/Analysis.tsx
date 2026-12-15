import { Bot, Info, Sparkles } from 'lucide-react'
import type { ImageAnalysis } from '../../types'
import { catLabel } from './meta'

export default function Analysis({ a }: { a: ImageAnalysis }) {
  const a_lim = a.limitations ?? []
  return (
    <div className="rounded-xl border border-line bg-white p-3.5 text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {a.is_fallback
          ? <span className="inline-flex items-center gap-1.5 rounded-md border border-uncertain/40 bg-uncertain-soft px-2 py-1 text-xs font-semibold text-uncertain-strong"><Bot size={13} />Demo analysis, not real AI</span>
          : <span className="inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-600"><Sparkles size={13} />AI analysis</span>}
        <span className="text-[11px] text-ink-mute">{a.provider}</span>
      </div>
      <p className="text-ink">{a.hazard_detected ? <>Model suggests: <b className="capitalize">{catLabel(a.category)}</b>, <b>{a.severity}</b> severity.</> : 'The model did not flag a hazard. This does not mean the path is safe.'}</p>
      {a.description && <p className="mt-1.5 text-ink-soft">{a.description}</p>}
      <p className="mt-2 text-xs text-ink-soft">Model confidence {Math.round(a.confidence * 100)}%. <b className="text-ink-soft">Model confidence is not a safety probability.</b></p>
      {a.recommended_action && <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-ink-soft"><span className="text-ink-mute">Suggested action: </span>{a.recommended_action}</p>}
      {a.visible_evidence && a.visible_evidence.length > 0 && (
        <div className="mt-2.5"><div className="text-[10px] uppercase tracking-wider text-ink-mute">Visible in the photo</div><ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-ink-soft">{a.visible_evidence.map((v) => <li key={v}>{v}</li>)}</ul></div>
      )}
      {a_lim.length > 0 && <ul className="mt-2.5 list-disc space-y-0.5 pl-5 text-xs text-ink-soft">{a_lim.map((v) => <li key={v}>{v}</li>)}</ul>}
      <p className="mt-2 flex gap-1.5 text-xs text-ink-soft"><Info size={13} className="mt-0.5 shrink-0" /><span>{a.disclaimer}</span></p>
    </div>
  )
}
