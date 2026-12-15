import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Box, Flag, LocateFixed, MapPin } from 'lucide-react'
import { flyTo } from '../../map/camera'
import { mapActions } from '../../map/store'
import { map3dActions } from '../../map3d/store'
import type { Selection } from '../../map/types'
import IncidentDetails from './IncidentDetails'
import RainCellDetails from './RainCellDetails'
import ReportDetails from './ReportDetails'
import SegmentDetails from './SegmentDetails'
import UnderpassDetails from './UnderpassDetails'

const EYEBROW: Record<Selection['kind'], string> = { segment: 'Road', underpass: 'Underpass', incident: 'Past flooding', report: 'Community report', raincell: 'Forecast cell', place: 'Place', location: 'Map point', routePart: 'Route section' }
const START: Record<Selection['kind'], string> = { segment: 'Unnamed road', underpass: 'Underpass', incident: 'Past flooding', report: 'Report', raincell: 'Rain here', place: 'Place', location: 'Selected point', routePart: 'Route section' }

/** Contextual panel for whatever is selected on the map. `actions` lets a section add its own buttons (set as start, block in the simulator). */
export default function DetailHost({ selection: s, actions }: { selection: Selection; actions?: ReactNode }) {
  const [title, setTitle] = useState<string | null>(null)
  const onTitle = useCallback((t: string) => setTitle(t), [])
  const name = title ?? (s.kind === 'place' ? s.name : s.kind === 'segment' ? s.name : null) ?? START[s.kind]
  return (
    <div role="dialog" aria-label="Details" className="animate-fade-in flex h-full flex-col bg-white" onKeyDown={(e) => { if (e.key === 'Escape') mapActions.select(null) }}>
      <header className="flex shrink-0 items-start gap-2 border-b border-line px-3 pb-3 pt-1.5 lg:pt-3.5">
        <button type="button" autoFocus onClick={() => mapActions.select(null)} aria-label="Back to the list" className="btn btn-ghost !p-2"><ArrowLeft size={18} /></button>
        <div className="min-w-0 flex-1 pt-0.5"><p className="eyebrow">{EYEBROW[s.kind]}</p><h2 className="font-display text-[18px] font-bold leading-snug">{name}</h2></div>
        {s.at && <button type="button" onClick={() => void flyTo(s.at!)} aria-label="Centre on the map" title="Centre on the map" className="btn btn-ghost !p-2"><LocateFixed size={17} /></button>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
        {s.at && (
          <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="View this place">
            <button type="button" onClick={() => void flyTo(s.at!)} className="btn"><MapPin size={15} aria-hidden />View on Map</button>
            <button type="button" onClick={() => map3dActions.enter({ at: s.at!, name })} className="btn btn-primary"><Box size={15} aria-hidden />Explore in 3D</button>
          </div>
        )}
        {actions}
        {s.kind === 'segment' && <SegmentDetails id={s.id} />}
        {s.kind === 'underpass' && <UnderpassDetails id={s.id} onTitle={onTitle} />}
        {s.kind === 'incident' && <IncidentDetails id={s.id} onTitle={onTitle} />}
        {s.kind === 'report' && <ReportDetails id={s.id} onTitle={onTitle} />}
        {s.kind === 'raincell' && <RainCellDetails id={s.id} />}
        {(s.kind === 'place' || s.kind === 'location') && (
          <div className="text-[13px] text-ink-soft">
            <p>{s.kind === 'place' ? s.note : 'A point you chose on the map.'}</p><p className="tnum mt-1 font-mono text-[12px]">{s.at[1].toFixed(5)}, {s.at[0].toFixed(5)}</p>
            <Link to={`/reports?lat=${s.at[1].toFixed(6)}&lng=${s.at[0].toFixed(6)}`} className="btn mt-3 w-full"><Flag size={15} className="text-report" aria-hidden />Report conditions here</Link>
          </div>
        )}
      </div>
    </div>
  )
}
