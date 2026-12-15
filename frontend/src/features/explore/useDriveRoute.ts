import { useEffect } from 'react'
import { useAsync } from '../../hooks/useAsync'
import { onFeatureChange } from '../../map/data'
import { geoApi } from '../../services/geoApi'
import type { Endpoint } from '../../types'
import type { Objective, Profile } from '../../types/geo'

/** /nav/route for one trip. Recomputed when reports or the forecast change, because both feed the hazard index. */
export function useDriveRoute(on: boolean, start: Endpoint | null, end: Endpoint | null, profile: Profile, objective: Objective) {
  const key = on && start && end ? [start.lat, start.lng, end.lat, end.lng, profile, objective].join('|') : null
  const q = useAsync(key, (sig) => geoApi.route({ start: { lat: start!.lat, lng: start!.lng }, end: { lat: end!.lat, lng: end!.lng }, profile, objective, alternatives: 3 }, sig))
  const { reload } = q
  useEffect(() => {
    if (!key) return
    let t: ReturnType<typeof setTimeout>
    const off = onFeatureChange((l) => { if (l === 'reports' || l === 'all' || l === 'rainfall') { clearTimeout(t); t = setTimeout(reload, 600) } })
    return () => { clearTimeout(t); off() }
  }, [key, reload])
  return { ...q, data: q.dataKey === key ? q.data : null, key }
}
