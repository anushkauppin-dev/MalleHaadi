import { useCallback, useState } from 'react'
import type { LatLng } from '../types'

export function useGeolocation() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const locate = useCallback((): Promise<LatLng | null> => {
    setError(null)
    if (!('geolocation' in navigator)) {
      setError('Location is not available in this browser. Pick a place or tap the map instead.')
      return Promise.resolve(null)
    }
    setLoading(true)
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => { setLoading(false); resolve({ lat: p.coords.latitude, lng: p.coords.longitude }) },
        (err) => {
          setLoading(false)
          setError(err.code === 1
            ? 'Location permission denied. Pick a place or tap the map instead.'
            : 'Could not get your location. Pick a place or tap the map instead.')
          resolve(null)
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
      )
    })
  }, [])
  return { locate, loading, error, clearError: () => setError(null) }
}
