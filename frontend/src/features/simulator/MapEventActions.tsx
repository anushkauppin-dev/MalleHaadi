import { Ban, Droplets, Flag } from 'lucide-react'
import { useAsync } from '../../hooks/useAsync'
import { geoApi } from '../../services/geoApi'
import { mapActions } from '../../map/store'
import type { Selection } from '../../map/types'
import type { ScenarioEvent } from '../../types/geo'
import { addDraft, useSim } from './simStore'

/** Buttons shown on top of a map feature while building a scenario. */
export default function MapEventActions({ selection: s, locked }: { selection: Selection; locked: boolean }) {
  const full = useSim((x) => x.drafts.length >= 8)
  const up = useAsync(s.kind === 'underpass' ? s.id : null, (sig) => geoApi.underpass(s.id, sig))
  const add = (label: string, e: ScenarioEvent) => { addDraft(label, e); mapActions.select(null) }
  const box = (title: string, body: React.ReactNode) => <div className="mb-4 rounded-[16px] border border-uncertain/50 bg-uncertain-soft p-3"><p className="mb-2 text-[12.5px] font-semibold text-uncertain-strong">{title}</p>{body}</div>
  const btn = 'btn w-full !justify-start !py-2'
  if (locked) return null
  if (full) return box('A scenario can have at most 8 events.', <p className="text-[12.5px] text-ink-soft">Remove one to add this.</p>)
  if (s.kind === 'underpass') {
    if (!up.data) return up.error ? null : box('What if', <div className="skeleton h-9" />)
    const name = up.data.name ?? 'this unnamed underpass'
    return up.data.link_status === 'unresolved' || !up.data.edges.length
      ? box('This underpass cannot be blocked', <p className="text-[12.5px] leading-relaxed text-ink-soft">{up.data.link_note ?? 'It is not matched to an exact road, so closing it would be a guess.'}</p>)
      : box('What if', <><button type="button" className={btn} onClick={() => add(`${name} closes`, { type: 'underpass_blocked', underpass_id: s.id })}><Ban size={15} className="text-blocked" aria-hidden />Block this underpass</button>{up.data.link_status === 'inferred' && <p className="mt-2 text-[12px] text-ink-soft">The road match is inferred, so the result is less certain. {up.data.link_note}</p>}</>)
  }
  if (s.kind === 'segment') {
    const name = s.name ?? 'An unnamed road'
    return box('What if', <div className="space-y-1.5"><button type="button" className={btn} onClick={() => add(`${name} floods and closes`, { type: 'road_waterlogging', segment_ids: [s.id], closes: true })}><Ban size={15} className="text-blocked" aria-hidden />Flood this road and close it</button><button type="button" className={btn} onClick={() => add(`${name} is waterlogged but open`, { type: 'road_waterlogging', segment_ids: [s.id], closes: false, hazard: 0.6 })}><Droplets size={15} className="text-rain" aria-hidden />Waterlogged, still open</button></div>)
  }
  if (s.at && (s.kind === 'location' || s.kind === 'place')) {
    const [lng, lat] = s.at
    return box('What if', <div className="space-y-1.5"><button type="button" className={btn} onClick={() => add('Drains fail within 800 m of a chosen point', { type: 'drainage_failure', lat, lng, radius_m: 800 })}><Droplets size={15} className="text-rain" aria-hidden />Drains fail around here</button><button type="button" className={btn} onClick={() => add('A confirmed flooding report at a chosen point', { type: 'community_report', lat, lng, category: 'flooding', severity: 'high', corroborated: true })}><Flag size={15} className="text-report" aria-hidden />People confirm flooding here</button></div>)
  }
  return null
}
