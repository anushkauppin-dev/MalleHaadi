import { CoverPage, useSection } from '../../workspace/Panel'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, CheckCircle2, Clock, Inbox, MapPin, Megaphone, Radio, ThumbsDown, ThumbsUp, UserRound, WifiOff } from 'lucide-react'
import { API_URL, imageSrc } from '../../services/api'
import type { Report } from '../../types'
import { navApi } from '../navigation/api'
import { ageText } from '../navigation/geo'
import { btnPrimary, cardCls, ErrorBox, Skel } from '../navigation/ui'
import { getClientId } from './clientId'

const STATUS: Record<string, { label: string; cls: string }> = {
  UNVERIFIED: { label: 'Unverified', cls: 'bg-unknown-soft text-unknown-strong' },
  AI_ANALYZED: { label: 'AI analysed', cls: 'bg-rain-soft text-rain-strong' },
  COMMUNITY_CORROBORATED: { label: 'Community corroborated', cls: 'bg-clear-soft text-clear-strong' },
  DISPUTED: { label: 'Disputed', cls: 'bg-blocked-soft text-blocked-strong' },
  EXPIRED: { label: 'Expired', cls: 'bg-white text-ink-mute ring-1 ring-line' },
}
const title = (c: string) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())
const when = (iso: string) => new Date(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z').toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

interface FeedItem { id: number; at: number; text: string }

function StatusBadge({ s, demo }: { s: string; demo?: boolean }) {
  const m = STATUS[s] ?? STATUS.UNVERIFIED
  const label = s === 'AI_ANALYZED' && demo ? 'Demo analysis' : m.label
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${m.cls}`}>{label}</span>
}

function ReportCard({ r }: { r: Report }) {
  const a = r.analysis
  return (
    <article className={`${cardCls} overflow-hidden`}>
      <div className="flex flex-col sm:flex-row">
        {r.image_url
          ? <img src={imageSrc(r.image_url)} alt={`Photo for your ${title(r.category)} report`} loading="lazy" className="h-44 w-full shrink-0 bg-brand-50 object-cover sm:h-auto sm:w-44" />
          : <div className="grid h-24 w-full shrink-0 place-items-center bg-brand-50 text-ink-mute sm:h-auto sm:w-44"><Megaphone size={22} aria-hidden /><span className="sr-only">No photo</span></div>}
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lg font-bold text-ink">{title(r.category)}</h3>
            <StatusBadge s={r.status} demo={a?.is_fallback} />
            {r.observation === 'passable' && <span className="rounded-full bg-clear-soft px-2.5 py-0.5 text-[11px] font-bold text-clear-strong">PATH PASSABLE</span>}
            {r.source === 'seed_demo' && <span className="rounded-full bg-unknown-soft px-2.5 py-0.5 text-[11px] font-bold text-unknown-strong">DEMO REPORT</span>}
          </div>
          <p className="mt-1.5 flex items-start gap-1.5 text-sm text-ink-soft"><MapPin size={14} className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0 break-words">{r.area ?? 'Bengaluru'} · {r.latitude.toFixed(5)}, {r.longitude.toFixed(5)} <span className="text-ink-mute">({r.location_source === 'gps' ? 'device GPS, unverified' : `chosen by ${r.location_source}`})</span></span></p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft"><Clock size={14} aria-hidden />Submitted {when(r.created_at)} <span className="text-ink-mute">({ageText(r.created_at)})</span></p>
          {r.description && <p className="mt-2 text-sm text-ink">&ldquo;{r.description}&rdquo;</p>}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium text-clear-strong"><ThumbsUp size={14} aria-hidden />Corroborated by {r.verify_count}</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-blocked-strong"><ThumbsDown size={14} aria-hidden />Disputed by {r.dispute_count}</span>
          </div>
          {a && (
            <div className="mt-3 rounded-xl bg-field p-3 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-ink"><Bot size={15} aria-hidden />AI analysis
                {a.is_fallback && <span className="rounded-full bg-uncertain-soft px-2 py-0.5 text-[11px] font-bold text-uncertain-strong">Demo analysis</span>}
              </p>
              <p className="mt-1 text-ink-soft">{a.description}</p>
              <p className="mt-1 text-xs text-ink-mute">{title(a.category)} · severity {a.severity} · self-reported confidence {Math.round(a.confidence * 100)}%. {a.disclaimer}</p>
            </div>
          )}
          <Link to={`/explore?report=${encodeURIComponent(r.id)}&lat=${r.latitude}&lng=${r.longitude}`} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900">View on map <ArrowRight size={14} aria-hidden /></Link>
        </div>
      </div>
    </article>
  )
}

export default function ContributionsPage() {
  useSection('contributions', 'My contributions')
  const [clientId] = useState(getClientId)
  const [reports, setReports] = useState<Report[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [live, setLive] = useState(false)
  const [updated, setUpdated] = useState<number | null>(null)
  const known = useRef(new Map<string, Report>())

  const load = useCallback(() => {
    setErr(null)
    navApi.reportsByClient(clientId)
      .then((r) => { known.current = new Map(r.reports.map((x) => [x.id, x])); setReports(r.reports); setUpdated(Date.now()) })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : 'Could not load your reports.'))
  }, [clientId])
  useEffect(() => { document.title = 'My contributions · MalleHaadi'; load() }, [load])

  // live status changes for my reports
  useEffect(() => {
    let ws: WebSocket | null = null, closed = false, attempt = 0, retry: ReturnType<typeof setTimeout> | undefined, n = 0, had = false
    const connect = () => {
      if (closed) return
      try { ws = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws/reports') } catch { return }
      ws.onopen = () => { attempt = 0; setLive(true); if (had) load(); had = true }
      ws.onmessage = (m) => {
        if (m.data === 'pong') return
        try {
          const env = JSON.parse(m.data as string) as { event: string; data: { report?: Report } }
          const rep = env.data?.report
          if (env.event === 'state.reset') { load(); return }
          if (!rep || !known.current.has(rep.id)) return
          const old = known.current.get(rep.id)!
          known.current.set(rep.id, rep)
          setReports((cur) => cur?.map((x) => (x.id === rep.id ? { ...x, ...rep } : x)) ?? cur)
          setUpdated(Date.now())
          const bits: string[] = []
          if (old.status !== rep.status) bits.push(`status changed from ${STATUS[old.status]?.label ?? old.status} to ${STATUS[rep.status]?.label ?? rep.status}`)
          if (old.verify_count !== rep.verify_count) bits.push(`now corroborated by ${rep.verify_count}`)
          if (old.dispute_count !== rep.dispute_count) bits.push(`now disputed by ${rep.dispute_count}`)
          if (bits.length) setFeed((f) => [{ id: ++n, at: Date.now(), text: `${title(rep.category)} report: ${bits.join('; ')}.` }, ...f].slice(0, 20))
        } catch { /* ignore */ }
      }
      ws.onclose = () => { setLive(false); if (!closed) { retry = setTimeout(connect, Math.min(10000, 1000 * 2 ** attempt++)) } }
      ws.onerror = () => ws?.close()
    }
    connect()
    return () => { closed = true; clearTimeout(retry); ws?.close() }
  }, [load])

  const total = reports?.length ?? 0
  const counts = (s: string) => reports?.filter((r) => r.status === s).length ?? 0
  const corro = reports?.reduce((a, r) => a + r.verify_count, 0) ?? 0
  const disp = reports?.reduce((a, r) => a + r.dispute_count, 0) ?? 0

  return (
    <CoverPage><div className="h-full overflow-y-auto bg-surface font-sans text-ink">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:py-10">
        <p className="text-[11px] font-bold uppercase tracking-wider text-brand-600">My contributions</p>
        <h1 className="mt-1 font-display text-3xl font-bold leading-tight sm:text-4xl">What you have reported</h1>
        <p className="mt-2 flex max-w-2xl items-start gap-2 text-sm text-ink-soft"><UserRound size={16} className="mt-0.5 shrink-0" aria-hidden /><span><strong className="text-ink">Session-based, no account.</strong> Your reports are linked to a random ID stored in this browser. Clearing site data or using another browser starts a new, empty list.</span></p>

        {err && <div className="mt-6"><ErrorBox title="Could not load your reports" message={err} onRetry={load} /></div>}

        {!err && reports === null && (
          <div className="mt-6 space-y-3"><Skel className="h-24 w-full" /><Skel className="h-48 w-full" /><Skel className="h-48 w-full" /></div>
        )}

        {reports && (
          <>
            <section aria-label="Totals" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { k: 'Reports submitted', v: total, tone: 'text-ink' },
                { k: 'Corroborated by others', v: corro, tone: 'text-clear-strong' },
                { k: 'Disputed by others', v: disp, tone: 'text-blocked-strong' },
                { k: 'Community corroborated', v: counts('COMMUNITY_CORROBORATED'), tone: 'text-ink' },
              ].map((s) => (
                <div key={s.k} className={`${cardCls} p-4`}><p className={`font-display text-4xl font-bold tabular-nums ${s.tone}`}>{s.v}</p><p className="mt-1 text-xs font-medium text-ink-soft">{s.k}</p></div>
              ))}
            </section>

            {total === 0 ? (
              <div className={`${cardCls} mt-6 flex flex-col items-center px-6 py-12 text-center`}>
                <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600"><Inbox size={22} aria-hidden /></span>
                <h2 className="mt-3 font-display text-xl font-bold">You have not reported anything yet</h2>
                <p className="mt-1 max-w-md text-sm text-ink-soft">Seen waterlogging or a blocked path? A photo and a location help other walkers choose a safer route.</p>
                <Link to="/reports" className={`${btnPrimary} mt-5`}><Megaphone size={16} aria-hidden />Report a hazard</Link>
              </div>
            ) : (
              <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
                <section aria-label="Your reports" className="space-y-4">
                  {reports.map((r) => <ReportCard key={r.id} r={r} />)}
                </section>
                <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start" aria-label="Recent updates">
                  <div className={`${cardCls} p-4`}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold">Recent updates</h2>
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${live ? 'text-clear-strong' : 'text-uncertain-strong'}`}>{live ? <Radio size={12} aria-hidden /> : <WifiOff size={12} aria-hidden />}{live ? 'Live' : 'Reconnecting'}</span>
                    </div>
                    {feed.length === 0
                      ? <p className="mt-2 text-sm text-ink-soft">Nothing has changed while this page was open. Status changes appear here when other people corroborate or dispute your reports.</p>
                      : <ul className="mt-2 divide-y divide-line">{feed.map((f) => <li key={f.id} className="py-2 text-sm"><CheckCircle2 size={13} className="mr-1.5 inline text-clear" aria-hidden />{f.text}<span className="block text-xs text-ink-mute">{ageText(new Date(f.at).toISOString())}</span></li>)}</ul>}
                    {updated && <p className="mt-3 border-t border-line pt-2 text-xs text-ink-mute">Last updated {new Date(updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>}
                  </div>
                </aside>
              </div>
            )}
          </>
        )}
      </div>
    </div></CoverPage>
  )
}
