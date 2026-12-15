import { useEffect } from 'react'
import { createStore, useStore } from '../../map/createStore'
import { api } from '../../services/api'
import { FALLBACK_ORIGIN } from '../../types/places'
import type { Objective, Profile } from '../../types/geo'
import type { Endpoint, Place } from '../../types'

/** The trip is shared by Explore and the simulator, so "what if" always starts from the route you were looking at. */
interface Trip { origin: Endpoint | null; destination: Endpoint | null; profile: Profile; objective: Objective; places: Place[]; defaultOrigin: Endpoint | null; placesError: boolean }
export const tripStore = createStore<Trip>({ origin: null, destination: null, profile: 'foot', objective: 'balanced', places: [], defaultOrigin: null, placesError: false })
export const useTrip = <R,>(sel: (s: Trip) => R) => useStore(tripStore, sel)
export const setTrip = (p: Partial<Trip>) => tripStore.set(p)
export const swapTrip = () => tripStore.set((s) => ({ origin: s.destination, destination: s.origin }))
export const sameSpot = (a: Endpoint | null, b: Endpoint | null) => !!a && !!b && a.lat === b.lat && a.lng === b.lng
export const coordName = (lat: number, lng: number) => `${lat.toFixed(4)}, ${lng.toFixed(4)}`
export const toEndpoint = (p: Place): Endpoint => ({ lat: p.latitude, lng: p.longitude, name: p.name, approximate: p.is_approximate })

export function usePlaces() {
  useEffect(() => {
    if (tripStore.get().places.length) return
    const start = (e: Endpoint) => tripStore.set((s) => ({ defaultOrigin: e, origin: s.origin ?? e }))
    api.places().then((p) => {
      tripStore.set({ places: p.places, placesError: false })
      start(p.origin_default ? toEndpoint(p.origin_default) : { ...FALLBACK_ORIGIN, approximate: true })
    }).catch(() => { tripStore.set({ placesError: true }); start({ ...FALLBACK_ORIGIN, approximate: true }) })
  }, [])
}
