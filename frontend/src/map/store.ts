import type { GeoStatus, Rainfall } from '../types/geo'
import { createStore, useStore } from './createStore'
import { layerDef, PRESETS, SECTION_VIEW } from './registry'
import type { CameraMode, Inset, LayerId, LayerSetting, LayerSettings, PickRequest, Pin, PresetId, RouteOverlay, Section, Selection, SimOverlay, TimeSegment, TimeState } from './types'

export interface DataState { loading: boolean; error: string | null; truncated: string[]; counts: Partial<Record<'underpasses' | 'incidents' | 'reports' | 'demoReports', number>> }
export interface MapState {
  status: 'loading' | 'ready' | 'unavailable'
  tileError: string | null
  section: Section
  mode: CameraMode
  lowPower: boolean
  layers: LayerSettings
  preset: PresetId | null
  time: TimeState
  selection: Selection | null
  pick: PickRequest | null
  /** id allow-lists driven by the list filters of a section; null shows everything */
  only: { incidents: string[] | null; underpasses: string[] | null; reports: string[] | null }
  routes: RouteOverlay | null
  sim: SimOverlay | null
  pins: Pin[]
  inset: Inset
  zoom: number; bearing: number
  rainfall: Rainfall | null; rainError: string | null
  geoStatus: GeoStatus | null; geoError: string | null
  data: DataState
  /** source_year values seen so far, for the Past filter */
  years: number[]; hasUndated: boolean
}

const LOW = 'rainroute.lowPower'
const readLow = () => { try { return localStorage.getItem(LOW) === '1' } catch { return false } }

export const mapStore = createStore<MapState>({
  status: 'loading', tileError: null, section: 'explore', mode: readLow() ? '2d' : '3d', lowPower: readLow(),
  layers: PRESETS.explore.make(), preset: 'explore', time: { segment: 'now', year: 'all', hour: 0, playing: false },
  selection: null, pick: null, only: { incidents: null, underpasses: null, reports: null }, routes: null, sim: null, pins: [],
  inset: { left: 0, right: 0, top: 0, bottom: 0 }, zoom: 12, bearing: 0, rainfall: null, rainError: null, geoStatus: null, geoError: null,
  data: { loading: false, error: null, truncated: [], counts: {} }, years: [], hasUndated: false,
})
export const useMap = <R,>(sel: (s: MapState) => R) => useStore(mapStore, sel)
const { get, set } = mapStore

/** A layer draws only if it is switched on and makes sense at the chosen time. */
export function layerVisible(s: MapState, id: LayerId): boolean {
  if (!s.layers[id].on) return false
  if (id === 'simulation') return !!s.sim && s.time.segment === 'simulation'   // simulated closures must never show as if real
  return layerDef(id).times.includes(s.time.segment)
}

// per-section view memory: the user's layer choices survive switching sections
const memory = new Map<Section, { layers: LayerSettings; preset: PresetId | null; time: TimeState }>()

export const mapActions = {
  enterSection(section: Section) {
    const s = get()
    if (s.section !== section) memory.set(s.section, { layers: s.layers, preset: s.preset, time: { ...s.time, playing: false } })
    const m = memory.get(section)
    const v = SECTION_VIEW[section]
    set({
      section, layers: m?.layers ?? v.make(), preset: m ? m.preset : v.preset, time: m?.time.segment === 'simulation' && !s.sim ? { ...m.time, segment: v.time } : m?.time ?? { segment: v.time, year: 'all', hour: 0, playing: false },
      selection: null, pick: null, only: { incidents: null, underpasses: null, reports: null }, routes: null, pins: [],
    })
  },
  setLayer(id: LayerId, p: Partial<LayerSetting>) { set((s) => ({ layers: { ...s.layers, [id]: { ...s.layers[id], ...p } }, preset: p.on === undefined ? s.preset : null })) },
  applyPreset(id: PresetId) { const p = PRESETS[id]; set((s) => ({ layers: p.make(), preset: id, time: { ...s.time, segment: s.sim && s.time.segment === 'simulation' ? 'simulation' : p.time, playing: false } })) },
  setMode(mode: CameraMode) { set({ mode }) },
  setLowPower(lowPower: boolean) {
    try { localStorage.setItem(LOW, lowPower ? '1' : '0') } catch { /* private mode */ }
    set((s) => ({ lowPower, mode: lowPower ? '2d' : s.mode }))
  },
  /** Picking a time also switches on the layer that time is about. */
  setSegment(segment: TimeSegment) {
    const s = get()
    if (segment === 'simulation' && !s.sim) return
    const layers = { ...s.layers }
    if (segment === 'past') layers.incidents = { ...layers.incidents, on: true }
    if (segment === 'forecast') layers.rain = { ...layers.rain, on: true }
    set({ layers, time: { ...s.time, segment, playing: false, hour: segment === 'forecast' ? Math.max(1, s.time.hour) : 0 } })
  },
  setTime(p: Partial<TimeState>) { set((s) => ({ time: { ...s.time, ...p } })) },
  select(selection: Selection | null) { set({ selection }) },
  pick(pick: PickRequest | null) { set({ pick }) },
  setSim(sim: SimOverlay | null) {
    set((s) => ({ sim, time: sim ? { ...s.time, segment: 'simulation', playing: false } : s.time.segment === 'simulation' ? { ...s.time, segment: 'now' } : s.time }))
  },
}
