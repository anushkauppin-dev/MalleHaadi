import { createStore, useStore } from '../map/createStore'
import type { LonLat } from '../map/types'

export interface Target { at: LonLat; name: string }
export interface Info {
  phase: 'flying' | 'ready'
  /** footprints in view; `null` until measured */
  buildings: number | null
  /** of those, how many carry a real height in the map data */
  mapped: number | null
  terrain: 'checking' | 'on' | 'none'
  groundM: number | null
  /** 'campus' = a real landuse polygon contains the point; 'approx' = a plain ring because none does */
  area: 'checking' | 'campus' | 'approx'
  areaKind: string | null
  notice: string | null
}
interface State { active: boolean; target: Target | null; playing: boolean; presentation: boolean; blocks: boolean; info: Info }

export const FRESH: Info = { phase: 'flying', buildings: null, mapped: null, terrain: 'checking', groundM: null, area: 'checking', areaKind: null, notice: null }
/** Small and eager: the heavy 3D code is a lazy chunk that mounts when `active` turns on. */
export const map3dStore = createStore<State>({ active: false, target: null, playing: false, presentation: false, blocks: false, info: FRESH })
export const useMap3d = <R,>(sel: (s: State) => R) => useStore(map3dStore, sel)

export const map3dActions = {
  enter(target: Target) { map3dStore.set({ active: true, target, playing: false, presentation: false, blocks: false, info: FRESH }) },
  retarget(target: Target) { map3dStore.set({ target, info: FRESH }) },
  exit() { map3dStore.set({ active: false, playing: false, presentation: false }) },
  setPlaying(playing: boolean) { map3dStore.set({ playing }) },
  setPresentation(presentation: boolean) { map3dStore.set({ presentation }) },
  setBlocks(blocks: boolean) { map3dStore.set({ blocks }) },
  info(p: Partial<Info>) { map3dStore.set((s) => ({ info: { ...s.info, ...p } })) },
}
