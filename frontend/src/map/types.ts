import type { LatLng } from '../types'
import type { SimResult } from '../types/geo'

export type LonLat = [number, number]
export type Section = 'explore' | 'navigate' | 'weather' | 'flood' | 'underpasses' | 'reports' | 'simulator' | 'contributions'
export type CameraMode = '2d' | '3d' | 'terrain'
export type LayerId = 'roads' | 'buildings' | 'terrain' | 'water' | 'rain' | 'incidents' | 'underpasses' | 'osmUnderpasses' | 'reports' | 'routes' | 'simulation'
export type PresetId = 'explore' | 'history' | 'rain' | 'risk' | 'clean'
export type TimeSegment = 'past' | 'now' | 'forecast' | 'simulation'
export interface LayerSetting { on: boolean; opacity: number }
export type LayerSettings = Record<LayerId, LayerSetting>

export type Selection =
  | { kind: 'segment'; id: string; at?: LonLat; name?: string | null }
  | { kind: 'underpass'; id: string; at?: LonLat }
  | { kind: 'incident'; id: string; at?: LonLat }
  | { kind: 'report'; id: string; at?: LonLat }
  | { kind: 'raincell'; id: string; at?: LonLat }
  | { kind: 'place'; id: string; at: LonLat; name: string; note: string }
  | { kind: 'location'; id: string; at: LonLat }
  | { kind: 'routePart'; id: string; routeId: string; at?: LonLat }

/** status patterns so colour is never the only cue */
export type PartPattern = 'solid' | 'dash' | 'dots' | 'block'
export interface RoutePart { id: string; line: LonLat[]; color: string; pattern: PartPattern; label: string }
export interface OverlayRoute { id: string; label: string; line: LonLat[]; parts: RoutePart[]; color: string; ghost?: boolean }
export interface RouteOverlay {
  /** a new key plays the draw-in once */
  key: string
  routes: OverlayRoute[]
  selectedId: string | null
  activePartId?: string | null
  highlightPartIds?: string[]
  onRoute?: (id: string) => void
  onPart?: (routeId: string, partId: string) => void
}
export interface Pin { id: string; at: LatLng; kind: 'start' | 'end' | 'pick' | 'turn' | 'user' | 'userSim'; label?: string; heading?: number | null }
export interface PickRequest { label: string; /** on a phone, leave the sheet open while picking */ keepPanel?: boolean; onPick: (p: LatLng) => void }
export interface TimeState { segment: TimeSegment; year: 'all' | 'undated' | number; hour: number; playing: boolean }
export interface Inset { left: number; right: number; top: number; bottom: number }
export interface SimOverlay { result: SimResult; stage: 'before' | 'after' }
