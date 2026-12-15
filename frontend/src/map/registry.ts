import type { DataKind } from '../types/geo'
import type { LayerId, LayerSettings, PresetId, Section, TimeSegment } from './types'

export interface Legend { color: string; label: string; shape?: 'line' | 'dash' | 'square' | 'hatch' | 'dot' | 'ring' | 'pin' | 'arch' | 'archOutline' | 'block' }
export interface LayerDef {
  id: LayerId; label: string; note: string; group: string; kind: DataKind; kindLabel: string
  legend: Legend[]; sourceId: 'osm' | 'mapterhorn' | 'rainroute_curated' | null; fallbackSource: string; minZoom?: number; opacity: boolean
  /** timeline segments in which this layer is meaningful */
  times: TimeSegment[]
}
const ALL: TimeSegment[] = ['past', 'now', 'forecast', 'simulation']
export const SUSC_STOPS: [number, string][] = [[0.05, '#e6cf9a'], [0.2, '#e5a94f'], [0.4, '#d9702f'], [0.7, '#a8301c']]
/** Same bands the assessment uses: light, moderate, heavy, extreme (mm in one hour). `min` is inclusive. */
export const RAIN_STEPS: { min: number; color: string; label: string }[] = [
  { min: 0, color: '#f7fbfc', label: '0 mm' }, { min: 0.0001, color: '#bfe0f5', label: 'Under 2.5 mm' }, { min: 2.5, color: '#72b3e6', label: '2.5 to 7.5 mm' },
  { min: 7.6, color: '#2f80c9', label: '7.6 to 35 mm' }, { min: 35.01, color: '#1b4684', label: 'Over 35 mm' },
]
export const rainBand = (v: number | null): string => (v == null ? 'No data' : v <= 0 ? 'No rain expected' : v < 2.5 ? 'Light rain' : v < 7.6 ? 'Moderate rain' : v <= 35 ? 'Heavy rain' : 'Extreme rain')
export const rainColor = (v: number | null): string => (v == null ? '#9fb0b7' : [...RAIN_STEPS].reverse().find((s) => v >= s.min)!.color)

/** Hazard index bands. 0.15 is where the routing model starts to count a stretch as hazardous. */
export const HAZARD_BANDS = [{ min: 0, color: '#1f7f96', label: 'Below 0.15' }, { min: 0.15, color: '#e0a13a', label: '0.15 to 0.4' }, { min: 0.4, color: '#dd6f31', label: '0.4 to 0.7' }, { min: 0.7, color: '#c2331f', label: '0.7 and over' }]
export const HAZARD_UNKNOWN = '#7c8f97'
export const hazardColor = (h: number | null) => (h == null ? HAZARD_UNKNOWN : [...HAZARD_BANDS].reverse().find((b) => h >= b.min)!.color)

export const LAYERS: LayerDef[] = [
  { id: 'roads', label: 'Road susceptibility', note: 'Index from mapped and historical evidence. Not a probability, and not a forecast.', group: 'Roads and routes', kind: 'mapped', kindLabel: 'Mapped index', opacity: true, minZoom: 11, times: ALL, sourceId: 'osm', fallbackSource: 'OpenStreetMap roads', legend: [
    { color: SUSC_STOPS[0][1], label: 'Lower index', shape: 'line' }, { color: SUSC_STOPS[1][1], label: 'Middle', shape: 'line' }, { color: SUSC_STOPS[3][1], label: 'Higher index', shape: 'line' }, { color: '#a9bac0', label: 'No evidence either way', shape: 'line' }] },
  { id: 'routes', label: 'Routes', note: 'Your planned routes and alternatives.', group: 'Roads and routes', kind: 'mapped', kindLabel: 'Computed', opacity: true, times: ALL, sourceId: 'osm', fallbackSource: 'Computed by MalleHaadi', legend: [] },
  { id: 'simulation', label: 'Simulation overlay', note: 'Affected and closed roads from the what-if run.', group: 'Roads and routes', kind: 'simulated', kindLabel: 'Simulated', opacity: true, times: ['simulation'], sourceId: null, fallbackSource: 'What-if simulator run', legend: [
    { color: '#d98a1b', label: 'Affected', shape: 'line' }, { color: '#d6452d', label: 'Closed', shape: 'dash' }] },
  { id: 'reports', label: 'Community reports', note: 'What people on the ground say. Unverified until others agree.', group: 'Flood evidence', kind: 'observed', kindLabel: 'Observed', opacity: true, times: ['now', 'simulation'], sourceId: null, fallbackSource: 'MalleHaadi community', legend: [
    { color: '#d6452d', label: 'Hazard', shape: 'pin' }, { color: '#0f9d74', label: 'Passable', shape: 'dot' }] },
  { id: 'underpasses', label: 'Documented underpasses', note: 'Flooding is on record here. It does not mean flooded now.', group: 'Flood evidence', kind: 'historical', kindLabel: 'Historical', opacity: true, times: ALL, sourceId: 'rainroute_curated', fallbackSource: 'Published flood records', legend: [
    { color: '#0a4456', label: 'On record as flood-prone', shape: 'arch' }] },
  { id: 'osmUnderpasses', label: 'Other mapped underpasses', note: 'Found in OpenStreetMap. Flood history unknown.', group: 'Flood evidence', kind: 'mapped', kindLabel: 'Mapped', opacity: true, minZoom: 11, times: ALL, sourceId: 'osm', fallbackSource: 'OpenStreetMap', legend: [
    { color: '#5d7d88', label: 'Flood history unknown', shape: 'archOutline' }] },
  { id: 'incidents', label: 'Past flood incidents', note: 'Places reported flooded in earlier years.', group: 'Flood evidence', kind: 'historical', kindLabel: 'Historical', opacity: true, times: ['past', 'now', 'simulation'], sourceId: 'rainroute_curated', fallbackSource: 'Published flood records', legend: [
    { color: '#7a5bd1', label: 'Flooded in the past', shape: 'ring' }] },
  { id: 'rain', label: 'Rainfall grid', note: 'Model forecast per grid cell, several km wide. Not street level.', group: 'Weather', kind: 'forecast', kindLabel: 'Forecast', opacity: true, times: ['now', 'forecast'], sourceId: null, fallbackSource: 'Open-Meteo', legend: [
    ...RAIN_STEPS.map((s) => ({ color: s.color, label: s.label, shape: 'square' as const })), { color: '#9fb0b7', label: 'No data', shape: 'hatch' }] },
  { id: 'water', label: 'Lakes and drains', note: 'As mapped in OpenStreetMap. The drain network is incomplete.', group: 'Ground', kind: 'mapped', kindLabel: 'Mapped', opacity: true, minZoom: 9, times: ALL, sourceId: 'osm', fallbackSource: 'OpenStreetMap', legend: [
    { color: '#4f9cb8', label: 'Lake or tank', shape: 'square' }, { color: '#2f7f9c', label: 'Drain or stream', shape: 'line' }, { color: '#2f7f9c', label: 'Covered drain', shape: 'dash' }] },
  { id: 'buildings', label: '3D buildings', note: 'Height is mapped for about 2 in 100 buildings. The rest are drawn as one uniform block.', group: 'Ground', kind: 'mapped', kindLabel: 'Mapped', opacity: true, minZoom: 14, times: ALL, sourceId: null, fallbackSource: 'OpenStreetMap via Protomaps', legend: [
    { color: '#7fa6b3', label: 'Mapped height', shape: 'block' }, { color: '#e3ebed', label: 'Height not mapped (uniform block)', shape: 'block' }] },
  { id: 'terrain', label: 'Hillshade', note: 'Shape of the land from a 30 m surface model. It does not predict flood depth.', group: 'Ground', kind: 'mapped', kindLabel: 'Mapped', opacity: true, times: ALL, sourceId: 'mapterhorn', fallbackSource: 'Mapterhorn, Copernicus GLO-30', legend: [] },
]
export const layerDef = (id: LayerId) => LAYERS.find((l) => l.id === id)!

const make = (on: LayerId[]): LayerSettings => Object.fromEntries(LAYERS.map((l) => [l.id, { on: on.includes(l.id) || l.id === 'routes' || l.id === 'simulation', opacity: 1 }])) as LayerSettings
export const PRESETS: Record<PresetId, { label: string; time: TimeSegment; make: () => LayerSettings }> = {
  explore: { label: 'Explore', time: 'now', make: () => make(['buildings', 'water', 'reports', 'underpasses', 'incidents']) },
  history: { label: 'Flood history', time: 'past', make: () => make(['buildings', 'water', 'incidents', 'underpasses']) },
  rain: { label: 'Rain now', time: 'now', make: () => make(['water', 'rain', 'reports']) },
  risk: { label: 'Road risk', time: 'now', make: () => make(['roads', 'water', 'underpasses', 'osmUnderpasses', 'reports']) },
  clean: { label: 'Clean', time: 'now', make: () => make(['buildings']) },
}
export const SECTION_VIEW: Record<Section, { time: TimeSegment; preset: PresetId | null; make: () => LayerSettings }> = {
  explore: { time: 'now', preset: 'explore', make: PRESETS.explore.make },
  navigate: { time: 'now', preset: null, make: () => make(['buildings', 'reports', 'underpasses']) },
  weather: { time: 'forecast', preset: null, make: () => make(['rain', 'water']) },
  flood: { time: 'past', preset: 'history', make: PRESETS.history.make },
  underpasses: { time: 'now', preset: null, make: () => make(['buildings', 'water', 'underpasses', 'osmUnderpasses', 'reports']) },
  reports: { time: 'now', preset: null, make: () => make(['buildings', 'reports', 'underpasses']) },
  contributions: { time: 'now', preset: null, make: () => make(['buildings', 'reports']) },
  simulator: { time: 'now', preset: null, make: () => make(['buildings', 'water', 'underpasses', 'osmUnderpasses']) },
}
