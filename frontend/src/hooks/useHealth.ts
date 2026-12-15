import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { Health } from '../types'

/** Polls /health every 30 s. `null` + error=true means the backend is unreachable. */
export function useHealth() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let alive = true
    const load = () => api.health().then((h) => { if (alive) { setHealth(h); setError(false) } }).catch(() => { if (alive) setError(true) })
    load()
    const i = setInterval(load, 30000)
    return () => { alive = false; clearInterval(i) }
  }, [])
  return { health, error }
}
