import { Marker, type Map as MlMap } from 'maplibre-gl'
import type { Pin } from './types'

/** DOM markers only for the few single points that must stay crisp above everything: trip ends, picked spot, next turn, you. */
const live = new Map<string, { marker: Marker; kind: string; el: HTMLElement }>()
const HTML: Record<Pin['kind'], string> = {
  start: '<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="11.500" fill="#0a4456" stroke="#fff" stroke-width="3.5"/><circle cx="15" cy="15" r="3.800" fill="#fff"/></svg>',
  end: '<svg width="30" height="30" viewBox="0 0 30 30"><rect x="3.500" y="3.500" width="23" height="23" rx="6" fill="#d6452d" stroke="#fff" stroke-width="3.500"/><rect x="11" y="11" width="8" height="8" rx="1.500" fill="#fff"/></svg>',
  pick: '<svg width="34" height="42" viewBox="0 0 34 42"><path d="M17 40S31 25.500 31 16A14 14 0 0 0 3 16c0 9.500 14 24 14 24z" fill="#1f6f84" stroke="#fff" stroke-width="2.500"/><circle cx="17" cy="16" r="5" fill="#fff"/></svg>',
  turn: '<div class="h-[18px] w-[18px] rounded-full border-[3px] border-white bg-brand-800 shadow"></div>',
  user: '', userSim: '',
}
const userHtml = (heading: number | null | undefined, color: string) => `${heading == null ? '' : `<svg class="absolute inset-0" width="44" height="44" viewBox="0 0 44 44"><path d="M22 2l8 13-8-3.500-8 3.500z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`}<div class="absolute left-[12px] top-[12px] h-5 w-5 rounded-full border-[3px] border-white shadow" style="background:${color}"></div>`

export function syncPins(m: MlMap, pins: Pin[]) {
  const keep = new Set(pins.map((p) => p.id))
  for (const [id, v] of live) if (!keep.has(id)) { v.marker.remove(); live.delete(id) }
  for (const p of pins) {
    const user = p.kind === 'user' || p.kind === 'userSim'
    let cur = live.get(p.id)
    if (cur && cur.kind !== p.kind) { cur.marker.remove(); live.delete(p.id); cur = undefined }
    if (!cur) {
      const el = document.createElement('div')
      el.className = `rr-pin pointer-events-none ${user ? 'h-11 w-11' : ''}`
      el.innerHTML = HTML[p.kind]
      const marker = new Marker({ element: el, anchor: p.kind === 'pick' ? 'bottom' : 'center', rotationAlignment: user ? 'map' : 'auto', pitchAlignment: user ? 'map' : 'auto', opacityWhenCovered: '1' }).setLngLat([p.at.lng, p.at.lat]).addTo(m)
      cur = { marker, kind: p.kind, el }
      live.set(p.id, cur)
    }
    if (p.label) { cur.el.setAttribute('role', 'img'); cur.el.setAttribute('aria-label', p.label); cur.el.title = p.label }
    if (user) { const h = p.heading == null ? 'n' : 'y'; if (cur.el.dataset.h !== h) { cur.el.dataset.h = h; cur.el.innerHTML = userHtml(p.heading, p.kind === 'userSim' ? '#d98a1b' : '#2f80c9') } cur.marker.setRotation(p.heading ?? 0) }
    cur.marker.setLngLat([p.at.lng, p.at.lat])
  }
}
