import type { RainLevel } from './types'

export const LEVEL_COLOR: Record<RainLevel, string> = { none: '#8fa6ad', light: '#2f80c9', moderate: '#5b5bd6', heavy: '#c026d3', unknown: '#a39d94' }
export const LEVEL_LABEL: Record<RainLevel, string> = { none: 'No rain', light: 'Light rain', moderate: 'Moderate rain', heavy: 'Heavy rain', unknown: 'Unknown' }

const WMO: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Violent showers',
  85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, heavy hail',
}
export const wmo = (c: number | null | undefined, fallback?: string): string => (c === null || c === undefined ? fallback || 'No data' : WMO[c] ?? fallback ?? `Code ${c}`)

export const hhmm = (t: string | null | undefined) => (t && t.length >= 16 ? t.slice(11, 16) : 'No data')
export const hourLabel = (t: string) => (t.length >= 13 ? t.slice(11, 13) : t)
export const ptKey = (lat: number, lng: number) => `${lat.toFixed(3)}, ${lng.toFixed(3)}`

export const GROUP_COLORS = ['#1d5c97', '#d6457a', '#0f9d74', '#d98a1b', '#7a5bd1', '#0e7490', '#c2410c', '#a8301c', '#4d7c0f', '#a21caf']
