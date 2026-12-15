import type { Map as MlMap } from 'maplibre-gl'

const SEV: Record<string, string> = { low: '#d98a1b', medium: '#e0662d', high: '#cf3d26' }
const UP_RING: Record<string, string> = { unknown: '#ffffff', possible_waterlogging: '#f0a530', reported_obstructed: '#e0553c', verified_blocked: '#c2331f', recent_clear_observation: '#1fb98b' }
const ARCH = '<path d="M9 23v-6a7 7 0 0 1 14 0v6M12.6 23v-5.4a3.4 3.4 0 0 1 6.8 0V23" fill="none" stroke="C" stroke-width="1.9" stroke-linecap="round"/>'
const shadow = '<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-color="#062a36" flood-opacity=".38"/></filter>'
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}"><defs>${shadow}</defs>${body}</svg>`

/** All map symbols as SVG. Documented underpass = solid badge with violet "on record" dot; OSM-only = hollow outline. */
const ICONS: Record<string, [number, number, string]> = {
  // dashed violet ring: always "in the past"
  'rr-incident': [26, 26, '<circle cx="13" cy="13" r="10.5" fill="#fff" fill-opacity=".85" stroke="#7a5bd1" stroke-width="2" stroke-dasharray="3.4 2.4"/><circle cx="13" cy="13" r="5" fill="#7a5bd1"/>'],
  'rr-up-osm': [22, 22, '<rect x="2.5" y="2.5" width="17" height="17" rx="5" fill="#fff" fill-opacity=".92" stroke="#5d7d88" stroke-width="1.5"/><path d="M7 15v-3.4a4 4 0 0 1 8 0V15" fill="none" stroke="#5d7d88" stroke-width="1.6" stroke-linecap="round"/>'],
  // no-entry sign, only ever drawn for roads closed in a simulation
  'rr-closed': [28, 28, '<g filter="url(#s)"><circle cx="14" cy="14" r="10.5" fill="#c2331f" stroke="#fff" stroke-width="2.4"/></g><rect x="8" y="12" width="12" height="4" rx="1" fill="#fff"/>'],
  'rr-passable': [18, 18, '<g filter="url(#s)"><circle cx="9" cy="9" r="6" fill="#0f9d74" stroke="#fff" stroke-width="2"/></g><path d="M6.4 9.2l1.8 1.8 3.4-3.6" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'],
}
for (const [k, c] of Object.entries(UP_RING)) {
  ICONS[`rr-up-${k}`] = [34, 34, `<g filter="url(#s)"><rect x="4" y="4" width="24" height="24" rx="7.5" fill="#0a4456" stroke="${c}" stroke-width="2.6"/></g>${ARCH.replace('C', '#fff')}<circle cx="28" cy="6" r="4" fill="#7a5bd1" stroke="#fff" stroke-width="1.6"/>`]
}
for (const [k, c] of Object.entries(SEV)) {
  ICONS[`rr-report-${k}`] = [30, 38, `<g filter="url(#s)"><path d="M15 35S27 22.6 27 14A12 12 0 0 0 3 14c0 8.600 12 21 12 21z" fill="${c}" stroke="#fff" stroke-width="2"/></g><path d="M15 7.600v7.400M15 19.200v.2" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`]
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = 'data:image/svg+xml,' + encodeURIComponent(src) })

export async function addIcons(map: MlMap) {
  await Promise.all(Object.entries(ICONS).map(async ([id, [w, h, body]]) => {
    const img = await load(svg(w, h, body))
    if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 })
  }))
  map.addImage('rr-hatch', hatch('rgba(124,143,151,.55)', 'rgba(205,215,219,.35)'), { pixelRatio: 2 })
  map.addImage('rr-sim-hatch', hatch('rgba(217,138,27,.6)', 'rgba(217,138,27,.12)'), { pixelRatio: 2 })
}

/** seamless diagonal hatch */
function hatch(line: string, bg: string): ImageData {
  const n = 24
  const c = document.createElement('canvas'); c.width = c.height = n
  const x = c.getContext('2d')!
  x.fillStyle = bg; x.fillRect(0, 0, n, n)
  x.strokeStyle = line; x.lineWidth = 4; x.beginPath()
  for (const o of [-n, 0, n]) { x.moveTo(o - 4, n + 4); x.lineTo(o + n + 4, -4) }
  x.stroke()
  return x.getImageData(0, 0, n, n)
}
