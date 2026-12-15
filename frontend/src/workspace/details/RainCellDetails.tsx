import { TimeBars } from '../../features/shared/charts'
import { rainBand, rainColor } from '../../map/registry'
import { useMap } from '../../map/store'
import { ago, hm, hourSpan } from '../../services/time'
import KindBadge from '../KindBadge'
import { Metric, Sect } from './parts'

export default function RainCellDetails({ id }: { id: string }) {
  const [rain, hour, seg] = useMap((s) => [s.rainfall, s.time.hour, s.time.segment] as const)
  const c = rain?.cells.features.find((f) => f.properties.cell_id === id)?.properties
  if (!rain || !c) return <p className="text-[13px] text-ink-soft">This cell has no forecast.</p>
  const h = seg === 'forecast' ? hour : 0
  const known = c.mm.filter((v): v is number => v != null)
  return (
    <>
      <KindBadge kind="forecast" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label="Rain in the chosen hour" value={c.mm[h] == null ? 'No data' : `${c.mm[h]} mm`} muted={c.mm[h] == null} color={rainColor(c.mm[h])} sub={rain.hours[h] ? hourSpan(rain.hours[h]) : undefined} />
        <Metric label="Chance of rain" value={c.prob[h] == null ? 'No data' : `${c.prob[h]}%`} muted={c.prob[h] == null} sub={rainBand(c.mm[h])} />
      </div>
      <div className="mt-2"><Sect title="Next 24 hours"><TimeBars labels={rain.hours.map(hm)} values={c.mm} line={c.prob} colorFor={rainColor} nullLabel="no data" height={170} />
        <p className="mt-1 text-[12px]">{known.length === 0 ? 'No hour has data.' : `${Number(known.reduce((a, b) => a + b, 0).toFixed(1))} mm in total over ${known.length} hour${known.length === 1 ? '' : 's'} with data.`} Bars show rain, the line shows probability.</p></Sect>
        <Sect title="How to read this"><p>{rain.resolution_note} Fetched {ago(rain.fetched_at)}. Rain does not mean a street is flooded, and no rain does not mean it is dry.</p></Sect></div>
    </>
  )
}
