import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, MapPin, Send, ImageOff, AlertTriangle } from 'lucide-react'
import type { Category, Picked, Report, Severity } from './types'
import { inBengaluru } from './types'
import { CATEGORIES, SEVERITIES, SEV_COLOR, StatusBadge, catLabel } from './meta'
import LocationStep from './LocationStep'
import CameraCapture from './CameraCapture'
import Analysis from './Analysis'
import { ApiError, postFormProgress, imageUrl } from '../shared/api'
import { getClientId } from '../../services/clientId'
import { Banner, StepBadge, btnCls, btnPrimary, inputCls } from '../shared/ui'

const STEPS = ['Location', 'Photo', 'Category', 'Description', 'Review', 'Submit'] as const

function initial() {
  const p = new URLSearchParams(window.location.search)
  const lat = parseFloat(p.get('lat') ?? ''), lng = parseFloat(p.get('lng') ?? '')
  const pick: Picked | null = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, source: 'map', label: 'Location carried over from the previous page' } : null
  const c = p.get('category')
  const category = CATEGORIES.some((x) => x.id === c) ? (c as Category) : null
  return { pick, category }
}

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 413) return 'The photo is too large (limit 8 MB). Retake it and try again.'
    if (e.status === 415) return 'That image type is not supported. Use JPEG, PNG or WebP.'
    if (e.status === 422) return `The report was rejected: ${e.message}`
    return e.message
  }
  return 'Something went wrong while sending the report.'
}

export default function ReportFlow({ onViewDashboard }: { onViewDashboard: (id: string) => void }) {
  const init = useState(initial)[0]
  const [step, setStep] = useState(0)
  const [pick, setPick] = useState<Picked | null>(init.pick)
  const [category, setCategory] = useState<Category | null>(init.category)
  const [severity, setSeverity] = useState<Severity>('medium')
  const [passable, setPassable] = useState(false)
  const [desc, setDesc] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'processing'>('idle')
  const [progress, setProgress] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<Report | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!photo) { setPreview(null); return }
    const u = URL.createObjectURL(photo); setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [photo])

  const eff = { category: passable ? ('other' as Category) : category, severity: passable ? ('low' as Severity) : severity }
  const needs = step === 0 ? (pick ? (inBengaluru(pick.lat, pick.lng) ? null : 'This location is outside Bengaluru. Pick a spot inside the city to continue.') : 'Choose a location (GPS, search or tap the map) to continue.')
    : step === 2 ? (eff.category ? null : 'Choose what you saw, or tick "The path is passable here", to continue.') : null
  const sending = phase !== 'idle'

  const submit = async () => {
    if (!pick || !eff.category) return
    setStep(5); setErr(null); setPhase('uploading'); setProgress(0)
    const fd = new FormData()
    if (photo) fd.append('image', photo, 'report.' + (photo.type === 'image/png' ? 'png' : photo.type === 'image/webp' ? 'webp' : 'jpg'))
    fd.append('category', eff.category)
    fd.append('latitude', String(pick.lat)); fd.append('longitude', String(pick.lng))
    fd.append('description', desc.trim())
    fd.append('location_source', pick.source)
    fd.append('severity', eff.severity)
    fd.append('observation', passable ? 'passable' : 'hazard')
    fd.append('captured_at', new Date().toISOString())
    fd.append('client_id', getClientId())
    try {
      const r = await postFormProgress<Report>('/reports', fd, (f, d) => { setProgress(f); if (d) setPhase('processing') })
      setDone(r)
    } catch (e) { setErr(errorText(e)) }
    finally { setPhase('idle') }
  }

  const reset = () => { setDone(null); setStep(0); setCategory(null); setPassable(false); setDesc(''); setPhoto(null); setPick(null); setSeverity('medium'); setConfirmed(false); setErr(null) }

  const stepper = (
    <>
      <p className="mb-2 text-[13px] font-semibold text-brand-700">Step {done ? 6 : step + 1} of 6: {STEPS[done ? 5 : step]}</p>
      <div role="progressbar" aria-label="Report progress" aria-valuemin={0} aria-valuemax={6} aria-valuenow={done ? 6 : step + 1} className="mb-4 h-1.5 overflow-hidden rounded-full bg-brand-100"><div className="h-full rounded-full bg-brand-700 transition-all" style={{ width: `${((done ? 6 : step + 1) / 6) * 100}%` }} /></div>
    </>
  )

  if (done) {
    return (
      <div className="rr-feat-in">
        {stepper}
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-clear/40 bg-clear-soft p-4">
            <CheckCircle2 className="mt-0.5 shrink-0 text-clear-strong" />
            <div>
              <h2 className="font-display text-lg font-bold text-ink">Report submitted</h2>
              <p className="text-sm text-ink-soft">It starts as unverified until other people corroborate it. It now counts as evidence for nearby routes.</p>
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-white p-5 shadow-card">
            <dl className="grid grid-cols-2 gap-4 text-sm ">
              <div><dt className="text-xs font-semibold uppercase tracking-wider text-ink-mute">Report ID</dt><dd className="break-all font-mono text-ink">{done.id}</dd></div>
              <div><dt className="text-xs font-semibold uppercase tracking-wider text-ink-mute">Status</dt><dd className="mt-0.5"><StatusBadge status={done.status} fallback={done.analysis?.is_fallback} /></dd></div>
              <div className="col-span-2"><dt className="text-xs font-semibold uppercase tracking-wider text-ink-mute">AI analysis</dt><dd className="text-ink">{done.analysis ? (done.analysis.is_fallback ? 'Demo analysis, not real AI' : 'Completed') : done.image_url ? 'Not available' : 'No photo, none run'}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2"><span className="font-semibold capitalize text-ink">{catLabel(done.category)}</span><span className="text-sm capitalize text-ink-soft">{done.observation === 'passable' ? 'path passable' : `${done.severity} severity`}</span></div>
            <p className="text-xs text-ink-soft">{done.area ? `${done.area} · ` : ''}{done.latitude.toFixed(5)}, {done.longitude.toFixed(5)} · location chosen via {done.location_source ?? pick?.source}</p>
            {done.duplicate_of && <p className="mt-3 rounded-xl border border-uncertain/40 bg-uncertain-soft px-3 py-2 text-xs text-uncertain-strong">This photo matches an earlier report, so it is flagged as a duplicate and not counted as independent evidence.</p>}
            {done.image_url && <img src={imageUrl(done.image_url) ?? ''} alt="Submitted report" className="mt-4 h-auto max-h-96 w-full rounded-xl bg-field object-contain" />}
            {done.description && <p className="mt-3 text-sm italic text-ink-soft">&ldquo;{done.description}&rdquo;</p>}
          </div>
          {done.analysis ? <Analysis a={done.analysis} /> : null}
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary} onClick={() => onViewDashboard(done.id)}>See it on the map<ArrowRight size={15} /></button>
            <Link className={btnCls} to="/contributions">My contributions</Link>
            <button className={btnCls} onClick={reset}>Report another</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      {stepper}
      <div className="rounded-2xl border border-line bg-white p-4">
        {step === 0 && <><Head n={1} title="Where is the problem?" sub="Choose the spot you are reporting. Place the pin as accurately as you can." /><LocationStep value={pick} onChange={setPick} /></>}

        {step === 1 && (
          <>
            <Head n={2} title="Take a photo" sub="Photos must be taken now, with the camera. Gallery uploads are not supported." />
            <CameraCapture blob={photo} onChange={setPhoto} />
          </>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <Head n={3} title="What did you see?" />
            <fieldset><legend className="sr-only">Category</legend>
              <div className="grid grid-cols-2 gap-2 ">
                {CATEGORIES.map((c) => { const I = c.icon, on = eff.category === c.id; return (
                  <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium transition focus-within:outline focus-within:outline-2 focus-within:outline-brand-500 ${on ? 'border-brand-700 bg-brand-800 text-white' : 'border-line bg-white text-ink hover:bg-brand-50'} ${passable ? 'opacity-50' : ''}`}>
                    <input type="radio" name="category" className="sr-only" checked={on} disabled={passable} onChange={() => setCategory(c.id)} /><I size={17} />{c.label}
                  </label>) })}
              </div>
            </fieldset>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-field p-3.5 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-brand-500">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#0f9d74]" checked={passable} onChange={(e) => setPassable(e.target.checked)} />
              <span><span className="font-semibold text-ink">The path is passable here</span><span className="block text-ink-soft">Say that people can walk through right now. Saved as Other, low severity.</span></span>
            </label>
            {!passable && (
              <fieldset><legend className="mb-1.5 text-sm font-semibold text-ink">Severity</legend>
                <div className="inline-flex gap-2">
                  {SEVERITIES.map((s) => (
                    <label key={s} className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm font-medium capitalize focus-within:outline focus-within:outline-2 focus-within:outline-brand-500 ${severity === s ? 'text-white' : 'border-line bg-white text-ink hover:bg-brand-50'}`} style={severity === s ? { background: SEV_COLOR[s], borderColor: SEV_COLOR[s] } : undefined}>
                      <input type="radio" name="sev" className="sr-only" checked={severity === s} onChange={() => setSeverity(s)} />{s}
                    </label>))}
                </div>
              </fieldset>)}
          </div>
        )}

        {step === 3 && (
          <div>
            <Head n={4} title="Add a short note" sub="Optional. What should the next person know? Depth, how much of the path, landmarks." />
            <textarea aria-label="Description" className={inputCls + ' min-h-[120px]'} maxLength={500} placeholder="e.g. Water across the footpath, turned back" value={desc} onChange={(e) => setDesc(e.target.value)} />
            <p className="mt-1 text-right text-xs text-ink-mute">{desc.length}/500</p>
          </div>
        )}

        {step === 4 && pick && (
          <div className="space-y-4">
            <Head n={5} title="Review before you send" />
            <div className="divide-y divide-line rounded-2xl border border-line text-sm">
              <Row k="Photo">{preview ? <img src={preview} alt="Your photo" className="mt-1 h-28 rounded-lg object-cover" /> : <span className="inline-flex items-center gap-1.5 text-ink-soft"><ImageOff size={14} />No photo. There will be no AI analysis.</span>}</Row>
              <Row k="Location"><span className="font-semibold">{pick.label ?? 'Selected spot'}</span><span className="block font-mono text-xs text-ink-soft">{pick.lat.toFixed(5)}, {pick.lng.toFixed(5)}</span><span className="block text-xs text-ink-soft">Chosen via {pick.source}{pick.accuracy ? ` (accuracy ±${Math.round(pick.accuracy)} m)` : ''}</span></Row>
              <Row k="Category">{catLabel(eff.category ?? 'other')}{passable ? ', path passable' : `, ${eff.severity} severity`}</Row>
              <Row k="Note">{desc.trim() || <span className="text-ink-mute">None</span>}</Row>
            </div>
            <Banner tone="info" icon={<MapPin size={15} />}><b>Submissions start unverified.</b> The photo is not verified to have been taken at the selected location. Other people can corroborate or dispute it.</Banner>
            <label className="flex cursor-pointer items-start gap-3 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-brand-500">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#0e5568]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span className="text-ink">I confirm this is what I saw, and I understand it starts unverified.</span>
            </label>
          </div>
        )}

        {step === 5 && (
          <div aria-live="polite">
            <Head n={6} title={err ? 'Could not send your report' : 'Sending your report'} />
            {err ? (
              <div className="space-y-3">
                <div role="alert" className="flex gap-2 rounded-xl border border-blocked/40 bg-blocked-soft px-3.5 py-3 text-sm text-blocked-strong"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{err}</div>
                <div className="flex gap-2"><button className={btnCls} onClick={() => setStep(4)}><ArrowLeft size={15} />Back to review</button><button className={btnPrimary} onClick={() => void submit()}>Try again</button></div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm"><span className="inline-flex items-center gap-2 font-medium text-ink"><Loader2 size={15} className="animate-spin" />{phase === 'processing' ? (photo ? 'Upload complete. Waiting for the server to analyse the photo' : 'Saving your report') : photo ? 'Uploading photo' : 'Sending'}</span><span className="tabular-nums text-ink-soft">{Math.round(progress * 100)}%</span></div>
                <div className="h-2.5 overflow-hidden rounded-full bg-brand-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><div className="h-full rounded-full bg-brand-700 transition-[width] duration-200" style={{ width: `${progress * 100}%` }} /></div>
              </div>
            )}
          </div>
        )}

        {needs && <p role="status" className="mt-5 text-sm font-medium text-uncertain-strong">{needs}</p>}

        {step < 5 && (
          <div className="mt-6 flex items-center justify-between gap-2">
            <button className={btnCls} onClick={() => setStep(step - 1)} disabled={step === 0 || sending}><ArrowLeft size={15} />Back</button>
            {step < 4 ? (
              <div className="flex items-center gap-3">
                {step === 1 && !photo && <button className="text-sm font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline" onClick={() => setStep(2)}>Skip photo</button>}
                <button className={btnPrimary} onClick={() => setStep(step + 1)} disabled={!!needs}>{step === 0 ? 'Confirm location' : 'Next'}<ArrowRight size={15} /></button>
              </div>
            ) : <button className={btnPrimary} onClick={() => void submit()} disabled={!confirmed || !pick || !eff.category}><Send size={15} />Submit report</button>}
          </div>
        )}
      </div>
    </div>
  )
}

function Head({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <StepBadge n={n} />
      <div><h2 className="font-display text-xl font-bold leading-tight text-ink">{title}</h2>{sub && <p className="mt-1 text-sm text-ink-soft">{sub}</p>}</div>
    </div>
  )
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[5.5rem_1fr] gap-3 px-4 py-3"><div className="pt-0.5 text-xs font-semibold uppercase tracking-wider text-ink-mute">{k}</div><div className="min-w-0 text-ink">{children}</div></div>
}

