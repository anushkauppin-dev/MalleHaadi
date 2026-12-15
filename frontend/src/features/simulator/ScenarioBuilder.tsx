import { CloudRain, Loader2, MousePointerClick, Play, TriangleAlert, X } from 'lucide-react'
import { useAsync } from '../../hooks/useAsync'
import { geoApi } from '../../services/geoApi'
import { Failed } from '../../workspace/details/parts'
import { addDraft, eventLabel, removeDraft, replaceDraft, simStore, useSim, type Draft } from './simStore'

function RainControls({ d }: { d: Draft }) {
  const e = d.event
  if (e.type !== 'heavy_rainfall') return null
  const put = (p: Partial<typeof e>) => { const n = { ...e, ...p }; replaceDraft(d.key, eventLabel(n), n) }
  return (
    <div className="mt-2 grid grid-cols-2 gap-3 text-[12px] text-ink-soft">
      <label>How hard: <b className="tnum text-ink">{e.mm_per_h} mm/h</b><input type="range" min={5} max={120} step={5} value={e.mm_per_h} onChange={(x) => put({ mm_per_h: Number(x.target.value) })} className="rr-range block w-full" /></label>
      <label>How long: <b className="tnum text-ink">{e.duration_h} h</b><input type="range" min={1} max={12} step={1} value={e.duration_h} onChange={(x) => put({ duration_h: Number(x.target.value) })} className="rr-range block w-full" /></label>
    </div>
  )
}

export default function ScenarioBuilder({ ready, running, error, onRun }: { ready: boolean; running: boolean; error: string | null; onRun: () => void }) {
  const [drafts, presetId] = useSim((s) => [s.drafts, s.presetId] as const)
  const presets = useAsync('presets', () => geoApi.simPresets())
  return (
    <div className="space-y-4 p-4">
      <section>
        <h2 className="font-display text-[15px] font-bold">What happens?</h2>
        {presets.error ? <div className="mt-2"><Failed what="Scenarios are not available" error={presets.error} onRetry={presets.reload} /></div> : (
          <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Ready-made scenarios">
            {!presets.data && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-16" />)}
            {presets.data?.presets.map((p) => (
              <button key={p.id} type="button" aria-pressed={presetId === p.id} title={p.description} onClick={() => simStore.set({ presetId: p.id, drafts: p.events.map((event) => ({ key: JSON.stringify(event), label: eventLabel(event), event })) })}
                className={`rounded-[14px] border px-3 py-2.5 text-left transition-colors ${presetId === p.id ? 'border-uncertain-strong bg-uncertain-soft' : 'border-line bg-white hover:border-brand-300'}`}>
                <span className="block text-[13px] font-semibold leading-snug">{p.label}</span><span className="mt-0.5 block text-[11.5px] leading-snug text-ink-soft">{p.description}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-2.5 flex items-start gap-2 text-[12.5px] text-ink-soft"><MousePointerClick size={15} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />Or tap a road or an underpass on the map to close it.</p>
      </section>
      <section aria-label="Your scenario">
        <div className="flex items-center justify-between"><h2 className="font-display text-[15px] font-bold">Your scenario</h2>{!drafts.some((d) => d.event.type === 'heavy_rainfall') && <button type="button" className="link inline-flex items-center gap-1 text-[12.5px]" onClick={() => { const e = { type: 'heavy_rainfall' as const, mm_per_h: 40, duration_h: 2 }; addDraft(eventLabel(e), e) }}><CloudRain size={13} aria-hidden />Add rain</button>}</div>
        {drafts.length === 0 ? <p className="mt-1 text-[13px] text-ink-soft">Nothing added yet.</p> : (
          <ul className="mt-2 space-y-2">{drafts.map((d, i) => <li key={i} className="rounded-[14px] border border-uncertain/40 bg-white px-3 py-2.5 text-[13px]"><div className="flex items-start gap-2"><span className="min-w-0 flex-1 font-medium">{d.label}</span><button type="button" aria-label={`Remove: ${d.label}`} onClick={() => removeDraft(d.key)} className="text-ink-mute hover:text-ink"><X size={15} /></button></div><RainControls d={d} /></li>)}</ul>
        )}
      </section>
      {error && <p role="alert" className="flex items-start gap-2 rounded-[14px] bg-blocked-soft px-3 py-2.5 text-[13px] text-blocked-strong"><TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
      <div className="sticky bottom-0 -mx-4 -mb-4 border-t border-line bg-white px-4 py-3">
        <button type="button" onClick={onRun} disabled={!ready || !drafts.length || running} className="btn btn-primary w-full">{running ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Play size={16} aria-hidden />}{running ? 'Simulating' : 'Run simulation'}</button>
        <p className="mt-1.5 text-center text-[11.5px] text-ink-mute">{!ready ? 'Choose a start and a destination first.' : !drafts.length ? 'Add at least one event.' : 'Only a calculation. Real data is not changed.'}</p>
      </div>
    </div>
  )
}
