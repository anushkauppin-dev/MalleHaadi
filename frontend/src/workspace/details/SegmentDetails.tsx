import { useEffect } from 'react'
import { geoApi } from '../../services/geoApi'
import { useAsync } from '../../hooks/useAsync'
import { hazardColor } from '../../map/registry'
import { showSelectedLines } from '../../map/selectedLine'
import { mapActions, useMap } from '../../map/store'
import { ago, dateOnly, hourSpan, sentence, words } from '../../services/time'
import { fmtDist } from '../../services/format'
import type { AffectedProps, SegmentDetail } from '../../types/geo'
import KindBadge from '../KindBadge'
import { Ext, Facts, Failed, Loading, Metric, Sect } from './parts'

const COMP: Record<string, string> = { documented_underpass: 'Documented underpass', below_grade_road: 'Road runs below ground level', flood_record_nearby: 'Past flooding recorded nearby', near_drainage: 'Close to a mapped drain or lake', local_low_point: 'Lower than its surroundings' }
const dir = (f: boolean, b: boolean) => (f && b ? 'Both directions' : f || b ? 'One way' : 'No')
export const confText = { low: 'Little evidence', medium: 'Some evidence', high: 'Good evidence' }

function SimBlock({ id }: { id: string }) {
  const sim = useMap((s) => (s.sim && s.time.segment === 'simulation' ? s.sim : null))
  const p: AffectedProps | undefined = sim?.result.affected_edges.features.find((f) => f.properties.segment_id === id)?.properties
  if (!sim) return null
  return (
    <div className="mb-3 rounded-[14px] border border-uncertain/60 bg-uncertain-soft p-3 text-[13px]">
      <div className="mb-1.5 flex items-center justify-between"><b className="text-uncertain-strong">{!p ? 'Not affected in this run' : p.blocked ? 'Closed in this simulation' : 'Affected in this simulation'}</b><KindBadge kind="simulated" /></div>
      {p ? (
        <>
          <p className="tnum">Hazard index {p.baseline_hazard == null ? 'unknown' : p.baseline_hazard.toFixed(2)} in real conditions, <b>{p.scenario_hazard == null ? 'unknown' : p.scenario_hazard.toFixed(2)}</b> simulated.</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-ink-soft">{p.causes.map((c, i) => <li key={i}>{c.text}</li>)}</ul>
        </>
      ) : <p className="text-ink-soft">The details below are for real conditions.</p>}
    </div>
  )
}

function Body({ d }: { d: SegmentDetail }) {
  const a = d.assessment, x = a.exposure, s = a.susceptibility
  useEffect(() => showSelectedLines([d.geometry]), [d.geometry])
  return (
    <>
      <SimBlock id={d.segment_id} />
      <div className="grid grid-cols-2 gap-2">
        <Metric label="Hazard index" value={a.hazard == null ? 'Unknown' : a.hazard.toFixed(2)} muted={a.hazard == null} color={hazardColor(a.hazard)} sub={a.hazard == null ? 'No rain forecast and no reports' : '0 to 1. Not a probability'} />
        <Metric label="Confidence" value={sentence(a.confidence)} sub={confText[a.confidence]} />
      </div>
      <p className="mt-3 text-[13px] leading-relaxed text-ink">{a.explanation}</p>
      <div className="mt-3">
        <Sect title="Rain" right={<KindBadge kind={x.data_kind} />}>
          {x.rain_mm_per_h == null ? <p>Rain is unknown here. That is missing data, not dry weather.</p> : <p><b className="text-ink">{x.rain_mm_per_h} mm</b> in the hour{x.valid_at ? ` ${hourSpan(x.valid_at)}` : ''} ({x.level === 'none' ? 'no rain expected' : x.level}).{x.fetched_at ? ` Forecast fetched ${ago(x.fetched_at)}.` : ''}</p>}
        </Sect>
        <Sect title="Why this road may be prone to water" right={<KindBadge kind="mapped" label="Mapped index" />}>
          {s.score == null ? <p>No site evidence either way. That does not mean the road never floods.</p> : (
            <>
              <p className="mb-1.5">Susceptibility index <b className="tnum text-ink">{s.score.toFixed(2)}</b>, from:</p>
              <ul className="space-y-1.5">{s.components.map((c, i) => <li key={i} className="flex gap-3 rounded-xl bg-field px-3 py-2"><span className="min-w-0 flex-1"><b className="block text-[12.5px] text-ink">{COMP[c.kind] ?? sentence(c.kind)}</b>{c.note && <span className="text-[12px]">{c.note}</span>}{c.distance_m != null && <span className="text-[12px]"> ({fmtDist(c.distance_m)} away)</span>}</span>{c.value != null && <span className="tnum text-[12.5px] font-semibold text-ink">{c.value.toFixed(2)}</span>}</li>)}</ul>
            </>
          )}
        </Sect>
        <Sect title="Community reports" right={<KindBadge kind="observed" />}>
          {a.reports.length === 0 ? <p>No recent reports on this road. Nobody reporting a problem is not proof that it is clear.</p> : (
            <ul className="space-y-1.5">{a.reports.map((r) => <li key={r.id}><button type="button" onClick={() => mapActions.select({ kind: 'report', id: r.id })} className="w-full rounded-xl bg-field px-3 py-2 text-left hover:bg-brand-50"><b className="text-ink">{r.observation === 'passable' ? 'Reported passable' : sentence(r.category)}</b><span className="block text-[12px]">{ago(r.observed_at)}, {fmtDist(r.distance_m)} away, {words(r.status).toLowerCase()}</span></button></li>)}</ul>
          )}
        </Sect>
        {d.underpasses.length > 0 && <Sect title="Underpass on this road"><ul>{d.underpasses.map((u) => <li key={u.id}><button type="button" className="link" onClick={() => mapActions.select({ kind: 'underpass', id: u.id })}>{u.name ?? 'Unnamed underpass'}</button> <span className="text-[12px]">({u.record_kind === 'documented' ? 'flooding on record' : 'flood history unknown'})</span></li>)}</ul></Sect>}
        <Sect title="Road">
          <Facts rows={[['Type', sentence(d.road_class)], ['Length', fmtDist(d.length_m)], ['Surface', d.surface ? sentence(d.surface) : null], ['Walking', dir(d.access.foot_forward, d.access.foot_backward)], ['Driving', dir(d.access.car_forward, d.access.car_backward)],
            ['Level', d.is_tunnel ? 'Tunnel or below grade' : d.is_bridge ? 'Bridge or flyover' : 'At ground level'], ['Elevation', d.elevation_m == null ? null : `${Math.round(d.elevation_m)} m${d.relative_elevation_m == null ? '' : `, ${Math.abs(d.relative_elevation_m).toFixed(1)} m ${d.relative_elevation_m < 0 ? 'below' : 'above'} its surroundings`}`]]} />
          {d.elevation_m != null && <p className="mt-1.5 text-[11.5px] text-ink-mute">Elevation is from a 30 m surface model. It cannot see underpasses and does not predict depth.</p>}
        </Sect>
        <Sect title="Source"><p>OpenStreetMap way {d.osm_way_id}{d.provenance.snapshot_at ? `, data from ${dateOnly(d.provenance.snapshot_at)}` : ''}{d.provenance.license ? `, ${d.provenance.license}` : ''}. Assessed {ago(a.assessed_at)} with {a.model_version}.</p>{d.osm_url && <p className="mt-1"><Ext href={d.osm_url}>Open in OpenStreetMap</Ext></p>}</Sect>
      </div>
    </>
  )
}
export default function SegmentDetails({ id }: { id: string }) {
  const at = useMap((s) => (s.time.segment === 'forecast' ? s.rainfall?.hours[s.time.hour] ?? null : null))
  const q = useAsync(`${id}|${at}`, (sig) => geoApi.segment(id, at, sig))
  if (q.data) return <div className={q.loading ? 'opacity-70 transition-opacity' : ''}><Body d={q.data} /></div>
  return q.error ? <Failed what="Road details are not available" error={q.error} onRetry={q.reload} /> : <Loading />
}
export { COMP as COMPONENT_LABEL }
