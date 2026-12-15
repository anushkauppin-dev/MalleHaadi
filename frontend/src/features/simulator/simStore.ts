import { createStore, useStore } from '../../map/createStore'
import type { ScenarioEvent, SimResult } from '../../types/geo'

/** An event waiting to be simulated. `label` is what the user chose, in words. */
export interface Draft { key: string; label: string; event: ScenarioEvent }
interface Sim { drafts: Draft[]; presetId: string | null; result: SimResult | null; /** trip the result was computed for */ tripKey: string | null }
/** Scenario state lives only here. The server keeps no scenario, so dropping this is a complete reset. */
export const simStore = createStore<Sim>({ drafts: [], presetId: null, result: null, tripKey: null })
export const useSim = <R,>(sel: (s: Sim) => R) => useStore(simStore, sel)

const keyOf = (e: ScenarioEvent) => JSON.stringify(e)
export const addDraft = (label: string, event: ScenarioEvent) => simStore.set((s) => (s.drafts.length >= 8 || s.drafts.some((d) => d.key === keyOf(event)) ? {} : { presetId: null, drafts: [...s.drafts, { key: keyOf(event), label, event }] }))
export const removeDraft = (key: string) => simStore.set((s) => ({ presetId: null, drafts: s.drafts.filter((d) => d.key !== key) }))
export const replaceDraft = (key: string, label: string, event: ScenarioEvent) => simStore.set((s) => ({ drafts: s.drafts.map((d) => (d.key === key ? { key: keyOf(event), label, event } : d)) }))

const km = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`)
export function eventLabel(e: ScenarioEvent): string {
  switch (e.type) {
    case 'heavy_rainfall': return `Rain at ${e.mm_per_h} mm per hour for ${e.duration_h} h${e.area ? ` within ${km(e.area.radius_m)}` : ', whole city'}`
    case 'underpass_blocked': return e.underpass_id === 'auto' ? 'The first underpass on the route closes' : 'An underpass closes'
    case 'road_waterlogging': return `${e.fraction_on_route != null ? 'The road halfway along the route' : 'A road'} ${e.closes ? 'floods and closes' : 'is waterlogged but open'}`
    case 'drainage_failure': return `Drains fail within ${km(e.radius_m)} ${e.on_route ? 'of the middle of the route' : 'of this point'}`
    case 'community_report': return `Someone reports ${e.category.replace(/_/g, ' ')}${e.corroborated ? ', confirmed by others' : ''}`
    case 'conflicting_reports': return 'Two reports at one spot disagree'
    case 'data_source_unavailable': return `No data from: ${e.sources.join(', ')}`
  }
}
