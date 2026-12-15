import { useEffect, useRef } from 'react'
import { startData } from './data'
import { mountMap } from './instance'

/** Adopts the single map element. Unmounting only detaches it. */
export default function MapCanvas() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => mountMap(ref.current!), [])
  useEffect(() => startData(), [])
  return <div ref={ref} className="absolute inset-0" data-testid="map-canvas" />
}
