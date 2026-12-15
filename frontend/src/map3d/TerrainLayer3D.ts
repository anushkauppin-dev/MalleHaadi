import type { Map as MlMap } from 'maplibre-gl'
import { TERRAIN_EXAGGERATION } from '../map/baseStyle'
import type { LonLat } from '../map/types'
import { map3dActions } from './store'

/** Terrain itself is switched on through the app's 'terrain' view mode. This only checks that the elevation data really covers the point. */
export function checkTerrain(m: MlMap, at: LonLat) {
  let n = 0
  const probe = () => {
    const el = m.getTerrain() ? m.queryTerrainElevation(at) : null
    if (el != null && Number.isFinite(el)) { map3dActions.info({ terrain: 'on', groundM: Math.round(el / TERRAIN_EXAGGERATION) }); m.off('idle', probe); return }
    if (++n >= 4) { map3dActions.info({ terrain: 'none', groundM: null }); m.off('idle', probe) }
  }
  m.on('idle', probe)
  return () => { m.off('idle', probe) }
}
