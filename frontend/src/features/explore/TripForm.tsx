import { ArrowDownUp, Car, Footprints, TriangleAlert } from 'lucide-react'
import PlaceSearch from '../../components/PlaceSearch'
import { useGeolocation } from '../../hooks/useGeolocation'
import { flyTo } from '../../map/camera'
import { mapActions, useMap } from '../../map/store'
import type { Objective, Profile } from '../../types/geo'
import { coordName, sameSpot, setTrip, swapTrip, toEndpoint, usePlaces, useTrip } from './trip'

const OBJ: { id: Objective; label: string; hint: string }[] = [{ id: 'fastest', label: 'Fastest', hint: 'Shortest travel time. Hazard is shown but not avoided.' }, { id: 'balanced', label: 'Balanced', hint: 'Accepts a small detour to avoid hazardous stretches.' }, { id: 'lower_risk', label: 'Lower risk', hint: 'Accepts a longer detour to avoid hazardous stretches.' }]
const MODES: { id: Profile; label: string; Icon: typeof Car }[] = [{ id: 'foot', label: 'Walk', Icon: Footprints }, { id: 'car', label: 'Drive', Icon: Car }]

/** Start, destination, way of travel and preference. `allObjectives` is for the simulator, where both profiles use the same engine. */
export default function TripForm({ allObjectives }: { allObjectives?: boolean }) {
  usePlaces()
  const t = useTrip((s) => s)
  const picking = useMap((s) => s.pick?.label ?? null)
  const geo = useGeolocation()
  const pick = (which: 'origin' | 'destination') => {
    const label = which === 'origin' ? 'Tap the map to set the start.' : 'Tap the map to set the destination.'
    if (picking === label) { mapActions.pick(null); return }
    mapActions.pick({ label, onPick: (p) => { setTrip({ [which]: { ...p, name: coordName(p.lat, p.lng) } }); mapActions.pick(null) } })
  }
  const locate = async () => { const p = await geo.locate(); if (p) { setTrip({ origin: { ...p, name: 'My location' } }); void flyTo([p.lng, p.lat]) } }
  return (
    <div className="mt-3 space-y-2.5">
      <div className="flex items-stretch gap-1.5">
        <div className="min-w-0 flex-1 space-y-1.5">
          <PlaceSearch label="Origin" tone="start" placeholder="Search origin" value={t.origin} onSelect={(origin) => setTrip({ origin })} picking={picking === 'Tap the map to set the start.'} onTogglePick={() => pick('origin')} onLocate={() => void locate()} locating={geo.loading} />
          <PlaceSearch label="Destination" tone="end" placeholder="Where to? Search Bengaluru" value={t.destination} onSelect={(destination) => setTrip({ destination })} onClear={() => setTrip({ destination: null })} picking={picking === 'Tap the map to set the destination.'} onTogglePick={() => pick('destination')} />
        </div>
        <button type="button" onClick={swapTrip} aria-label="Swap origin and destination" disabled={!t.origin || !t.destination} className="grid w-9 shrink-0 place-items-center self-center rounded-xl py-2.5 text-ink-soft hover:bg-brand-50 disabled:opacity-40"><ArrowDownUp size={16} /></button>
      </div>
      {geo.error && <p role="alert" className="flex items-start gap-1.5 text-xs text-uncertain-strong"><TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden />{geo.error}</p>}
      {t.placesError && <p className="text-xs text-uncertain-strong">Suggested places are not available. Search or tap the map instead.</p>}
      {!t.destination && t.places.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="group" aria-label="Suggested destinations">
          {t.places.filter((p) => !sameSpot(toEndpoint(p), t.origin)).slice(0, 8).map((p) => <button key={p.id} type="button" className="chip !px-3 !py-1.5 !text-[12.5px]" onClick={() => setTrip({ destination: toEndpoint(p) })}>{p.name}</button>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="seg" role="radiogroup" aria-label="Way of travel">
          {MODES.map(({ id, label, Icon }) => <button key={id} type="button" role="radio" aria-checked={t.profile === id} aria-selected={t.profile === id} onClick={() => setTrip({ profile: id })} className="!flex items-center gap-1.5 !px-3 !py-1.5"><Icon size={15} aria-hidden />{label}</button>)}
        </div>
        {(allObjectives || t.profile === 'car') && (
          <div className="seg" role="radiogroup" aria-label="Route preference">
            {OBJ.map((o) => <button key={o.id} type="button" role="radio" title={o.hint} aria-checked={t.objective === o.id} aria-selected={t.objective === o.id} onClick={() => setTrip({ objective: o.id })} className="!px-2.5 !py-1.5 !text-[12.5px]">{o.label}</button>)}
          </div>
        )}
      </div>
      {!allObjectives && t.profile === 'foot' ? <p className="text-[12px] text-ink-mute">Walking routes are ranked by recent ground evidence.</p> : <p className="text-[12px] text-ink-mute">{OBJ.find((o) => o.id === t.objective)!.hint}</p>}
    </div>
  )
}
