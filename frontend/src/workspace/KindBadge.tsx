import { CloudRain, Eye, FlaskConical, History, Map as MapIcon } from 'lucide-react'
import type { DataKind } from '../types/geo'

const META: Record<DataKind, { label: string; cls: string; Icon: typeof Eye; hint: string }> = {
  observed: { label: 'Observed', cls: 'bg-brand-50 text-brand-600 ring-brand-200', Icon: Eye, hint: 'Reported by people on the ground' },
  historical: { label: 'Historical', cls: 'bg-hist-soft text-hist-strong ring-hist/30', Icon: History, hint: 'From records of past years. Not current conditions' },
  forecast: { label: 'Forecast', cls: 'bg-rain-soft text-rain-strong ring-rain/30', Icon: CloudRain, hint: 'Weather model output. Not a measurement' },
  simulated: { label: 'Simulated', cls: 'bg-uncertain-soft text-uncertain-strong ring-uncertain/40', Icon: FlaskConical, hint: 'Hypothetical. Not real conditions' },
  mapped: { label: 'Mapped', cls: 'bg-unknown-soft text-unknown-strong ring-line', Icon: MapIcon, hint: 'From map data. Says nothing about conditions now' },
}
/** Says what kind of data a value is. Shown next to every value that could be mistaken for a live observation. */
export default function KindBadge({ kind, label }: { kind: DataKind; label?: string }) {
  const m = META[kind] ?? META.mapped
  return <span title={m.hint} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold leading-none ring-1 ring-inset ${m.cls}`}><m.Icon size={11} aria-hidden />{label ?? m.label}</span>
}
